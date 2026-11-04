/**
 * Candidate pipeline (P9) end-to-end checks against the running API (http://localhost:4000).
 * Run: npx tsx test-candidate-pipeline.ts
 *
 * Layout: `setup()` builds the shared fixtures (all named "ZZ P9 ..."), then each
 * `section*` function runs one area in order from `main()`. Later tasks append sections.
 */
import { prisma } from "./src/lib/prisma";
import { generateSessionToken, hashSessionToken, hashPassword } from "./src/lib/security";

export const API_BASE = "http://localhost:4000/api";

export function logStep(step: string) {
  console.log(`\n================================================================`);
  console.log(`[TEST] ${step}`);
  console.log(`================================================================`);
}

export function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  console.log(`✅ PASS: ${message}`);
}

export async function createTestSession(userId: string) {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  await prisma.session.create({
    data: { userId, tokenHash, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
  });
  return token;
}

export async function api(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

export type Ctx = Awaited<ReturnType<typeof setup>>;

export async function setup() {
  const ts = Date.now();
  const specialty = await prisma.specialty.findFirstOrThrow({ where: { isActive: true } });
  const country = await prisma.country.findFirstOrThrow();
  const city = await prisma.city.findFirstOrThrow({ where: { countryId: country.id } });
  const employmentType = await prisma.employmentTypeOption.findFirstOrThrow();
  const pwHash = await hashPassword("ZzP9Pass123!");

  let admin = await prisma.user.findFirst({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  if (!admin) {
    admin = await prisma.user.create({
      data: { email: `zz_p9_admin_${ts}@test.com`, passwordHash: pwHash, displayName: "ZZ P9 Admin", role: "PLATFORM_ADMIN", status: "APPROVED" },
    });
  }
  const adminToken = await createTestSession(admin.id);

  async function makeDoctor(label: string, n: number) {
    const user = await prisma.user.create({
      data: {
        email: `zz_p9_doc_${label.toLowerCase()}_${ts}@test.com`,
        passwordHash: pwHash,
        displayName: `ZZ P9 Doctor ${label}`,
        role: "DOCTOR",
        status: "APPROVED",
        mobileE164: `+9665${String(ts + n).slice(-8)}`,
      },
    });
    const profile = await prisma.doctorProfile.create({
      data: {
        userId: user.id,
        fullName: `ZZ P9 Doctor ${label}`,
        primarySpecialtyId: specialty.id,
        yearsOfExperience: 7,
        jobTitle: "ZZ P9 Consultant",
      },
    });
    return { user, profile, token: await createTestSession(user.id) };
  }

  const doctorA = await makeDoctor("A", 1);
  const doctorB = await makeDoctor("B", 2);

  const facilityUser = await prisma.user.create({
    data: { email: `zz_p9_fac_${ts}@test.com`, passwordHash: pwHash, displayName: "ZZ P9 Hospital", role: "FACILITY", status: "APPROVED" },
  });
  const facility = await prisma.facility.create({
    data: { userId: facilityUser.id, name: "ZZ P9 Hospital", cityId: city.id, countryId: country.id, officerName: "ZZ P9 Officer" },
  });
  const facilityToken = await createTestSession(facilityUser.id);

  const job = await prisma.job.create({
    data: {
      facilityId: facility.id,
      title: "ZZ P9 Job Cardiologist",
      description: "ZZ P9 test job",
      specialtyId: specialty.id,
      cityId: city.id,
      countryId: country.id,
      employmentTypeId: employmentType.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  return { ts, specialty, country, city, employmentType, admin, adminToken, doctorA, doctorB, facility, facilityUser, facilityToken, job };
}

// ---------------------------------------------------------------------------
// Task 4: professional applies -> candidate in PLATFORM_REVIEW
// ---------------------------------------------------------------------------
export async function sectionProfessionalApply(ctx: Ctx) {
  logStep("P9-T4: professional applies, enters platform review");
  const adminNotifsBefore = await prisma.notification.count({ where: { userId: ctx.admin.id, type: "APPLICATION_UPDATE" } });

  const apply = await api(ctx.doctorA.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, {
    currentJobTitle: "ZZ P9 Consultant",
    yearsOfExperience: 7,
  });
  assert(apply.status === 201, `apply returns 201 (got ${apply.status} ${JSON.stringify(apply.json)})`);

  const candidate = await prisma.jobCandidate.findUnique({
    where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: ctx.doctorA.profile.id } },
  });
  assert(Boolean(candidate), "JobCandidate row created on apply");
  assert(candidate?.status === "PLATFORM_REVIEW", `candidate status PLATFORM_REVIEW (got ${candidate?.status})`);
  assert(candidate?.source === "APPLIED", `candidate source APPLIED (got ${candidate?.source})`);
  assert(candidate?.applicationId === apply.json.applicationId, "candidate linked to the application");
  assert(candidate?.candidateCode === apply.json.candidateCode, "candidate reuses the application candidateCode");

  const adminNotifsAfter = await prisma.notification.count({ where: { userId: ctx.admin.id, type: "APPLICATION_UPDATE" } });
  assert(adminNotifsAfter > adminNotifsBefore, "platform admin gets an APPLICATION_UPDATE notification");

  const dash = await api(ctx.doctorA.token, "GET", "/doctor/dashboard");
  assert(dash.status === 200, `dashboard 200 (got ${dash.status})`);
  const entry = (dash.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(Boolean(entry), "dashboard lists the applied job");
  assert(entry?.displayStatus === "UNDER_REVIEW", `dashboard displayStatus UNDER_REVIEW (got ${entry?.displayStatus})`);

  // Admin already recommended doctor B for this job -> applying is a 409 ALREADY_CANDIDATE.
  await prisma.jobCandidate.create({
    data: {
      jobId: ctx.job.id,
      facilityId: ctx.facility.id,
      doctorId: ctx.doctorB.profile.id,
      source: "RECOMMENDED",
      status: "FORWARDED",
      anonymousJobTitle: "ZZ P9 Consultant",
      anonymousSpecialtyId: ctx.specialty.id,
      anonymousYearsOfExperience: 7,
      recommendedById: ctx.admin.id,
      forwardedAt: new Date(),
      forwardedById: ctx.admin.id,
    },
  });
  const dashB = await api(ctx.doctorB.token, "GET", "/doctor/dashboard");
  const hidden = (dashB.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(!hidden, "recommended (not yet selected) candidate is hidden from the professional");
  const formB = await api(ctx.doctorB.token, "GET", `/doctor/jobs/${ctx.job.id}/application-form`);
  assert(formB.status === 200, `job detail 200 for hidden recommended doctor (got ${formB.status})`);
  assert(formB.json.alreadyApplied === false, "job detail: hidden recommended doctor shows alreadyApplied false");
  assert(formB.json.existingApplication === null, "job detail: hidden recommended doctor gets no status");

  const formA = await api(ctx.doctorA.token, "GET", `/doctor/jobs/${ctx.job.id}/application-form`);
  assert(formA.json.alreadyApplied === true, "job detail: applicant shows alreadyApplied true");
  assert(formA.json.existingApplication?.status === "UNDER_REVIEW", `job detail: applicant status UNDER_REVIEW (got ${formA.json.existingApplication?.status})`);

  const dup = await api(ctx.doctorB.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, {
    currentJobTitle: "ZZ P9 Consultant",
    yearsOfExperience: 7,
  });
  assert(dup.status === 409, `apply after recommendation returns 409 (got ${dup.status})`);
  assert(dup.json?.code === "ALREADY_CANDIDATE", `code ALREADY_CANDIDATE (got ${dup.json?.code})`);
  assert(!/recommend/i.test(String(dup.json?.message)), "ALREADY_CANDIDATE message does not reveal the recommendation");
  const appB = await prisma.application.findFirst({ where: { jobId: ctx.job.id, doctorId: ctx.doctorB.profile.id } });
  assert(!appB, "no Application row left behind for the rejected apply");
}

// ---------------------------------------------------------------------------
// Task 4: consent for a selected RECOMMENDED candidate (hire request seeded directly)
// ---------------------------------------------------------------------------
export async function sectionProfessionalConsent(ctx: Ctx) {
  logStep("P9-T4: recommended professional sees the job on the consent request, declines");
  const candidate = await prisma.jobCandidate.findUniqueOrThrow({
    where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: ctx.doctorB.profile.id } },
  });
  await prisma.jobCandidate.update({ where: { id: candidate.id }, data: { status: "SELECTED" } });
  const hireRequest = await prisma.hireRequest.create({
    data: { jobId: ctx.job.id, facilityId: ctx.facility.id, facilityNote: "ZZ P9 hire request" },
  });
  const item = await prisma.hireRequestItem.create({
    data: { hireRequestId: hireRequest.id, jobId: ctx.job.id, jobCandidateId: candidate.id },
  });
  const release = await prisma.identityRelease.create({ data: { hireRequestItemId: item.id } });

  const dash = await api(ctx.doctorB.token, "GET", "/doctor/dashboard");
  const entry = (dash.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(entry?.displayStatus === "CONSENT_NEEDED", `selected candidate shows CONSENT_NEEDED (got ${entry?.displayStatus})`);

  const list = await api(ctx.doctorB.token, "GET", "/doctor/consent-requests");
  assert(list.status === 200, `consent-requests 200 (got ${list.status})`);
  const req = (list.json.consentRequests || []).find((r: any) => r.hireRequestItemId === item.id);
  assert(Boolean(req), "consent request listed for the recommended professional");
  assert(req?.job?.title === ctx.job.title, "consent request carries job.title");
  assert(Boolean(req?.job?.facilityName && req?.job?.country && req?.job?.city), "consent request carries job facilityName/country/city");

  const decline = await api(ctx.doctorB.token, "POST", `/doctor/consent/${release.id}/decline`);
  assert(decline.status === 200, `decline 200 (got ${decline.status} ${JSON.stringify(decline.json)})`);
  const after = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candidate.id } });
  assert(after.status === "NOT_SELECTED", `decline moves candidate to NOT_SELECTED (got ${after.status})`);

  const dashAfter = await api(ctx.doctorB.token, "GET", "/doctor/dashboard");
  const entryAfter = (dashAfter.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(entryAfter?.displayStatus === "NOT_SELECTED", `dashboard shows NOT_SELECTED after decline (got ${entryAfter?.displayStatus})`);

  const formAfter = await api(ctx.doctorB.token, "GET", `/doctor/jobs/${ctx.job.id}/application-form`);
  assert(formAfter.json.alreadyApplied === true, "job detail after decline: alreadyApplied true");
  assert(formAfter.json.existingApplication?.status === "NOT_SELECTED", `job detail after decline shows NOT_SELECTED (got ${formAfter.json.existingApplication?.status})`);
  assert(!("hireRequestStatus" in (req || {})), "consent request does not expose hireRequestStatus");
}

// ---------------------------------------------------------------------------
// Task 5: admin screening (forward / reject), recommending, suggestions
// ---------------------------------------------------------------------------
async function makeTestDoctor(
  ctx: Ctx,
  label: string,
  n: number,
  opts: { status?: "APPROVED" | "PENDING_REVIEW"; primarySpecialtyId?: string | null; additionalSpecialtyIds?: string[]; isAvailable?: boolean; yearsOfExperience?: number | null } = {},
) {
  const user = await prisma.user.create({
    data: {
      email: `zz_p9_doc_${label.toLowerCase()}_${ctx.ts}@test.com`,
      passwordHash: "x",
      displayName: `ZZ P9 Doctor ${label}`,
      role: "DOCTOR",
      status: opts.status ?? "APPROVED",
      mobileE164: `+9665${String(ctx.ts + n).slice(-8)}`,
    },
  });
  const profile = await prisma.doctorProfile.create({
    data: {
      userId: user.id,
      fullName: `ZZ P9 Doctor ${label}`,
      primarySpecialtyId: opts.primarySpecialtyId === undefined ? ctx.specialty.id : opts.primarySpecialtyId,
      yearsOfExperience: opts.yearsOfExperience === undefined ? 7 : opts.yearsOfExperience,
      jobTitle: "ZZ P9 Consultant",
      isAvailable: opts.isAvailable ?? true,
      additionalSpecialties: opts.additionalSpecialtyIds?.length ? { connect: opts.additionalSpecialtyIds.map((id) => ({ id })) } : undefined,
    },
  });
  return { user, profile, token: await createTestSession(user.id) };
}

const facilityCanSee = (candidateId: string, facilityId: string) =>
  prisma.jobCandidate.count({ where: { id: candidateId, facilityId, status: { in: ["FORWARDED", "SELECTED", "HIRED"] } } });

export async function sectionAdminScreening(ctx: Ctx) {
  logStep("P9-T5: admin forwards and rejects applicants");
  const candA = await prisma.jobCandidate.findUniqueOrThrow({
    where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: ctx.doctorA.profile.id } },
  });
  assert(candA.status === "PLATFORM_REVIEW", `doctor A starts in PLATFORM_REVIEW (got ${candA.status})`);
  assert((await facilityCanSee(candA.id, ctx.facility.id)) === 0, "PLATFORM_REVIEW candidate is not visible to the hospital");

  const queue = await api(ctx.adminToken, "GET", `/admin/applications?jobId=${ctx.job.id}`);
  assert(queue.status === 200, `admin applications queue 200 (got ${queue.status} ${JSON.stringify(queue.json)})`);
  const queued = (queue.json.items || []).find((i: any) => i.candidateId === candA.id);
  assert(Boolean(queued), "queue lists the PLATFORM_REVIEW candidate with candidateId");
  assert(queued?.id === candA.applicationId, "queue item id stays the application id");
  assert((queue.json.items || []).every((i: any) => i.status === "PLATFORM_REVIEW"), "queue defaults to PLATFORM_REVIEW only");

  const fwdNotifsBefore = await prisma.notification.count({ where: { userId: ctx.facilityUser.id, type: "CANDIDATES_FORWARDED" } });
  const [f1, f2] = await Promise.all([
    api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [candA.id] }),
    api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [candA.id] }),
  ]);
  const statuses = [f1.status, f2.status].sort();
  assert(statuses[0] === 200 && statuses[1] === 409, `parallel forward: one 200, one 409 (got ${f1.status} ${JSON.stringify(f1.json)} / ${f2.status} ${JSON.stringify(f2.json)})`);
  const ok = f1.status === 200 ? f1 : f2;
  const conflict = f1.status === 200 ? f2 : f1;
  assert(ok.json?.status === "success" && ok.json?.forwarded === 1, `forward returns { forwarded: 1 } (got ${JSON.stringify(ok.json)})`);
  assert(conflict.json?.code === "INVALID_TRANSITION", `losing forward has code INVALID_TRANSITION (got ${conflict.json?.code})`);
  const fwdNotifsAfter = await prisma.notification.count({ where: { userId: ctx.facilityUser.id, type: "CANDIDATES_FORWARDED" } });
  assert(fwdNotifsAfter - fwdNotifsBefore === 1, `exactly one CANDIDATES_FORWARDED notification (got ${fwdNotifsAfter - fwdNotifsBefore})`);
  const candAAfter = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candA.id } });
  assert(candAAfter.status === "FORWARDED", `forwarded candidate is FORWARDED (got ${candAAfter.status})`);
  assert(Boolean(candAAfter.forwardedAt) && candAAfter.forwardedById === ctx.admin.id, "forwardedAt / forwardedById set");
  assert((await facilityCanSee(candA.id, ctx.facility.id)) === 1, "forwarded candidate is now visible to the hospital (dashboard filter)");
  const fwdAudit = await prisma.auditLog.count({ where: { entityType: "JobCandidate", entityId: candA.id, action: "CANDIDATE_FORWARDED" } });
  assert(fwdAudit === 1, `forward wrote one AuditLog row (got ${fwdAudit})`);

  // Reject a second applicant
  const doctorC = await makeTestDoctor(ctx, "C", 11);
  const applyC = await api(doctorC.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ P9 Consultant", yearsOfExperience: 7 });
  assert(applyC.status === 201, `doctor C applies (got ${applyC.status} ${JSON.stringify(applyC.json)})`);
  const candC = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doctorC.profile.id } } });
  const docNotifsBefore = await prisma.notification.count({ where: { userId: doctorC.user.id, type: "APPLICATION_UPDATE" } });
  const rej = await api(ctx.adminToken, "POST", `/admin/candidates/${candC.id}/reject`, { note: "ZZ P9 internal note" });
  assert(rej.status === 200 && rej.json?.status === "success", `reject 200 (got ${rej.status} ${JSON.stringify(rej.json)})`);
  const candCAfter = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candC.id } });
  assert(candCAfter.status === "NOT_SELECTED", `rejected candidate NOT_SELECTED (got ${candCAfter.status})`);
  assert(candCAfter.decisionNote === "ZZ P9 internal note" && candCAfter.decidedById === ctx.admin.id && Boolean(candCAfter.decidedAt), "decision fields set");
  assert((await facilityCanSee(candC.id, ctx.facility.id)) === 0, "rejected candidate hidden from the hospital");
  const dashC = await api(doctorC.token, "GET", "/doctor/dashboard");
  const entryC = (dashC.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(entryC?.displayStatus === "NOT_SELECTED", `doctor sees NOT_SELECTED (got ${entryC?.displayStatus})`);
  assert(!JSON.stringify(dashC.json).includes("ZZ P9 internal note"), "doctor dashboard does not leak the decision note");
  const docNotifsAfter = await prisma.notification.count({ where: { userId: doctorC.user.id, type: "APPLICATION_UPDATE" } });
  assert(docNotifsAfter - docNotifsBefore === 1, "rejected applicant gets one APPLICATION_UPDATE notification");
  const rejAgain = await api(ctx.adminToken, "POST", `/admin/candidates/${candC.id}/reject`, {});
  assert(rejAgain.status === 409 && rejAgain.json?.code === "INVALID_TRANSITION", `reject twice -> 409 INVALID_TRANSITION (got ${rejAgain.status})`);
  const rejAudit = await prisma.auditLog.count({ where: { entityType: "JobCandidate", entityId: candC.id, action: "CANDIDATE_REJECTED" } });
  assert(rejAudit === 1, `reject wrote one AuditLog row (got ${rejAudit})`);

  const list = await api(ctx.adminToken, "GET", `/admin/jobs/${ctx.job.id}/candidates`);
  assert(list.status === 200, `admin job candidates 200 (got ${list.status} ${JSON.stringify(list.json)})`);
  const rowC = (list.json.items || []).find((i: any) => i.id === candC.id);
  assert(rowC?.doctor?.fullName === "ZZ P9 Doctor C", "admin list shows the professional name");
  assert(rowC?.decisionNote === "ZZ P9 internal note" && rowC?.source === "APPLIED", "admin list shows source and decisionNote");
  assert("moreCandidatesRequestedAt" in (list.json || {}), "admin list carries moreCandidatesRequestedAt");
  const filtered = await api(ctx.adminToken, "GET", `/admin/jobs/${ctx.job.id}/candidates?status=FORWARDED`);
  assert((filtered.json.items || []).length > 0 && filtered.json.items.every((i: any) => i.status === "FORWARDED"), "status filter works");
  return { doctorC };
}

