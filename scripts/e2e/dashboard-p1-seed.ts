/**
 * Helper for dashboard-p1.cjs. Run from apps/api so its .env is used:
 *   cd apps/api && npx tsx ../../scripts/e2e/dashboard-p1-seed.ts setup
 *     -> creates "ZZ DP1 ..." fixtures (hospital, published job, two professionals who apply through the API)
 *        and prints DP1SEED {"jobId", "apps": [{applicationId, candidateId, name}], "sessions": [token...]}
 *   cd apps/api && npx tsx ../../scripts/e2e/dashboard-p1-seed.ts cleanup   (env DP1_CLEANUP=<json {jobId, sessions}>)
 *     -> closes the fixture job if still open (no audit row is deleted), deactivates the fixture accounts
 *        and removes the fixture sessions. Rows referenced by audit history are kept.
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

  const facilityUser = await prisma.user.create({
    data: { email: `zz_dp1_fac_${ts}@test.com`, passwordHash: "x", displayName: `ZZ DP1 Hospital ${tag}`, role: "FACILITY", status: "APPROVED" },
  });
  const facility = await prisma.facility.create({
    data: { userId: facilityUser.id, name: `ZZ DP1 Hospital ${tag}`, cityId: city.id, countryId: country.id, officerName: "ZZ DP1 Officer" },
  });
  const job = await prisma.job.create({
    data: {
      facilityId: facility.id,
      title: `ZZ DP1 Job Cardiologist ${tag}`,
      description: "ZZ DP1 test job",
      specialtyId: specialty.id,
      cityId: city.id,
      countryId: country.id,
      employmentTypeId: employmentType.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  const sessions: string[] = [];
  const apps: Array<{ applicationId: string; candidateId: string; name: string }> = [];
  for (const [i, label] of ["Forward", "Reject"].entries()) {
    const name = `ZZ DP1 Doctor ${label} ${tag}`;
    const user = await prisma.user.create({
      data: {
        email: `zz_dp1_doc_${label.toLowerCase()}_${ts}@test.com`,
        passwordHash: "x",
        displayName: name,
        role: "DOCTOR",
        status: "APPROVED",
        mobileE164: `+9665${String(ts + i + 1).slice(-8)}`,
      },
    });
    await prisma.doctorProfile.create({
      data: { userId: user.id, fullName: name, primarySpecialtyId: specialty.id, yearsOfExperience: 8, jobTitle: "ZZ DP1 Consultant" },
    });
    const token = await createTestSession(user.id);
    sessions.push(token);
    const res = await api(token, "POST", `/doctor/jobs/${job.id}/apply`, {
      currentJobTitle: "ZZ DP1 Consultant",
      yearsOfExperience: 8,
      mainQualification: "ZZ DP1 MBBS",
      currentLocation: "ZZ DP1 Riyadh",
      additionalNotes: "ZZ DP1 note from the doctor",
    });
    if (res.status !== 201) throw new Error(`apply failed ${res.status} ${JSON.stringify(res.json)}`);
    const cand = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId: res.json.applicationId } });
    apps.push({ applicationId: res.json.applicationId, candidateId: cand.id, name });
  }
  console.log(`DP1SEED ${JSON.stringify({ jobId: job.id, apps, sessions })}`);
}

async function cleanup(arg: { jobId?: string; sessions?: string[] }) {
  let closed = 0;
  if (arg.jobId) {
    const job = await prisma.job.findUnique({ where: { id: arg.jobId }, select: { status: true } });
    if (job && job.status !== "CLOSED") closed = (await prisma.job.updateMany({ where: { id: arg.jobId }, data: { status: "CLOSED" } })).count;
  }
  const users = await prisma.user.updateMany({
    where: { email: { startsWith: "zz_dp1_" }, status: { not: "DEACTIVATED" } },
    data: { status: "DEACTIVATED", deactivatedAt: new Date() },
  });
  const sessions = arg.sessions?.length
    ? (await prisma.session.deleteMany({ where: { tokenHash: { in: arg.sessions.map(hashSessionToken) } } })).count
    : 0;
  console.log(`DP1CLEAN ${JSON.stringify({ jobClosedHere: closed, accountsDeactivated: users.count, sessionsRemoved: sessions })}`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "setup") await setup();
  else if (cmd === "cleanup") await cleanup(JSON.parse(process.env.DP1_CLEANUP || "{}"));
  else throw new Error("usage: setup | cleanup");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
