/**
 * Candidate pipeline (P9) end-to-end checks against the running API (http://localhost:4000).
 * Run: npx tsx test-candidate-pipeline.ts
 *
 * Layout: `setup()` builds the shared fixtures (all named "ZZ P9 ..."), then each
 * `section*` function runs one area in order from `main()`. Later tasks append sections.
 */
import { prisma } from "./src/lib/prisma";
import { generateSessionToken, hashSessionToken, hashPassword } from "./src/lib/security";

export const API_BASE = process.env.API_BASE ?? "http://localhost:4000/api";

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
export async function sectionProfessionalOffer(ctx: Ctx) {
  logStep("Offers: the professional answers the hospital's offer from their own account (no consent step)");
  const candidate = await prisma.jobCandidate.findUniqueOrThrow({
    where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: ctx.doctorB.profile.id } },
  });
  await prisma.jobCandidate.update({ where: { id: candidate.id }, data: { status: "SELECTED" } });
  const hireRequest = await prisma.hireRequest.create({
    data: { jobId: ctx.job.id, facilityId: ctx.facility.id, facilityNote: "ZZ P9 hire request" },
  });
  const item = await prisma.hireRequestItem.create({
    data: { hireRequestId: hireRequest.id, jobId: ctx.job.id, jobCandidateId: candidate.id, status: "AGREED" },
  });
  // Disclosed by the admin alone: consent stays at its untouched default.
  const release = await prisma.identityRelease.create({
    data: { hireRequestItemId: item.id, status: "APPROVED", decidedAt: new Date(), decidedById: ctx.admin.id, doctorIdentityVisible: true, hospitalIdentityVisible: true },
  });
  assert(release.doctorConsentStatus === "PENDING", "release APPROVED while consent untouched (no consent step in the database)");
  await prisma.hireRequestItem.update({ where: { id: item.id }, data: { offerStatus: "PENDING", offeredAt: new Date(), offerNote: "ZZ P9 offer" } });

  const dash = await api(ctx.doctorB.token, "GET", "/doctor/dashboard");
  const entry = (dash.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(entry?.displayStatus === "OFFER_RECEIVED", `candidate with a pending offer shows OFFER_RECEIVED (got ${entry?.displayStatus})`);
  assert(!("consentRequests" in dash.json), "doctor dashboard no longer returns consentRequests");

  const list = await api(ctx.doctorB.token, "GET", "/doctor/offers");
  assert(list.status === 200, `offers 200 (got ${list.status})`);
  const offer = (list.json.offers || []).find((o: any) => o.hireRequestItemId === item.id);
  assert(offer?.canRespond === true && offer?.offerStatus === "PENDING", "offer listed and open for the professional");
  assert(offer?.jobTitle === ctx.job.title && offer?.facilityName === ctx.facility.name, "offer shows the job and (disclosed) hospital name");

  for (const [m, path] of [["GET", "/doctor/consent-requests"], ["POST", `/doctor/consent/${release.id}/grant`], ["POST", `/doctor/consent/${release.id}/decline`], ["POST", `/doctor/consent/${release.id}/revoke`]] as const) {
    const r = await api(ctx.doctorB.token, m, path);
    assert(r.status === 410 && r.json?.code === "CONSENT_STEP_REMOVED", `${m} ${path} -> 410 CONSENT_STEP_REMOVED (got ${r.status} ${r.json?.code})`);
  }

  const stranger = await api(ctx.doctorA.token, "POST", `/doctor/offers/${item.id}/accept`);
  assert(stranger.status === 404, `another professional cannot answer this offer -> 404 (got ${stranger.status})`);
  const asAdmin = await api(ctx.adminToken, "POST", `/doctor/offers/${item.id}/accept`);
  assert(asAdmin.status === 401 || asAdmin.status === 403, `admin cannot answer on the candidate's behalf (got ${asAdmin.status})`);
  const asHospital = await api(ctx.facilityToken, "POST", `/doctor/offers/${item.id}/accept`);
  assert(asHospital.status === 401 || asHospital.status === 403, `hospital cannot answer its own offer (got ${asHospital.status})`);

  const decline = await api(ctx.doctorB.token, "POST", `/doctor/offers/${item.id}/decline`, { note: "ZZ P9 relocating" });
  assert(decline.status === 200 && decline.json?.offer?.offerStatus === "DECLINED", `decline 200 (got ${decline.status} ${JSON.stringify(decline.json)})`);
  const declineAgain = await api(ctx.doctorB.token, "POST", `/doctor/offers/${item.id}/decline`);
  assert(declineAgain.status === 409 && declineAgain.json?.code === "OFFER_NOT_PENDING", `decline twice -> 409 OFFER_NOT_PENDING (got ${declineAgain.status} ${declineAgain.json?.code})`);
  const acceptAfter = await api(ctx.doctorB.token, "POST", `/doctor/offers/${item.id}/accept`);
  assert(acceptAfter.status === 409, `accept after decline -> 409 (got ${acceptAfter.status})`);
  const audits = await prisma.auditLog.count({ where: { entityId: item.id, action: { in: ["EMPLOYMENT_OFFER_ACCEPTED", "EMPLOYMENT_OFFER_DECLINED"] } } });
  assert(audits === 1, `exactly one offer-answer audit row (got ${audits})`);
  const itemAfter = await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id } });
  assert(itemAfter.offerStatus === "DECLINED" && itemAfter.offerResponseNote === "ZZ P9 relocating" && !itemAfter.closedAt, "answer stored; the item stays open for the admin's outcome");
  const dbGuard = await prisma.hireRequestItem.update({ where: { id: item.id }, data: { offerStatus: "ACCEPTED" } }).then(() => "updated", (e: any) => String(e?.message ?? e));
  assert(dbGuard !== "updated" && /cannot be changed/.test(dbGuard), `database refuses to change an answered offer (got ${dbGuard.slice(0, 80)})`);

  logStep("Offers: the admin records the outcome (never the answer)");
  const noNote = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/close-without-hire`, {});
  assert(noNote.status === 400 && noNote.json?.code === "NOTE_REQUIRED", `close without a note -> 400 (got ${noNote.status})`);
  const closed = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/close-without-hire`, { note: "ZZ P9 candidate declined" });
  assert(closed.status === 200, `close-without-hire 200 (got ${closed.status} ${JSON.stringify(closed.json)})`);
  const itemClosed = await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id }, include: { identityRelease: true } });
  assert(itemClosed.status === "REJECTED" && Boolean(itemClosed.closedAt) && itemClosed.offerStatus === "DECLINED", "item closed, the candidate's answer kept as given");
  assert(itemClosed.identityRelease?.status === "REVOKED", "hospital access ends when the item closes");
  const after = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candidate.id } });
  assert(after.status === "NOT_SELECTED" && after.decisionNote === "ZZ P9 candidate declined", `candidate NOT_SELECTED with the note (got ${after.status})`);

  const dashAfter = await api(ctx.doctorB.token, "GET", "/doctor/dashboard");
  const entryAfter = (dashAfter.json.applications || []).find((a: any) => a.jobId === ctx.job.id);
  assert(entryAfter?.displayStatus === "NOT_SELECTED", `dashboard shows NOT_SELECTED after the outcome (got ${entryAfter?.displayStatus})`);
  const formAfter = await api(ctx.doctorB.token, "GET", `/doctor/jobs/${ctx.job.id}/application-form`);
  assert(formAfter.json.existingApplication?.status === "NOT_SELECTED", `job detail shows NOT_SELECTED (got ${formAfter.json.existingApplication?.status})`);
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
  const doctorNotesBefore = await prisma.notification.count({ where: { userId: ctx.doctorA.user.id } });
  const ok = await hosp("hire ok", "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: [candA.id, candD.id], note: "ZZ P9 note" });
  assert(ok.status === 201 && ok.json?.itemsCount === 2, `valid hire request -> 201, 2 items (got ${ok.status} ${JSON.stringify(ok.json)})`);
  const [aAfter, dAfter] = await Promise.all([candA.id, candD.id].map((id) => prisma.jobCandidate.findUniqueOrThrow({ where: { id } })));
  assert(aAfter.status === "SELECTED" && dAfter.status === "SELECTED", `both candidates SELECTED (got ${aAfter.status}/${dAfter.status})`);
  const hr = await prisma.hireRequest.findUniqueOrThrow({ where: { id: ok.json.hireRequestId }, include: { items: { include: { identityRelease: true } } } });
  assert(hr.facilityNote === "ZZ P9 note", "note stored as facilityNote");
  assert(hr.items.length === 2 && hr.items.every((i) => [candA.id, candD.id].includes(i.jobCandidateId) && i.identityRelease), "items link candidates and have identity releases");
  assert((await prisma.notification.count({ where: { userId: ctx.admin.id, type: "HIRE_REQUEST_UPDATE" } })) > adminHrBefore, "platform admin notified HIRE_REQUEST_UPDATE");
  assert((await prisma.notification.count({ where: { userId: ctx.doctorA.user.id } })) === doctorNotesBefore, "doctor A is NOT asked for consent (no notification on a hire request)");
  assert(hr.items.every((i) => i.identityRelease!.status === "PENDING" && i.offerStatus === null), "new items wait for the admin's disclosure decision, with no offer");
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
  assert((more2.status === 429 && more2.json?.code === "MORE_CANDIDATES_COOLDOWN") || (more2.status === 409 && more2.json?.code === "REQUEST_OUTSTANDING"), `second request-more blocked: 409 REQUEST_OUTSTANDING (V2) or 429 cooldown (got ${more2.status} ${more2.json?.code})`);
  if (more2.status === 429) {
    const retryAt = Date.parse(more2.json?.retryAt);
    assert(Math.abs(retryAt - (jobAfter.moreCandidatesRequestedAt!.getTime() + 24 * 3600 * 1000)) < 1000, `retryAt is requestedAt + 24h (got ${more2.json?.retryAt})`);
  }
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

  // The admin discloses candidate A through the real endpoint, with no consent from the doctor.
  const itemA = hr.items.find((i) => i.jobCandidateId === candA.id)!;
  const disclose = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${itemA.identityRelease!.id}/approve`, { decisionNote: "ZZ P9 disclose" });
  assert(disclose.status === 200 && disclose.json?.permissions?.doctorIdentityVisible === true && !disclose.json?.conversationId, `legacy approve -> doctor identity only, no chat (got ${disclose.status} ${JSON.stringify(disclose.json)})`);
  const relA = await prisma.identityRelease.findUniqueOrThrow({ where: { id: itemA.identityRelease!.id } });
  assert(relA.status === "APPROVED" && relA.doctorConsentStatus === "PENDING", "release APPROVED; consent never asked");
  const revealed = await api(ctx.facilityToken, "GET", `/facility/candidates/${candA.id}/revealed-profile`);
  assert(revealed.status === 200, `revealed profile 200 after admin disclosure (got ${revealed.status} ${JSON.stringify(revealed.json)})`);
  assert(Array.isArray(revealed.json?.revealedProfile?.supportingDocuments) && revealed.json?.revealedProfile?.documentsShared === true, "revealed profile lists profile documents (same shape for both sources)");
  assert(revealed.json?.revealedProfile?.email === null && revealed.json?.revealedProfile?.phone === null, "profile API never adds email/phone");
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

  // Recruitment V2: revoking privacy never closes the case; the admin closes it explicitly with a reason.
  const revoke = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${release.id}/revoke`, { reasonNote: "ZZ P9" });
  assert(revoke.status === 200, `release revoke returns 200 (got ${revoke.status} ${JSON.stringify(revoke.json)})`);
  assert((await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id } })).closedAt === null, "revoke keeps the case open");
  const closeIt = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/close-without-hire`, { note: "ZZ P9 job closed" });
  assert(closeIt.status === 200, `explicit close 200 (got ${closeIt.status})`);
  assert((await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id } })).status === "REJECTED", "item closed without hire");
  assert((await st(cS.id)) === "NOT_SELECTED", "closed case on a closed job -> candidate NOT_SELECTED");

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

export async function sectionPlacementAndOffers(ctx: Ctx) {
  logStep("Full flow: database-sourced candidate -> disclosure (admin) -> offer (hospital) -> accept (candidate) -> hired");
  const doc = await makeTestDoctor(ctx, "RP", 42);
  assert((await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [doc.profile.id] })).status === 200, "recommend 200");
  const cand = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: doc.profile.id } } });
  assert(cand.source === "RECOMMENDED", "database-sourced candidate recorded as RECOMMENDED (admin only)");
  const { item, releaseId } = await hireFlow(ctx, cand.id);
  assert((await prisma.jobCandidate.findUniqueOrThrow({ where: { id: cand.id } })).status === "SELECTED", "candidate SELECTED");

  const earlyOffer = await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${item.id}/offer`, { note: "ZZ" });
  assert(earlyOffer.status === 409 && earlyOffer.json?.code === "OFFER_NOT_ALLOWED", `offer before disclosure -> 409 OFFER_NOT_ALLOWED (got ${earlyOffer.status} ${earlyOffer.json?.code})`);
  const notReady = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, {});
  assert(notReady.status === 409 && notReady.json?.code === "PLACEMENT_NOT_READY", `complete before disclosure -> 409 PLACEMENT_NOT_READY (got ${notReady.status} ${notReady.json?.code})`);
  const hiddenEarly = await api(ctx.facilityToken, "GET", `/facility/candidates/${cand.id}/revealed-profile`);
  assert(hiddenEarly.status === 403, `hospital cannot see the profile before disclosure (got ${hiddenEarly.status})`);

  const notesBefore = await prisma.notification.count({ where: { userId: ctx.facilityUser.id, data: { path: ["hireRequestItemId"], equals: item.id } } });
  const appr = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/approve`, { decisionNote: "ZZ P9 disclose" });
  assert(appr.status === 200, `admin discloses (got ${appr.status} ${JSON.stringify(appr.json)})`);
  assert((await prisma.notification.count({ where: { userId: ctx.facilityUser.id, data: { path: ["hireRequestItemId"], equals: item.id } } })) === notesBefore + 1, "hospital told the profile is available");
  const onlyDoctor = await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${item.id}/offer`, {});
  assert(onlyDoctor.status === 409 && onlyDoctor.json?.code === "OFFER_NOT_ALLOWED", "no offer until the hospital identity is shared too");
  assert((await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/permissions`, { hospitalIdentity: true })).status === 200, "hospital identity shared");
  const apprAgain = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/approve`, {});
  assert(apprAgain.status === 400, `disclose twice -> 400 (got ${apprAgain.status})`);

  const noOffer = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, {});
  assert(noOffer.status === 409 && noOffer.json?.code === "OFFER_NOT_ACCEPTED", `complete before any offer -> 409 OFFER_NOT_ACCEPTED (got ${noOffer.status} ${noOffer.json?.code})`);

  const offer = await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${item.id}/offer`, { note: "ZZ P9 offer: start 1 Jan" });
  assert(offer.status === 201 && offer.json?.offerStatus === "PENDING", `hospital makes an offer -> 201 (got ${offer.status} ${JSON.stringify(offer.json)})`);
  const offerTwice = await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${item.id}/offer`, {});
  assert(offerTwice.status === 409 && offerTwice.json?.code === "OFFER_EXISTS", `second offer -> 409 OFFER_EXISTS (got ${offerTwice.status})`);
  assert((await prisma.notification.count({ where: { userId: doc.user.id, type: "EMPLOYMENT_OFFER" } })) === 1, "professional notified of the offer");
  const dashOffer = await api(ctx.facilityToken, "GET", "/facility/dashboard");
  const rowOffer = (dashOffer.json.jobsWithApplicants || []).flatMap((j: any) => j.applicants).find((a: any) => a.candidateId === cand.id);
  assert(rowOffer?.offerStatus === "PENDING" && rowOffer?.isIdentityReleased === true, `hospital dashboard shows the offer waiting (got ${rowOffer?.offerStatus})`);
  const dashHits = findForbiddenKeys(dashOffer.json);
  assert(dashHits.length === 0, `hospital dashboard still hides source/applicationId (found ${dashHits.join(", ") || "none"})`);

  const pendingComplete = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, {});
  assert(pendingComplete.status === 409 && pendingComplete.json?.code === "OFFER_NOT_ACCEPTED", `complete while the offer waits -> 409 (got ${pendingComplete.status})`);
  const noAdminAccept = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/accept-offer`, {});
  assert(noAdminAccept.status === 404, `no admin route answers an offer (got ${noAdminAccept.status})`);
  const closeAccepted = await api(ctx.adminToken, "GET", `/admin/hire-requests/${item.hireRequestId}`);
  const adminItem = (closeAccepted.json?.hireRequest?.items || []).find((i: any) => i.id === item.id);
  assert(adminItem?.stage === "OFFER_PENDING" && adminItem?.offer?.status === "PENDING", `admin sees the offer stage separately (got ${adminItem?.stage})`);
  assert(adminItem?.application?.source === "RECOMMENDED", "admin sees the candidate source");

  const [a1, a2] = await Promise.all([
    api(doc.token, "POST", `/doctor/offers/${item.id}/accept`, { note: "ZZ happy" }),
    api(doc.token, "POST", `/doctor/offers/${item.id}/accept`),
  ]);
  const as = [a1.status, a2.status].sort();
  assert(as[0] === 200 && as[1] === 409, `double accept: one 200, one 409 (got ${a1.status} / ${a2.status})`);
  // V2: admin close-without-hire is allowed after an accepted offer (the answer is kept); covered by test-recruitment-v2. Placement follows below.

  const bad = await api(ctx.adminToken, "POST", "/admin/hire-requests/items/not-a-uuid/complete-placement", {});
  assert(bad.status === 404, `complete-placement non-UUID item -> 404 (got ${bad.status})`);
  const done = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, { note: "ZZ P9 placement" });
  assert(done.status === 200 && done.json?.status === "success", `complete-placement after the candidate accepted -> 200 (got ${done.status} ${JSON.stringify(done.json)})`);
  const candAfter = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: cand.id } });
  assert(candAfter.status === "HIRED" && Boolean(candAfter.closedAt), `candidate HIRED (got ${candAfter.status})`);
  const itemAfter = await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id } });
  assert(itemAfter.status === "HIRED" && itemAfter.offerStatus === "ACCEPTED", "item HIRED with the candidate's acceptance kept");
  const twice = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${item.id}/complete-placement`, {});
  assert(twice.status === 409, `complete twice -> 409 (got ${twice.status})`);
  const docDash = await api(doc.token, "GET", "/doctor/dashboard");
  assert((docDash.json.applications || []).find((a: any) => a.jobId === ctx.job.id)?.displayStatus === "HIRED", "professional sees HIRED");

  logStep("Full flow: applicant -> forward -> disclose -> offer -> accept -> old application route records the hire");
  const docQ = await makeTestDoctor(ctx, "RQ", 43);
  const applyQ = await api(docQ.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ P9 Consultant", yearsOfExperience: 7 });
  assert(applyQ.status === 201, "doctor Q applies");
  const candQ = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId: applyQ.json.applicationId } });
  assert(candQ.source === "APPLIED" && candQ.status === "PLATFORM_REVIEW", "applicant waits for the admin first");
  assert((await facilityCanSee(ctx, candQ.id)) === 0, "hospital cannot see the applicant before the admin sends it");
  assert((await api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [candQ.id] })).status === 200, "forward Q");
  assert((await facilityCanSee(ctx, candQ.id)) === 1, "hospital sees Q after the admin sends it");
  const q = await hireFlow(ctx, candQ.id);
  assert((await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${q.releaseId}/permissions`, { doctorIdentity: true, hospitalIdentity: true })).status === 200, "Q: both identities shared by the admin");
  assert((await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${q.item.id}/offer`, {})).status === 201, "offer to Q");
  assert((await api(docQ.token, "POST", `/doctor/offers/${q.item.id}/accept`)).status === 200, "Q accepts");
  const oldRoute = await api(ctx.adminToken, "POST", `/admin/applications/${applyQ.json.applicationId}/complete-placement`, {});
  assert(oldRoute.status === 200, `old route complete-placement 200 (got ${oldRoute.status} ${JSON.stringify(oldRoute.json)})`);
  assert((await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candQ.id } })).status === "HIRED", "applied candidate HIRED via old route");
  const facNotif = await prisma.notification.findFirst({ where: { userId: ctx.facilityUser.id, type: "HIRE_REQUEST_UPDATE" }, orderBy: { createdAt: "desc" } });
  assert(!JSON.stringify(facNotif?.data).includes("applicationId"), "hospital placement notification carries no applicationId");

  logStep("Admin declines to disclose: no offer, no answer possible");
  const docS = await makeTestDoctor(ctx, "RS", 44);
  assert((await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [docS.profile.id] })).status === 200, "recommend S");
  const candS = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: docS.profile.id } } });
  const sFlow = await hireFlow(ctx, candS.id);
  const rej = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${sFlow.releaseId}/reject`, { decisionNote: "ZZ P9 reject" });
  assert(rej.status === 200, `admin declines disclosure (got ${rej.status})`);
  assert((await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: sFlow.item.id } })).closedAt === null, "declining disclosure keeps the case open");
  assert((await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${sFlow.item.id}/close-without-hire`, { note: "ZZ P9 not a fit" })).status === 200, "admin closes the case explicitly");
  const offerS = await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${sFlow.item.id}/offer`, {});
  assert(offerS.status === 409, `no offer after the admin declined disclosure (got ${offerS.status})`);
  const answerS = await api(docS.token, "POST", `/doctor/offers/${sFlow.item.id}/accept`);
  assert(answerS.status === 409, `nothing to accept (got ${answerS.status})`);
  const discloseLate = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${sFlow.releaseId}/approve`, {});
  assert(discloseLate.status === 409, `cannot disclose after closing (got ${discloseLate.status})`);

  logStep("Admin closes a case AFTER the candidate accepted: reason mandatory, acceptance preserved");
  const docT = await makeTestDoctor(ctx, "RT", 45);
  assert((await api(ctx.adminToken, "POST", `/admin/jobs/${ctx.job.id}/candidates/recommend`, { doctorIds: [docT.profile.id] })).status === 200, "recommend T");
  const candT = await prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: ctx.job.id, doctorId: docT.profile.id } } });
  const t = await hireFlow(ctx, candT.id);
  assert((await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${t.releaseId}/permissions`, { doctorIdentity: true, hospitalIdentity: true })).status === 200, "T: both identities shared");
  assert((await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${t.item.id}/offer`, {})).status === 201, "offer to T");
  assert((await api(docT.token, "POST", `/doctor/offers/${t.item.id}/accept`, { note: "ZZ T happy" })).status === 200, "T accepts");
  const closeUrl = `/admin/hire-requests/items/${t.item.id}/close-without-hire`;
  const noReason = await api(ctx.adminToken, "POST", closeUrl, {});
  assert(noReason.status === 400 && noReason.json?.code === "NOTE_REQUIRED", `close without a reason -> 400 NOTE_REQUIRED (got ${noReason.status} ${noReason.json?.code})`);
  assert((await api(ctx.adminToken, "POST", closeUrl, { note: "   " })).status === 400, "blank reason -> 400");
  assert([401, 403].includes((await api(ctx.facilityToken, "POST", closeUrl, { note: "ZZ" })).status), "hospital cannot close a case");
  assert([401, 403].includes((await api(docT.token, "POST", closeUrl, { note: "ZZ" })).status), "doctor cannot close a case");
  assert((await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: t.item.id } })).closedAt === null, "still open after the refused attempts");
  const closeT = await api(ctx.adminToken, "POST", closeUrl, { note: "ZZ internal: hospital withdrew the position" });
  assert(closeT.status === 200, `admin closes an accepted offer without hire (got ${closeT.status} ${JSON.stringify(closeT.json)})`);
  const itemT = await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: t.item.id }, include: { identityRelease: true } });
  assert(itemT.offerStatus === "ACCEPTED" && itemT.offerResponseNote === "ZZ T happy", `the doctor acceptance and note are preserved (got ${itemT.offerStatus})`);
  assert(itemT.status === "REJECTED" && Boolean(itemT.closedAt), "case closed, not hired");
  assert(itemT.identityRelease?.status === "REVOKED" && itemT.identityRelease.communicationEnabled === false, "access revoked, chat closed");
  assert((await prisma.jobCandidate.findUniqueOrThrow({ where: { id: candT.id } })).status !== "HIRED", "candidate is not HIRED");
  const closeAgain = await api(ctx.adminToken, "POST", closeUrl, { note: "ZZ again" });
  assert(closeAgain.status === 409 && closeAgain.json?.code === "CASE_ALREADY_CLOSED", `second close -> 409 (got ${closeAgain.status})`);
  const hireAfter = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${t.item.id}/complete-placement`, {});
  assert(hireAfter.status === 409, `no hire after the case was closed (got ${hireAfter.status})`);
  const notesT = await prisma.notification.findMany({ where: { userId: { in: [docT.user.id, ctx.facilityUser.id] }, data: { path: ["hireRequestItemId"], equals: t.item.id } } });
  assert(notesT.length >= 2 && !JSON.stringify(notesT.map((n) => n.data)).includes("withdrew the position"), "closing notifications never carry the internal reason");
  const oppT = await api(docT.token, "GET", "/doctor/opportunities");
  const rowT = JSON.stringify(oppT.json);
  assert(oppT.status === 200 && !rowT.includes("withdrew the position"), "the doctor never sees the internal reason");
  const auditT = await prisma.auditLog.findFirst({ where: { entityId: t.item.id, action: "HIRE_ITEM_CLOSED_WITHOUT_HIRE" } });
  assert((auditT?.metadata as any)?.offerStatus === "ACCEPTED", "audit records that the offer was accepted when closed");
}

async function main() {
  console.log("Candidate pipeline (P9) verification\n");
  const ctx = await setup();
  await sectionProfessionalApply(ctx);
  await sectionProfessionalOffer(ctx);
  await sectionAdminScreening(ctx);
  await sectionAdminRecommend(ctx);
  await sectionAdminSuggestions(ctx);
  await sectionHospital(ctx);
  await sectionFixApplyAfterRecommend(ctx);
  await sectionRejectedRecommendationThenApply(ctx);
  await sectionPlacementAndOffers(ctx);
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
