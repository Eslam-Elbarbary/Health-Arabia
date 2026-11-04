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

async function main() {
  console.log("Candidate pipeline (P9) verification\n");
  const ctx = await setup();
  await sectionProfessionalApply(ctx);
  await sectionProfessionalConsent(ctx);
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