export async function sectionAdminRecommend(ctx: Ctx) {
  logStep("P9-T5: admin recommends professionals");
  const doctorD = await makeTestDoctor(ctx, "D", 12);
  const fwdNotifsBefore = await prisma.notification.count({ where: { userId: ctx.facilityUser.id, type: "CANDIDATES_FORWARDED" } });
  const rec = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doctorD.profile.id] });
  assert(rec.status === 200 && rec.json?.created === 1, `recommend -> { created: 1 } (got ${rec.status} ${JSON.stringify(rec.json)})`);
  const candD = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doctorD.profile.id } } });
  assert(candD.status === "FORWARDED" && candD.source === "RECOMMENDED", `recommended candidate FORWARDED + RECOMMENDED (got ${candD.status}/${candD.source})`);
  assert(candD.recommendedById === ctx.admin.id && candD.forwardedById === ctx.admin.id && Boolean(candD.forwardedAt), "recommendedBy / forwardedBy set");
  assert(candD.anonymousJobTitle === "ZZ P9 Consultant" && candD.anonymousSpecialtyId === ctx.specialty.id && candD.anonymousYearsOfExperience === 7, "anonymous snapshot from the profile");
  const fwdNotifsAfter = await prisma.notification.count({ where: { userId: ctx.facilityUser.id, type: "CANDIDATES_FORWARDED" } });
  assert(fwdNotifsAfter - fwdNotifsBefore === 1, "recommend sends one CANDIDATES_FORWARDED notification");
  const lastNotif = await prisma.notification.findFirst({ where: { userId: ctx.facilityUser.id, type: "CANDIDATES_FORWARDED" }, orderBy: { createdAt: "desc" } });
  assert(!/recommend/i.test(JSON.stringify(lastNotif?.data)), "hospital notification does not reveal the source");
  const dashD = await api(doctorD.token, "GET", "/doctor/dashboard");
  assert(!(dashD.json.applications || []).some((a: any) => a.jobId === ctx.job.id), "recommended doctor's dashboard does not list it");
  const recAudit = await prisma.auditLog.count({ where: { entityType: "JobCandidate", entityId: candD.id, action: "CANDIDATE_RECOMMENDED" } });
  assert(recAudit === 1, `recommend wrote one AuditLog row (got ${recAudit})`);

  // Fallbacks for an incomplete profile
  const doctorF = await makeTestDoctor(ctx, "F", 13, { yearsOfExperience: null });
  await prisma.doctorProfile.update({ where: { id: doctorF.profile.id }, data: { jobTitle: null } });
  const recF = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doctorF.profile.id] });
  assert(recF.status === 200, `recommend incomplete profile 200 (got ${recF.status} ${JSON.stringify(recF.json)})`);
  const candF = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doctorF.profile.id } } });
  assert(candF.anonymousJobTitle === ctx.job.title && candF.anonymousYearsOfExperience === 0, "missing jobTitle/experience fall back to job title / 0");

  const doctorE = await makeTestDoctor(ctx, "E", 14, { status: "PENDING_REVIEW" });
  const recE = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doctorE.profile.id] });
  assert(recE.status === 409 && recE.json?.code === "NOT_ELIGIBLE", `unapproved professional -> 409 NOT_ELIGIBLE (got ${recE.status} ${recE.json?.code})`);
  const doctorU = await makeTestDoctor(ctx, "U", 15, { isAvailable: false });
  const recU = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doctorU.profile.id] });
  assert(recU.status === 409 && recU.json?.code === "NOT_ELIGIBLE", `unavailable professional -> 409 NOT_ELIGIBLE (got ${recU.status} ${recU.json?.code})`);

  const draftJob = await prisma.job.create({
    data: {
      facilityId: ctx.facility.id,
      title: "ZZ P9 Draft Job",
      description: "ZZ P9 draft",
      specialtyId: ctx.specialty.id,
      cityId: ctx.city.id,
      countryId: ctx.country.id,
      employmentTypeId: ctx.employmentType.id,
      status: "DRAFT",
    },
  });
  const recDraft = await api(ctx.adminToken, "POST", `/admin/jobs/${draftJob.id}/candidates/recommend`, { doctorIds: [doctorD.profile.id] });
  assert(recDraft.status === 409 && recDraft.json?.code === "NOT_ELIGIBLE", `recommend to DRAFT job -> 409 NOT_ELIGIBLE (got ${recDraft.status} ${recDraft.json?.code})`);

  const recDup = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [ctx.doctorA.profile.id] });
  assert(recDup.status === 409 && recDup.json?.code === "ALREADY_CANDIDATE", `recommend existing candidate -> 409 ALREADY_CANDIDATE (got ${recDup.status} ${recDup.json?.code})`);
  const recMixed = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doctorU.profile.id, ctx.doctorA.profile.id] });
  assert(recMixed.status === 409, "mixed batch with an ineligible id fails as a whole");
}

