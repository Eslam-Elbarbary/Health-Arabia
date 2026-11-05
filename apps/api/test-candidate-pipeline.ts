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

  // Applying after a hidden recommendation is covered by sectionFixApplyAfterRecommend.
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

  assert(req?.isOpen === true, "consent request isOpen while pending");
  const decline = await api(ctx.doctorB.token, "POST", `/doctor/consent/${release.id}/decline`);
  assert(decline.status === 200, `decline 200 (got ${decline.status} ${JSON.stringify(decline.json)})`);
  // Fix wave (finding 3): answers are one-shot.
  const declineAgain = await api(ctx.doctorB.token, "POST", `/doctor/consent/${release.id}/decline`);
  assert(declineAgain.status === 409 && declineAgain.json?.code === "CONSENT_NOT_PENDING", `decline twice -> 409 CONSENT_NOT_PENDING (got ${declineAgain.status} ${declineAgain.json?.code})`);
  const grantAfterDecline = await api(ctx.doctorB.token, "POST", `/doctor/consent/${release.id}/grant`);
  assert(grantAfterDecline.status === 409 && grantAfterDecline.json?.code === "CONSENT_NOT_PENDING", `grant after decline -> 409 CONSENT_NOT_PENDING (got ${grantAfterDecline.status} ${grantAfterDecline.json?.code})`);
  const consentAudits = await prisma.auditLog.count({ where: { entityType: "IdentityRelease", entityId: release.id, action: { in: ["DOCTOR_CONSENT_DECLINED", "DOCTOR_CONSENT_GRANTED"] } } });
  assert(consentAudits === 1, `exactly one consent audit row after decline + retries (got ${consentAudits})`);
  const releaseAfter = await prisma.identityRelease.findUniqueOrThrow({ where: { id: release.id } });
  assert(releaseAfter.doctorConsentStatus === "DECLINED" && releaseAfter.status === "REJECTED", "release unchanged by the rejected retries");
  const listAfter = await api(ctx.doctorB.token, "GET", "/doctor/consent-requests");
  const reqAfter = (listAfter.json.consentRequests || []).find((r: any) => r.hireRequestItemId === item.id);
  assert(reqAfter?.isOpen === false && reqAfter?.itemClosed === true, "consent request isOpen false / itemClosed true after decline");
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

/** 1 when the hospital dashboard (real API call) lists the candidate, else 0. */
async function facilityCanSee(ctx: Ctx, candidateId: string) {
  const dash = await api(ctx.facilityToken, "GET", "/facility/dashboard");
  assert(dash.status === 200, `facility dashboard 200 (got ${dash.status} ${JSON.stringify(dash.json)})`);
  return (dash.json.availableApplicants || []).some((a: any) => a.candidateId === candidateId) ? 1 : 0;
}

export async function sectionAdminScreening(ctx: Ctx) {
  logStep("P9-T5: admin forwards and rejects applicants");
  const candA = await prisma.jobCandidate.findUniqueOrThrow({
    where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: ctx.doctorA.profile.id } },
  });
  assert(candA.status === "PLATFORM_REVIEW", `doctor A starts in PLATFORM_REVIEW (got ${candA.status})`);
  assert((await facilityCanSee(ctx, candA.id)) === 0, "PLATFORM_REVIEW candidate is not visible to the hospital");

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
  assert((await facilityCanSee(ctx, candA.id)) === 1, "hospital dashboard shows forwarded candidate (GET /facility/dashboard)");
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
  assert((await facilityCanSee(ctx, candC.id)) === 0, "rejected candidate hidden from the hospital");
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

  // Fix wave (finding 2): unknown experience is not eligible; a missing title falls back to the specialty name.
  const doctorF = await makeTestDoctor(ctx, "F", 13, { yearsOfExperience: null });
  const recF = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doctorF.profile.id] });
  assert(recF.status === 409 && recF.json?.code === "NOT_ELIGIBLE", `recommend with unknown experience -> 409 NOT_ELIGIBLE (got ${recF.status} ${recF.json?.code})`);
  const doctorT = await makeTestDoctor(ctx, "T", 16);
  await prisma.doctorProfile.update({ where: { id: doctorT.profile.id }, data: { jobTitle: null } });
  const recT = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doctorT.profile.id] });
  assert(recT.status === 200, `recommend without job title 200 (got ${recT.status} ${JSON.stringify(recT.json)})`);
  const candT = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doctorT.profile.id } } });
  assert(candT.anonymousJobTitle === ctx.specialty.nameEn && candT.anonymousJobTitle !== ctx.job.title, `missing jobTitle falls back to the specialty name (got ${candT.anonymousJobTitle})`);
  const candA = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: ctx.doctorA.profile.id } } });
  const CODE_RE = /^CAND-[A-Z0-9]{6}$/;
  assert(CODE_RE.test(candD.candidateCode) && CODE_RE.test(candA.candidateCode), `applied and recommended codes share one format (${candA.candidateCode} / ${candD.candidateCode})`);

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

// ---------------------------------------------------------------------------
// Task 6: hospital side (forwarded candidates only, hire requests, request more, reveal)
// ---------------------------------------------------------------------------
const FORBIDDEN_KEYS = ["source", "applicationId", "doctorId", "email", "fullName"];

/** Every forbidden key found anywhere in the JSON, as dotted paths. */
function findForbiddenKeys(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => findForbiddenKeys(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(FORBIDDEN_KEYS.includes(k) ? [`${path}.${k}`] : []),
      ...findForbiddenKeys(v, `${path}.${k}`),
    ]);
  }
  return [];
}

