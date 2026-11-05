/**
 * Fixtures for p9-admin.cjs (dashboard candidate pipeline). Run from apps/api so its .env is used:
 *   cd apps/api && npx tsx ../../scripts/e2e/p9-admin-seed.ts
 * Prints one line: P9SEED {json}
 */
import { prisma } from "../../apps/api/src/lib/prisma";
import { setup, api, createTestSession } from "../../apps/api/test-candidate-pipeline";

async function main() {
  const ctx = await setup();
  const { ts } = ctx;
  const tag = String(ts).slice(-6);
  const job = await prisma.job.update({ where: { id: ctx.job.id }, data: { title: `ZZ P9 UI Job ${tag}` } });

  // Two applicants (unique names so old runs never match)
  const nameA = `ZZ P9 UI Applicant A ${tag}`;
  const nameB = `ZZ P9 UI Applicant B ${tag}`;
  await prisma.doctorProfile.update({ where: { id: ctx.doctorA.profile.id }, data: { fullName: nameA } });
  await prisma.doctorProfile.update({ where: { id: ctx.doctorB.profile.id }, data: { fullName: nameB } });
  for (const d of [ctx.doctorA, ctx.doctorB]) {
    const r = await api(d.token, "POST", `/doctor/jobs/${job.id}/apply`, { currentJobTitle: "ZZ P9 Consultant", yearsOfExperience: 7 });
    if (r.status !== 201) throw new Error(`apply failed ${r.status} ${JSON.stringify(r.json)}`);
  }

  // A suggestion (prefers the job's country so it ranks on page 1) and a profile-page professional
  async function makePro(name: string, n: number) {
    const user = await prisma.user.create({
      data: {
        email: `zz_p9_ui_${n}_${ts}@test.com`,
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
        primarySpecialtyId: ctx.specialty.id,
        yearsOfExperience: 9,
        jobTitle: "ZZ P9 Consultant",
        isAvailable: true,
        preferredCountries: { connect: [{ id: ctx.country.id }] },
      },
    });
    await createTestSession(user.id);
    return profile;
  }
  const nameS = `ZZ P9 UI Suggested ${tag}`;
  const nameP = `ZZ P9 UI Profile ${tag}`;
  const suggested = await makePro(nameS, 3);
  const profilePro = await makePro(nameP, 4);

  const out = {
    adminToken: ctx.adminToken,
    facilityToken: ctx.facilityToken,
    jobId: job.id,
    jobTitle: job.title,
    tag,
    nameA,
    nameB,
    nameS,
    nameP,
    suggestedId: suggested.id,
    profileId: profilePro.id,
  };
  console.log(`P9SEED ${JSON.stringify(out)}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