export async function sectionAdminSuggestions(ctx: Ctx) {
  logStep("P9-T5: suggestions ranking");
  const others = await prisma.specialty.findMany({ where: { isActive: true, id: { not: ctx.specialty.id } }, take: 1 });
  assert(others.length === 1, "a second active specialty exists");
  const s2 = others[0];
  const job2 = await prisma.job.create({
    data: {
      facilityId: ctx.facility.id,
      title: "ZZ P9 Suggestions Job",
      description: "ZZ P9 suggestions",
      specialtyId: s2.id,
      cityId: ctx.city.id,
      countryId: ctx.country.id,
      employmentTypeId: ctx.employmentType.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
      minYearsExperience: 3,
    },
  });
  const primary = await makeTestDoctor(ctx, "SP", 21, { primarySpecialtyId: s2.id });
  const additional = await makeTestDoctor(ctx, "SA", 22, { additionalSpecialtyIds: [s2.id] });
  const noMatch = await makeTestDoctor(ctx, "SN", 23);

  async function allSuggestions() {
    const out: any[] = [];
    for (let page = 1; page < 200; page++) {
      const r = await api(ctx.adminToken, "GET", `/admin/jobs/${job2.id}/candidate-suggestions?page=${page}`);
      assert(r.status === 200 || page > 1, `suggestions 200 (got ${r.status} ${JSON.stringify(r.json)})`);
      assert((r.json.items || []).length <= 20, "at most 20 per page");
      out.push(...(r.json.items || []));
      if (!r.json.hasMore) break;
    }
    return out;
  }
  const all = await allSuggestions();
  const iP = all.findIndex((s) => s.doctorId === primary.profile.id);
  const iA = all.findIndex((s) => s.doctorId === additional.profile.id);
  assert(iP >= 0 && iA >= 0, `both matching professionals suggested (primary ${iP}, additional ${iA})`);
  assert(iP < iA, "primary-specialty match ranks above additional-specialty match");
  assert(all[iP].matchedOn.includes("primary") && all[iA].matchedOn.includes("additional"), "matchedOn reports primary / additional");
  assert(all[iP].matchedOn.includes("experience"), "matchedOn reports experience when years >= minimum");
  assert(!all.some((s) => s.doctorId === noMatch.profile.id), "professional with no specialty match is absent");

  const rec = await api(ctx.adminToken, "POST", `/admin/jobs/${job2.id}/candidates/recommend`, { doctorIds: [primary.profile.id] });
  assert(rec.status === 200, `recommend from suggestions 200 (got ${rec.status})`);
  const after = await allSuggestions();
  assert(!after.some((s) => s.doctorId === primary.profile.id), "existing candidate no longer suggested");
}

async function main() {
  console.log("Candidate pipeline (P9) verification\n");
  const ctx = await setup();
  await sectionProfessionalApply(ctx);
  await sectionProfessionalConsent(ctx);
  await sectionAdminScreening(ctx);
  await sectionAdminRecommend(ctx);
  await sectionAdminSuggestions(ctx);
  console.log("\nALL CANDIDATE PIPELINE CHECKS PASSED");
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