export async function sectionHospital(ctx: Ctx) {
  logStep("P9-T6: hospital sees forwarded candidates only");
  const hospitalResponses: { label: string; json: unknown }[] = [];
  const hosp = async (label: string, method: string, path: string, body?: unknown) => {
    const r = await api(ctx.facilityToken, method, path, body);
    hospitalResponses.push({ label, json: r.json });
    return r;
  };

  const candA = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: ctx.doctorA.profile.id } } });
  assert(candA.status === "FORWARDED", `doctor A is FORWARDED (got ${candA.status})`);
  const doctorG = await makeTestDoctor(ctx, "G", 31);
  const applyG = await api(doctorG.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ P9 Consultant", yearsOfExperience: 7 });
  assert(applyG.status === 201, `doctor G applies (got ${applyG.status})`);
  const candG = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doctorG.profile.id } } });
  assert(candG.status === "PLATFORM_REVIEW", "doctor G is PLATFORM_REVIEW");

  const dash = await hosp("dashboard", "GET", "/facility/dashboard");
  assert(dash.status === 200, `dashboard 200 (got ${dash.status} ${JSON.stringify(dash.json)})`);
  const avail: any[] = dash.json.availableApplicants || [];
  const grouped = (dash.json.jobsWithApplicants || []).find((j: any) => j.jobId === ctx.job.id);
  assert(avail.some((a) => a.candidateId === candA.id), "dashboard lists the FORWARDED candidate");
  assert(!avail.some((a) => a.candidateId === candG.id), "PLATFORM_REVIEW candidate absent from dashboard availableApplicants");
  assert(Boolean(grouped) && !grouped.applicants.some((a: any) => a.candidateId === candG.id), "PLATFORM_REVIEW candidate absent from jobsWithApplicants");
  assert(avail.every((a) => ["FORWARDED", "SELECTED", "HIRED"].includes(a.status)), "dashboard only has FORWARDED/SELECTED/HIRED");
  const rowA = avail.find((a) => a.candidateId === candA.id);
  assert(rowA?.candidateCode === candA.candidateCode && rowA?.specialty && typeof rowA?.yearsOfExperience === "number", "row carries anonymous fields");
  const visibleOnJob = await prisma.jobCandidate.count({ where: { jobId: ctx.job.id, status: { in: ["FORWARDED", "SELECTED", "HIRED"] } } });
  assert(grouped.totalApplicants === visibleOnJob, `jobsWithApplicants total = visible count (${grouped.totalApplicants} vs ${visibleOnJob})`);

  const jobs = await hosp("jobs list", "GET", "/facility/jobs");
  assert(jobs.status === 200, `jobs list 200 (got ${jobs.status})`);
  const listed = (jobs.json.jobs || []).find((j: any) => j.id === ctx.job.id);
  assert(listed?.applicantsCount === visibleOnJob, `jobs list applicantsCount counts visible candidates only (got ${listed?.applicantsCount}, want ${visibleOnJob})`);

  const detail = await hosp("job detail", "GET", `/facility/jobs/${ctx.job.id}`);
  assert(detail.status === 200, `job detail 200 (got ${detail.status})`);
  const detailCands: any[] = detail.json.job?.candidates || [];
  assert(detailCands.some((c) => c.candidateId === candA.id) && !detailCands.some((c) => c.candidateId === candG.id), "job detail lists forwarded, not PLATFORM_REVIEW");

  logStep("P9-T6: hire requests take candidateIds");
  // Another facility with its own forwarded candidate
  const otherUser = await prisma.user.create({
    data: { email: `zz_p9_fac2_${ctx.ts}@test.com`, passwordHash: "x", displayName: "ZZ P9 Hospital 2", role: "FACILITY", status: "APPROVED" },
  });
  const otherFacility = await prisma.facility.create({
    data: { userId: otherUser.id, name: "ZZ P9 Hospital 2", cityId: ctx.city.id, countryId: ctx.country.id, officerName: "ZZ P9 Officer 2" },
  });
  const otherJob = await prisma.job.create({
    data: {
      facilityId: otherFacility.id, title: "ZZ P9 Other Job", description: "ZZ P9 other", specialtyId: ctx.specialty.id,
      cityId: ctx.city.id, countryId: ctx.country.id, employmentTypeId: ctx.employmentType.id, status: "PUBLISHED", publishedAt: new Date(),
    },
  });
  const doctorH = await makeTestDoctor(ctx, "H", 32);
  const otherCand = await prisma.jobCandidate.create({
    data: {
      jobId: otherJob.id, facilityId: otherFacility.id, doctorId: doctorH.profile.id, source: "RECOMMENDED", status: "FORWARDED",
      anonymousJobTitle: "ZZ P9 Consultant", anonymousSpecialtyId: ctx.specialty.id, anonymousYearsOfExperience: 7, forwardedAt: new Date(),
    },
  });

  const hrBefore = await prisma.hireRequest.count({ where: { facilityId: ctx.facility.id } });
  const mixed = await hosp("hire mixed", "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: [candA.id, candG.id] });
  assert(mixed.status === 404 && mixed.json?.code === "CANDIDATE_NOT_FOUND", `FORWARDED + PLATFORM_REVIEW -> 404 CANDIDATE_NOT_FOUND (got ${mixed.status} ${mixed.json?.code})`);
  const foreign = await hosp("hire foreign", "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: [candA.id, otherCand.id] });
  assert(foreign.status === 404 && foreign.json?.code === "CANDIDATE_NOT_FOUND", `another facility's candidate -> 404 CANDIDATE_NOT_FOUND (got ${foreign.status} ${foreign.json?.code})`);
  const foreignJob = await hosp("hire foreign job", "POST", "/facility/hire-requests", { jobId: otherJob.id, candidateIds: [otherCand.id] });
  assert(foreignJob.status === 404, `another facility's job -> 404 (got ${foreignJob.status})`);
  assert((await prisma.hireRequest.count({ where: { facilityId: ctx.facility.id } })) === hrBefore, "no HireRequest created by the rejected requests");
  assert((await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candA.id } })).status === "FORWARDED", "candidate A still FORWARDED after rejected requests");

  const candD = await prisma.jobCandidate.findFirstOrThrow({ where: { jobId: ctx.job.id, source: "RECOMMENDED", status: "FORWARDED", anonymousYearsOfExperience: 7 } });
  const adminHrBefore = await prisma.notification.count({ where: { userId: ctx.admin.id, type: "HIRE_REQUEST_UPDATE" } });
  const consentBefore = await prisma.notification.count({ where: { userId: ctx.doctorA.user.id, type: "IDENTITY_CONSENT_REQUEST" } });
  const ok = await hosp("hire ok", "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: [candA.id, candD.id], note: "ZZ P9 note" });
  assert(ok.status === 201 && ok.json?.itemsCount === 2, `valid hire request -> 201, 2 items (got ${ok.status} ${JSON.stringify(ok.json)})`);
  const [aAfter, dAfter] = await Promise.all([candA.id, candD.id].map((id) => prisma.jobCandidate.findUniqueOrThrow({ where: { id } })));
  assert(aAfter.status === "SELECTED" && dAfter.status === "SELECTED", `both candidates SELECTED (got ${aAfter.status}/${dAfter.status})`);
  const hr = await prisma.hireRequest.findUniqueOrThrow({ where: { id: ok.json.hireRequestId }, include: { items: { include: { identityRelease: true } } } });
  assert(hr.facilityNote === "ZZ P9 note", "note stored as facilityNote");
  assert(hr.items.length === 2 && hr.items.every((i) => [candA.id, candD.id].includes(i.jobCandidateId) && i.identityRelease), "items link candidates and have identity releases");
  assert((await prisma.notification.count({ where: { userId: ctx.admin.id, type: "HIRE_REQUEST_UPDATE" } })) > adminHrBefore, "platform admin notified HIRE_REQUEST_UPDATE");
  assert((await prisma.notification.count({ where: { userId: ctx.doctorA.user.id, type: "IDENTITY_CONSENT_REQUEST" } })) === consentBefore + 1, "doctor A gets a consent request notification");
  const again = await hosp("hire again", "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: [candA.id] });
  assert(again.status === 404 && again.json?.code === "CANDIDATE_NOT_FOUND", `SELECTED candidate cannot be requested again (got ${again.status} ${again.json?.code})`);

  const dash2 = await hosp("dashboard after hire", "GET", "/facility/dashboard");
  const rowA2 = (dash2.json.jobsWithApplicants || []).flatMap((j: any) => j.applicants).find((a: any) => a.candidateId === candA.id);
  assert(rowA2?.status === "SELECTED" && rowA2?.hireRequestStatus === "REQUESTED", `dashboard shows SELECTED + REQUESTED (got ${rowA2?.status}/${rowA2?.hireRequestStatus})`);

  logStep("P9-T6: request more candidates");
  const moreBefore = await prisma.notification.count({ where: { userId: ctx.admin.id, type: "MORE_CANDIDATES_REQUESTED" } });
  const more1 = await hosp("more 1", "POST", `/facility/jobs/${ctx.job.id}/request-more-candidates`);
  assert(more1.status === 200 && more1.json?.status === "success", `first request-more -> success (got ${more1.status} ${JSON.stringify(more1.json)})`);
  const jobAfter = await prisma.job.findUniqueOrThrow({ where: { id: ctx.job.id } });
  assert(Boolean(jobAfter.moreCandidatesRequestedAt), "moreCandidatesRequestedAt set");
  assert((await prisma.notification.count({ where: { userId: ctx.admin.id, type: "MORE_CANDIDATES_REQUESTED" } })) > moreBefore, "platform admin notified MORE_CANDIDATES_REQUESTED");
  const more2 = await hosp("more 2", "POST", `/facility/jobs/${ctx.job.id}/request-more-candidates`);
  assert(more2.status === 429 && more2.json?.code === "MORE_CANDIDATES_COOLDOWN", `second request-more -> 429 MORE_CANDIDATES_COOLDOWN (got ${more2.status} ${more2.json?.code})`);
  const retryAt = Date.parse(more2.json?.retryAt);
  assert(Math.abs(retryAt - (jobAfter.moreCandidatesRequestedAt!.getTime() + 24 * 3600 * 1000)) < 1000, `retryAt is requestedAt + 24h (got ${more2.json?.retryAt})`);
  const moreForeign = await hosp("more foreign", "POST", `/facility/jobs/${otherJob.id}/request-more-candidates`);
  assert(moreForeign.status === 404, `request-more on another facility's job -> 404 (got ${moreForeign.status})`);

  logStep("P9-T6: revealed profile by candidateId");
  const notYet = await hosp("reveal before release", "GET", `/facility/candidates/${candA.id}/revealed-profile`);
  assert(notYet.status === 403 && notYet.json?.code === "IDENTITY_NOT_RELEASED", `reveal before release -> 403 IDENTITY_NOT_RELEASED (got ${notYet.status} ${notYet.json?.code})`);
  const revealForeign = await hosp("reveal foreign", "GET", `/facility/candidates/${otherCand.id}/revealed-profile`);
  assert(revealForeign.status === 404, `reveal another facility's candidate -> 404 (got ${revealForeign.status})`);
  const revealHidden = await hosp("reveal platform review", "GET", `/facility/candidates/${candG.id}/revealed-profile`);
  assert(revealHidden.status === 404, `reveal PLATFORM_REVIEW candidate -> 404 (got ${revealHidden.status})`);

  for (const { label, json } of hospitalResponses) {
    const hits = findForbiddenKeys(json);
    assert(hits.length === 0, `key scan "${label}": no source/applicationId/doctorId/email/fullName (found ${hits.join(", ") || "none"})`);
  }

  // Migrated candidate (APPLIED, linked to its Application): seed an APPROVED + GRANTED release.
  const itemA = hr.items.find((i) => i.jobCandidateId === candA.id)!;
  await prisma.identityRelease.update({
    where: { id: itemA.identityRelease!.id },
    data: { status: "APPROVED", doctorConsentStatus: "GRANTED", doctorConsentAt: new Date(), decidedAt: new Date(), decidedById: ctx.admin.id },
  });
  const revealed = await api(ctx.facilityToken, "GET", `/facility/candidates/${candA.id}/revealed-profile`);
  assert(revealed.status === 200, `revealed profile 200 after APPROVED + GRANTED (got ${revealed.status} ${JSON.stringify(revealed.json)})`);
  assert(revealed.json?.revealedProfile?.fullName === "ZZ P9 Doctor A", `revealed profile returns the name (got ${revealed.json?.revealedProfile?.fullName})`);
  assert(revealed.json?.revealedProfile?.candidateCode === candA.candidateCode, "revealed profile keeps the candidate code");
  const revealHits = findForbiddenKeys(revealed.json).filter((p) => !/\.(fullName|email)$/.test(p));
  assert(revealHits.length === 0, `revealed profile has no source/applicationId/doctorId (found ${revealHits.join(", ") || "none"})`);
  const audit = await prisma.auditLog.count({ where: { action: "VIEW_REVEALED_IDENTITY", entityId: ctx.doctorA.profile.id } });
  assert(audit >= 1, "revealed profile view is audit-logged");
}

// ---------------------------------------------------------------------------
// Task 7: closing a job sweeps its open candidates
// ---------------------------------------------------------------------------
export async function sectionCloseJob(ctx: Ctx) {
  logStep("P9-T7: close job (hospital + admin), sweep, cancelled item");
  const pwHash = await hashPassword("ZzP9Pass123!");
  const mkDoc = async (label: string, n: number) => {
    const user = await prisma.user.create({
      data: {
        email: `zz_p9_close_${label}_${ctx.ts}@test.com`, passwordHash: pwHash, displayName: `ZZ P9 Close ${label}`,
        role: "DOCTOR", status: "APPROVED", mobileE164: `+9664${String(ctx.ts + n + 50).slice(-8)}`,
      },
    });
    const profile = await prisma.doctorProfile.create({
      data: { userId: user.id, fullName: `ZZ P9 Close ${label}`, primarySpecialtyId: ctx.specialty.id, yearsOfExperience: 5, jobTitle: "ZZ P9 Consultant" },
    });
    return { user, profile };
  };
  const mkJob = (title: string) =>
    prisma.job.create({
      data: {
        facilityId: ctx.facility.id, title, description: "ZZ P9 close test", specialtyId: ctx.specialty.id, cityId: ctx.city.id,
        countryId: ctx.country.id, employmentTypeId: ctx.employmentType.id, status: "PUBLISHED", publishedAt: new Date(),
      },
    });
  const mkCand = (jobId: string, doctorId: string, source: "APPLIED" | "RECOMMENDED", status: "PLATFORM_REVIEW" | "FORWARDED" | "SELECTED") =>
    prisma.jobCandidate.create({
      data: {
        jobId, facilityId: ctx.facility.id, doctorId, source, status,
        anonymousJobTitle: "ZZ P9 Consultant", anonymousSpecialtyId: ctx.specialty.id, anonymousYearsOfExperience: 5,
      },
    });

  const d1 = await mkDoc("applied", 1);
  const d2 = await mkDoc("forwarded", 2);
  const d3 = await mkDoc("selected", 3);
  const d4 = await mkDoc("adminjob", 4);
  const job = await mkJob("ZZ P9 Close Job");
  const cP = await mkCand(job.id, d1.profile.id, "APPLIED", "PLATFORM_REVIEW");
  const cF = await mkCand(job.id, d2.profile.id, "RECOMMENDED", "FORWARDED");
  const cS = await mkCand(job.id, d3.profile.id, "RECOMMENDED", "SELECTED");
  // Recommended, once selected (cancelled item), back in FORWARDED: knows the job, so gets the neutral notice.
  const d5 = await mkDoc("everselected", 5);
  const cE = await mkCand(job.id, d5.profile.id, "RECOMMENDED", "FORWARDED");
  const hrE = await prisma.hireRequest.create({ data: { jobId: job.id, facilityId: ctx.facility.id } });
  await prisma.hireRequestItem.create({ data: { hireRequestId: hrE.id, jobId: job.id, jobCandidateId: cE.id, status: "CANCELLED", closedAt: new Date() } });
  await prisma.hireRequest.update({ where: { id: hrE.id }, data: { status: "CANCELLED", closedAt: new Date() } });
  const hr = await prisma.hireRequest.create({ data: { jobId: job.id, facilityId: ctx.facility.id, facilityNote: "ZZ P9 close hire request" } });
  const item = await prisma.hireRequestItem.create({ data: { hireRequestId: hr.id, jobId: job.id, jobCandidateId: cS.id } });
  const release = await prisma.identityRelease.create({ data: { hireRequestItemId: item.id } });

  const bad = await api(ctx.facilityToken, "POST", "/facility/jobs/not-a-uuid/close");
  assert(bad.status === 404, `close with a non-UUID id -> 404 (got ${bad.status})`);

  const closed = await api(ctx.facilityToken, "POST", `/facility/jobs/${job.id}/close`);
  assert(closed.status === 200, `facility close returns 200 (got ${closed.status} ${JSON.stringify(closed.json)})`);
  const jobRow = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  assert(jobRow.status === "CLOSED" && Boolean(jobRow.closedAt), "job is CLOSED with closedAt set");
  const st = async (id: string) => (await prisma.jobCandidate.findUniqueOrThrow({ where: { id } })).status;
  assert((await st(cP.id)) === "NOT_SELECTED", "PLATFORM_REVIEW candidate swept to NOT_SELECTED");
  assert((await st(cF.id)) === "NOT_SELECTED", "FORWARDED candidate swept to NOT_SELECTED");
  assert((await st(cS.id)) === "SELECTED", "SELECTED candidate left alone");

  const n1 = await prisma.notification.findMany({ where: { userId: d1.user.id, type: "APPLICATION_UPDATE" } });
  assert(n1.length === 1, `applied professional gets one APPLICATION_UPDATE (got ${n1.length})`);
  const nd: any = n1[0]?.data;
  assert(nd?.title === "Application update" && nd?.body === "This opportunity is no longer open.", "notification uses neutral copy");
  const n2 = await prisma.notification.count({ where: { userId: d2.user.id, type: "APPLICATION_UPDATE" } });
  assert(n2 === 0, "recommended professional is not notified");
  const n5 = await prisma.notification.count({ where: { userId: d5.user.id, type: "APPLICATION_UPDATE" } });
  assert(n5 === 1, `ever-selected recommended professional gets the neutral notice (got ${n5})`);
  assert((await st(cE.id)) === "NOT_SELECTED", "ever-selected recommended candidate swept to NOT_SELECTED");

  // Fix wave (findings 4, 7): no hire request / forward on a closed job.
  const hrClosed = await api(ctx.facilityToken, "POST", "/facility/hire-requests", { jobId: job.id, candidateIds: [cS.id] });
  assert(hrClosed.status === 409 && hrClosed.json?.code === "INVALID_TRANSITION", `hire request on a CLOSED job -> 409 INVALID_TRANSITION (got ${hrClosed.status} ${hrClosed.json?.code})`);
  const d6 = await mkDoc("lateapplicant", 6);
  const cLate = await mkCand(job.id, d6.profile.id, "APPLIED", "PLATFORM_REVIEW");
  const fwdClosed = await api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [cLate.id] });
  assert(fwdClosed.status === 409 && fwdClosed.json?.code === "INVALID_TRANSITION", `forward on a CLOSED job -> 409 INVALID_TRANSITION (got ${fwdClosed.status} ${fwdClosed.json?.code})`);
  assert((await st(cLate.id)) === "PLATFORM_REVIEW", "rejected forward wrote nothing");
  const audit = await prisma.auditLog.count({ where: { action: "JOB_CLOSED", entityId: job.id } });
  assert(audit === 1, "close is audit-logged");

  const again = await api(ctx.facilityToken, "POST", `/facility/jobs/${job.id}/close`);
  assert(again.status === 409 && again.json?.code === "INVALID_TRANSITION", `closing again -> 409 INVALID_TRANSITION (got ${again.status} ${again.json?.code})`);
  const adminAgain = await api(ctx.adminToken, "POST", `/admin/jobs/${job.id}/close`);
  assert(adminAgain.status === 409 && adminAgain.json?.code === "INVALID_TRANSITION", `admin close of closed job -> 409 (got ${adminAgain.status})`);

  const more = await api(ctx.facilityToken, "POST", `/facility/jobs/${job.id}/request-more-candidates`);
  assert(more.status === 409 && more.json?.code === "INVALID_TRANSITION", `request-more on a closed job -> 409 INVALID_TRANSITION (got ${more.status} ${more.json?.code})`);

  // Cancelled hire item on a closed job -> candidate NOT_SELECTED (not FORWARDED).
  const revoke = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${release.id}/revoke`, { reasonNote: "ZZ P9" });
  assert(revoke.status === 200, `release revoke returns 200 (got ${revoke.status} ${JSON.stringify(revoke.json)})`);
  const itemRow = await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id } });
  assert(itemRow.status === "CANCELLED", "hire item CANCELLED");
  assert((await st(cS.id)) === "NOT_SELECTED", "cancelled item on a closed job -> candidate NOT_SELECTED");

  // Admin close.
  const job2 = await mkJob("ZZ P9 Admin Close Job");
  const c4 = await mkCand(job2.id, d4.profile.id, "APPLIED", "PLATFORM_REVIEW");
  const adminClose = await api(ctx.adminToken, "POST", `/admin/jobs/${job2.id}/close`);
  assert(adminClose.status === 200, `admin close returns 200 (got ${adminClose.status} ${JSON.stringify(adminClose.json)})`);
  assert((await st(c4.id)) === "NOT_SELECTED", "admin close sweeps the candidate");
  const j2 = await prisma.job.findUniqueOrThrow({ where: { id: job2.id } });
  assert(j2.status === "CLOSED" && Boolean(j2.closedAt), "admin-closed job is CLOSED with closedAt");
  const n4 = await prisma.notification.count({ where: { userId: d4.user.id, type: "APPLICATION_UPDATE" } });
  assert(n4 === 1, "admin close notifies the applied professional");
  const audit2 = await prisma.auditLog.count({ where: { action: "JOB_CLOSED", entityId: job2.id, actorId: ctx.admin.id } });
  assert(audit2 === 1, "admin close is audit-logged with the admin as actor");
  const missing = await api(ctx.adminToken, "POST", "/admin/jobs/00000000-0000-4000-8000-000000000000/close");
  assert(missing.status === 404, `admin close of an unknown job -> 404 (got ${missing.status})`);

  // Carried from Task 6: non-UUID ids on hire-requests are 404, not 500.
  const hrBadJob = await api(ctx.facilityToken, "POST", "/facility/hire-requests", { jobId: "nope", candidateIds: [cP.id] });
  assert(hrBadJob.status === 404 && hrBadJob.json?.code === "NOT_FOUND", `hire-request non-UUID jobId -> 404 NOT_FOUND (got ${hrBadJob.status} ${hrBadJob.json?.code})`);
  const hrBadCand = await api(ctx.facilityToken, "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: ["nope"] });
  assert(hrBadCand.status === 404 && hrBadCand.json?.code === "CANDIDATE_NOT_FOUND", `hire-request non-UUID candidate -> 404 CANDIDATE_NOT_FOUND (got ${hrBadCand.status} ${hrBadCand.json?.code})`);
}

// ---------------------------------------------------------------------------
// Fix wave: recommendation followed by an application (finding 5)
// ---------------------------------------------------------------------------
export async function sectionFixApplyAfterRecommend(ctx: Ctx) {
  logStep("Fix wave: recommended professional applies");
  const doc = await makeTestDoctor(ctx, "RA", 41);
  const rec = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doc.profile.id] });
  assert(rec.status === 200, `recommend 200 (got ${rec.status})`);
  const before = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doc.profile.id } } });
  const hospRow = async () => {
    const d = await api(ctx.facilityToken, "GET", "/facility/dashboard");
    return JSON.stringify((d.json.availableApplicants || []).find((a: any) => a.candidateId === before.id));
  };
  const hospBefore = await hospRow();
  assert(Boolean(hospBefore), "hospital sees the recommended candidate");

  const apply = await api(doc.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ P9 Other Title", yearsOfExperience: 9 });
  assert(apply.status === 201, `apply after recommendation -> 201 (got ${apply.status} ${JSON.stringify(apply.json)})`);
  const after = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: before.id } });
  assert(after.source === "APPLIED", `candidate source APPLIED (got ${after.source})`);
  assert(after.status === before.status, `candidate status unchanged (${before.status} -> ${after.status})`);
  assert(after.candidateCode === before.candidateCode && apply.json?.candidateCode === before.candidateCode, "candidate code kept and returned");
  assert(after.applicationId === apply.json?.applicationId, "candidate linked to the new application");
  assert(after.anonymousJobTitle === before.anonymousJobTitle && after.anonymousYearsOfExperience === before.anonymousYearsOfExperience, "anonymous snapshot unchanged");
  const sub = await prisma.applicationSubmission.findUnique({ where: { applicationId: apply.json.applicationId } });
  assert(Boolean(sub), "application submission created");
  const dash = await api(doc.token, "GET", "/doctor/dashboard");
  const entry = (dash.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(entry?.displayStatus === "UNDER_REVIEW", `doctor dashboard shows UNDER_REVIEW (got ${entry?.displayStatus})`);
  assert((await hospRow()) === hospBefore, "hospital sees no change");
  const audit = await prisma.auditLog.count({ where: { entityType: "JobCandidate", entityId: before.id, action: "RECOMMENDATION_FOLLOWED_BY_APPLICATION" } });
  assert(audit === 1, `one RECOMMENDATION_FOLLOWED_BY_APPLICATION audit row (got ${audit})`);
  const again = await api(doc.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "x", yearsOfExperience: 9 });
  assert(again.status === 409 && again.json?.code === "ALREADY_APPLIED", `second apply -> 409 ALREADY_APPLIED (got ${again.status} ${again.json?.code})`);
}

// ---------------------------------------------------------------------------
// Privacy rule: applying after an Admin rejected the professional's nomination starts a fresh review
// ---------------------------------------------------------------------------
export async function sectionRejectedRecommendationThenApply(ctx: Ctx) {
  logStep("Privacy: rejected recommendation, then the professional applies");
  const doc = await makeTestDoctor(ctx, "RR", 51);
  const rec = await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doc.profile.id] });
  assert(rec.status === 200, `recommend 200 (got ${rec.status})`);
  const cand = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doc.profile.id } } });
  const rej = await api(ctx.adminToken, "POST", `/admin/candidates/${cand.id}/reject`, { note: "ZZ P9 rejected nomination note" });
  assert(rej.status === 200, `admin rejects the nomination (got ${rej.status})`);
  const rejected = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: cand.id } });
  assert(rejected.status === "NOT_SELECTED" && rejected.source === "RECOMMENDED", "nomination is NOT_SELECTED");

  // Approved-account and open-job checks still run before anything is touched.
  await prisma.user.update({ where: { id: doc.user.id }, data: { status: "PENDING_REVIEW" } });
  const notApproved = await api(doc.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { yearsOfExperience: 9 });
  assert(notApproved.status === 403 && notApproved.json?.code === "ACCOUNT_NOT_APPROVED", `unapproved account -> 403 ACCOUNT_NOT_APPROVED (got ${notApproved.status} ${notApproved.json?.code})`);
  await prisma.user.update({ where: { id: doc.user.id }, data: { status: "APPROVED" } });
  const closedJob = await prisma.job.create({
    data: {
      facilityId: ctx.facility.id, title: "ZZ P9 Closed Job RR", description: "ZZ P9 closed", specialtyId: ctx.specialty.id,
      cityId: ctx.city.id, countryId: ctx.country.id, employmentTypeId: ctx.employmentType.id, status: "CLOSED", closedAt: new Date(),
    },
  });
  const onClosed = await api(doc.token, "POST", `/doctor/jobs/${closedJob.id}/apply`, { yearsOfExperience: 9 });
  assert(onClosed.status === 404, `apply to a closed job -> 404 (got ${onClosed.status})`);
  const untouched = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: cand.id } });
  assert(untouched.status === "NOT_SELECTED" && untouched.applicationId === null, "failed checks leave the nomination untouched");

  // Doctor applies: same row, fresh platform review, new code and snapshot.
  const apply = await api(doc.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ P9 Fresh Title", yearsOfExperience: 9 });
  assert(apply.status === 201, `apply after rejected nomination -> 201 (got ${apply.status} ${JSON.stringify(apply.json)})`);
  const rows = await prisma.jobCandidate.findMany({ where: { jobId: ctx.job.id, doctorId: doc.profile.id } });
  assert(rows.length === 1 && rows[0].id === cand.id, "no duplicate candidacy: the same row is reused");
  const after = rows[0];
  assert(after.status === "PLATFORM_REVIEW", `candidacy starts in PLATFORM_REVIEW (got ${after.status})`);
  assert(after.source === "APPLIED" && after.applicationId === apply.json?.applicationId, "candidacy is APPLIED and linked to the application");
  assert(after.candidateCode !== cand.candidateCode && apply.json?.candidateCode === after.candidateCode, "new candidate code (the hospital saw the old one)");
  assert(after.anonymousJobTitle === "ZZ P9 Fresh Title" && after.anonymousYearsOfExperience === 9, "anonymous snapshot comes from the application");
  assert(after.decidedAt === null && after.decisionNote === null && after.forwardedAt === null && after.closedAt === null, "rejection and forwarding fields cleared on the row");

  // History is preserved internally.
  const reopenAudit = await prisma.auditLog.findMany({ where: { entityType: "JobCandidate", entityId: cand.id, action: "REJECTED_RECOMMENDATION_REOPENED_BY_APPLICATION" } });
  assert(reopenAudit.length === 1, `one reopen audit row (got ${reopenAudit.length})`);
  const prev = (reopenAudit[0].metadata as any)?.previous;
  assert(prev?.status === "NOT_SELECTED" && prev?.candidateCode === cand.candidateCode && prev?.decisionNote === "ZZ P9 rejected nomination note", "audit keeps the old status, code and rejection note");
  const origAudits = await prisma.auditLog.count({ where: { entityId: cand.id, action: { not: "REJECTED_RECOMMENDATION_REOPENED_BY_APPLICATION" } } });
  assert(origAudits >= 2, `earlier recommend/reject audit rows still exist (got ${origAudits})`);

  // Nothing reveals the earlier nomination or rejection.
  const forbidden = /recommend|nominat|reject|not.?selected/i;
  const dash = await api(doc.token, "GET", "/doctor/dashboard");
  const entry = (dash.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(entry?.displayStatus === "UNDER_REVIEW", `doctor dashboard shows UNDER_REVIEW (got ${entry?.displayStatus})`);
  assert(!forbidden.test(JSON.stringify(entry)), "doctor dashboard entry has no trace of the nomination");
  const form = await api(doc.token, "GET", `/doctor/jobs/${ctx.job.id}/application-form`);
  assert(!forbidden.test(JSON.stringify(form.json?.existingApplication ?? {})), "doctor job detail has no trace of the nomination");
  assert(!forbidden.test(JSON.stringify(apply.json)), "apply response has no trace of the nomination");
  const docNotes = await prisma.notification.findMany({ where: { userId: doc.user.id } });
  assert(!docNotes.some((n) => forbidden.test(JSON.stringify(n.data))), "doctor notifications have no trace of the nomination");
  const hosp = await api(ctx.facilityToken, "GET", "/facility/dashboard");
  const hospJson = JSON.stringify(hosp.json);
  assert(!hospJson.includes(after.candidateCode) && !hospJson.includes(cand.id), "hospital does not see the candidacy while it is in platform review");
  assert(!hospJson.includes(cand.candidateCode), "hospital no longer sees the old code");

  // Normal review flow continues: forward -> hospital sees it under the new code only.
  const fwd = await api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [cand.id] });
  assert(fwd.status === 200, `admin forwards the fresh application (got ${fwd.status})`);
  const hosp2 = await api(ctx.facilityToken, "GET", "/facility/dashboard");
  const row = (hosp2.json.availableApplicants || []).find((a: any) => a.candidateId === cand.id);
  assert(row?.candidateCode === after.candidateCode && row?.status === "FORWARDED", "hospital sees the candidate under the new code after forwarding");

  const again = await api(doc.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { yearsOfExperience: 9 });
  assert(again.status === 409 && again.json?.code === "ALREADY_APPLIED", `second apply -> 409 ALREADY_APPLIED (got ${again.status} ${again.json?.code})`);
}

// ---------------------------------------------------------------------------
// Fix wave: placement for recommended + applied candidates (finding 1), consent guards (finding 3)
// ---------------------------------------------------------------------------
async function hireFlow(ctx: Ctx, candidateId: string) {
  const hr = await api(ctx.facilityToken, "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: [candidateId] });
  assert(hr.status === 201, `hire request 201 (got ${hr.status} ${JSON.stringify(hr.json)})`);
  const item = await prisma.hireRequestItem.findFirstOrThrow({ where: { jobCandidateId: candidateId, closedAt: null }, include: { identityRelease: true } });
  return { item, releaseId: item.identityRelease!.id };
}

export async function sectionFixPlacementAndConsent(ctx: Ctx) {
  logStep("Fix wave: recommended candidate reaches HIRED via item complete-placement");
  const doc = await makeTestDoctor(ctx, "RP", 42);
  assert((await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doc.profile.id] })).status === 200, "recommend 200");
  const cand = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doc.profile.id } } });
  const { item, releaseId } = await hireFlow(ctx, cand.id);
  assert((await prisma.jobCandidate.findUniqueOrThrow({ where: { id: cand.id } })).status === "SELECTED", "candidate SELECTED");
  const notReady = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, {});
  assert(notReady.status === 409 && notReady.json?.code === "PLACEMENT_NOT_READY", `complete before consent -> 409 PLACEMENT_NOT_READY (got ${notReady.status} ${notReady.json?.code})`);
  const [g1, g2] = await Promise.all([
    api(doc.token, "POST", `/doctor/consent/${releaseId}/grant`),
    api(doc.token, "POST", `/doctor/consent/${releaseId}/grant`),
  ]);
  const gs = [g1.status, g2.status].sort();
  assert(gs[0] === 200 && gs[1] === 409, `double grant: one 200, one 409 (got ${g1.status} / ${g2.status})`);
  const grantAudits = await prisma.auditLog.count({ where: { entityType: "IdentityRelease", entityId: releaseId, action: "DOCTOR_CONSENT_GRANTED" } });
  assert(grantAudits === 1, `exactly one DOCTOR_CONSENT_GRANTED audit row (got ${grantAudits})`);
  const appr = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/approve`, { decisionNote: "ZZ P9 fix wave" });
  assert(appr.status === 200, `release approved (got ${appr.status} ${JSON.stringify(appr.json)})`);
  const declineLive = await api(doc.token, "POST", `/doctor/consent/${releaseId}/decline`);
  assert(declineLive.status === 409 && declineLive.json?.code === "CONSENT_NOT_PENDING", `decline after GRANTED+APPROVED -> 409 (got ${declineLive.status} ${declineLive.json?.code})`);
  assert((await prisma.identityRelease.findUniqueOrThrow({ where: { id: releaseId } })).status === "APPROVED", "live release untouched by the decline");
  const bad = await api(ctx.adminToken, "POST", "/admin/hire-requests/items/not-a-uuid/complete-placement", {});
  assert(bad.status === 404, `complete-placement non-UUID item -> 404 (got ${bad.status})`);
  const done = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, { note: "ZZ P9 placement" });
  assert(done.status === 200 && done.json?.status === "success", `item complete-placement 200 (got ${done.status} ${JSON.stringify(done.json)})`);
  const candAfter = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: cand.id } });
  assert(candAfter.status === "HIRED" && Boolean(candAfter.closedAt), `recommended candidate HIRED (got ${candAfter.status})`);
  assert((await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id } })).status === "HIRED", "item HIRED");
  const twice = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, {});
  assert(twice.status === 409, `complete twice -> 409 (got ${twice.status})`);
  const docDash = await api(doc.token, "GET", "/doctor/dashboard");
  assert((docDash.json.applications || []).find((a: any) => a.jobId === ctx.job.id)?.displayStatus === "HIRED", "doctor sees HIRED");

  logStep("Fix wave: old application route still completes a placement (delegates)");
  const docQ = await makeTestDoctor(ctx, "RQ", 43);
  const applyQ = await api(docQ.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ P9 Consultant", yearsOfExperience: 7 });
  assert(applyQ.status === 201, "doctor Q applies");
  const candQ = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId: applyQ.json.applicationId } });
  assert((await api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [candQ.id] })).status === 200, "forward Q");
  const q = await hireFlow(ctx, candQ.id);
  assert((await api(docQ.token, "POST", `/doctor/consent/${q.releaseId}/grant`)).status === 200, "Q grants");
  assert((await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${q.releaseId}/approve`, {})).status === 200, "Q release approved");
  const oldRoute = await api(ctx.adminToken, "POST", `/admin/applications/${applyQ.json.applicationId}/complete-placement`, {});
  assert(oldRoute.status === 200, `old route complete-placement 200 (got ${oldRoute.status} ${JSON.stringify(oldRoute.json)})`);
  assert((await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candQ.id } })).status === "HIRED", "applied candidate HIRED via old route");
  const facNotif = await prisma.notification.findFirst({ where: { userId: ctx.facilityUser.id, type: "HIRE_REQUEST_UPDATE" }, orderBy: { createdAt: "desc" } });
  assert(!JSON.stringify(facNotif?.data).includes("applicationId"), "hospital placement notification carries no applicationId");

  logStep("Fix wave: grant after the platform rejects the release -> 409");
  const docS = await makeTestDoctor(ctx, "RS", 44);
  assert((await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [docS.profile.id] })).status === 200, "recommend S");
  const candS = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: docS.profile.id } } });
  const s = await hireFlow(ctx, candS.id);
  const rej = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${s.releaseId}/reject`, { decisionNote: "ZZ P9 reject" });
  assert(rej.status === 200, `admin rejects release (got ${rej.status})`);
  const grantLate = await api(docS.token, "POST", `/doctor/consent/${s.releaseId}/grant`);
  assert(grantLate.status === 409 && grantLate.json?.code === "CONSENT_NOT_PENDING", `grant after admin reject -> 409 CONSENT_NOT_PENDING (got ${grantLate.status} ${grantLate.json?.code})`);
  const auditsS = await prisma.auditLog.count({ where: { entityType: "IdentityRelease", entityId: s.releaseId, action: { in: ["DOCTOR_CONSENT_GRANTED", "DOCTOR_CONSENT_DECLINED"] } } });
  assert(auditsS === 0, `no consent audit row for the rejected grant (got ${auditsS})`);
  const dashS = await api(docS.token, "GET", "/doctor/dashboard");
  const cardS = (dashS.json.consentRequests || []).find((r: any) => r.id === s.releaseId);
  assert(cardS?.isOpen === false && cardS?.itemClosed === true, `dashboard consent card closed (isOpen ${cardS?.isOpen}, itemClosed ${cardS?.itemClosed})`);
}

async function main() {
  console.log("Candidate pipeline (P9) verification\n");
  const ctx = await setup();
  await sectionProfessionalApply(ctx);
  await sectionProfessionalConsent(ctx);
  await sectionAdminScreening(ctx);
  await sectionAdminRecommend(ctx);
  await sectionAdminSuggestions(ctx);
  await sectionHospital(ctx);
  await sectionFixApplyAfterRecommend(ctx);
  await sectionRejectedRecommendationThenApply(ctx);
  await sectionFixPlacementAndConsent(ctx);
  await sectionCloseJob(ctx);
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
