/**
 * Helper for dashboard-p2.cjs. Run from apps/api so its .env is used:
 *   cd apps/api && npx tsx ../../scripts/e2e/dashboard-p2-seed.ts setup
 *     -> creates "ZZ DP2 ..." fixtures: a hospital, a job waiting for approval, a live job (hospital asked for
 *        more), one applicant (applies through the API), one top suggestion, and a Healthcare list with one
 *        eligible and one unavailable member. Prints DP2SEED {json}.
 *   cd apps/api && npx tsx ../../scripts/e2e/dashboard-p2-seed.ts cleanup   (env DP2_CLEANUP=<json {jobIds, listId, sessions}>)
 *     -> closes the fixture jobs if still open, deactivates the fixture accounts, deletes the test list and
 *        removes the fixture sessions. Audit rows are never deleted.
 */
import { prisma } from "../../apps/api/src/lib/prisma";
import { hashSessionToken } from "../../apps/api/src/lib/security";
import { api, createTestSession } from "../../apps/api/test-candidate-pipeline";

async function setup() {
  const ts = Date.now();
  const tag = String(ts).slice(-6);
  const specialty = await prisma.specialty.findFirstOrThrow({ where: { isActive: true } });
  const country = await prisma.country.findFirstOrThrow();
  const city = await prisma.city.findFirstOrThrow({ where: { countryId: country.id } });
  const employmentType = await prisma.employmentTypeOption.findFirstOrThrow();
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED", NOT: { email: { contains: "zz_" } } }, orderBy: { createdAt: "asc" } });

  const hospitalName = `ZZ DP2 Hospital ${tag}`;
  const facilityUser = await prisma.user.create({
    data: { email: `zz_dp2_fac_${ts}@test.com`, passwordHash: "x", displayName: hospitalName, role: "FACILITY", status: "APPROVED" },
  });
  const facility = await prisma.facility.create({
    data: { userId: facilityUser.id, name: hospitalName, cityId: city.id, countryId: country.id, officerName: "ZZ DP2 Officer" },
  });
  const base = {
    facilityId: facility.id,
    specialtyId: specialty.id,
    cityId: city.id,
    countryId: country.id,
    employmentTypeId: employmentType.id,
    minYearsExperience: 3,
    salaryMin: 20000,
    salaryMax: 30000,
    salaryCurrencyCode: "SAR",
    requirements: ["ZZ DP2 Board certification", "ZZ DP2 Three years in a hospital"],
    responsibilities: ["ZZ DP2 Run the outpatient clinic"],
    benefits: ["ZZ DP2 Housing allowance"],
  };
  const pendingJob = await prisma.job.create({
    data: { ...base, title: `ZZ DP2 Job Pending ${tag}`, description: "ZZ DP2 job waiting for approval", status: "PENDING_REVIEW", submittedAt: new Date() },
  });
  const liveJob = await prisma.job.create({
    data: {
      ...base,
      title: `ZZ DP2 Job Live ${tag}`,
      description: "ZZ DP2 live job",
      status: "PUBLISHED",
      submittedAt: new Date(Date.now() - 86400000),
      publishedAt: new Date(),
      moreCandidatesRequestedAt: new Date(),
    },
  });

  const sessions: string[] = [];
  async function doctor(label: string, n: number, opts: { available?: boolean; preferCountry?: boolean } = {}) {
    const name = `ZZ DP2 Doctor ${label} ${tag}`;
    const user = await prisma.user.create({
      data: {
        email: `zz_dp2_doc_${label.toLowerCase()}_${ts}@test.com`,
        passwordHash: "x",
        displayName: name,
        role: "DOCTOR",
        status: "APPROVED",
        mobileE164: `+9665${String(ts + n).slice(-8)}`,
      },
    });
    const profile = await prisma.doctorProfile.create({
      data: {
        userId: user.id,
        fullName: name,
        primarySpecialtyId: specialty.id,
        yearsOfExperience: 9,
        jobTitle: "ZZ DP2 Consultant",
        isAvailable: opts.available ?? true,
        ...(opts.preferCountry ? { preferredCountries: { connect: { id: country.id } } } : {}),
      },
    });
    return { user, profile, name };
  }

  const applicant = await doctor("Applicant", 1);
  const listOk = await doctor("ListOk", 3);
  const listAway = await doctor("ListAway", 4, { available: false });
  const suggest = await doctor("Suggest", 2, { preferCountry: true }); // newest + country match -> top suggestion

  const token = await createTestSession(applicant.user.id);
  sessions.push(token);
  const res = await api(token, "POST", `/doctor/jobs/${liveJob.id}/apply`, { currentJobTitle: "ZZ DP2 Consultant", yearsOfExperience: 9 });
  if (res.status !== 201) throw new Error(`apply failed ${res.status} ${JSON.stringify(res.json)}`);
  const cand = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId: res.json.applicationId } });

  const list = await prisma.healthcareList.create({ data: { name: `ZZ DP2 List ${tag}`, createdById: admin.id } });
  await prisma.healthcareListMember.createMany({
    data: [listOk, listAway].map((d) => ({ listId: list.id, doctorId: d.profile.id, addedById: admin.id })),
  });

  console.log(`DP2SEED ${JSON.stringify({
    tag,
    hospitalName,
    pendingJobId: pendingJob.id,
    liveJobId: liveJob.id,
    applicant: { name: applicant.name, candidateId: cand.id, applicationId: res.json.applicationId },
    suggest: { name: suggest.name, doctorId: suggest.profile.id },
    listOk: { name: listOk.name, doctorId: listOk.profile.id },
    listAway: { name: listAway.name, doctorId: listAway.profile.id },
    listId: list.id,
    listName: list.name,
    sessions,
  })}`);
}

async function cleanup(arg: { jobIds?: string[]; listId?: string; sessions?: string[] }) {
  const closed = arg.jobIds?.length
    ? (await prisma.job.updateMany({ where: { id: { in: arg.jobIds }, status: { not: "CLOSED" } }, data: { status: "CLOSED", closedAt: new Date() } })).count
    : 0;
  const list = arg.listId ? (await prisma.healthcareList.deleteMany({ where: { id: arg.listId } })).count : 0;
  const users = await prisma.user.updateMany({
    where: { email: { startsWith: "zz_dp2_" }, status: { not: "DEACTIVATED" } },
    data: { status: "DEACTIVATED", deactivatedAt: new Date() },
  });
  const sessions = arg.sessions?.length
    ? (await prisma.session.deleteMany({ where: { tokenHash: { in: arg.sessions.map(hashSessionToken) } } })).count
    : 0;
  console.log(`DP2CLEAN ${JSON.stringify({ jobsClosedHere: closed, listsDeleted: list, accountsDeactivated: users.count, sessionsRemoved: sessions })}`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "setup") await setup();
  else if (cmd === "cleanup") await cleanup(JSON.parse(process.env.DP2_CLEANUP || "{}"));
  else throw new Error("usage: setup | cleanup");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
