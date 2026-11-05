/**
 * Fixtures for p9-web.cjs (web hospital + professional candidate flow). Run from apps/api so its .env is used:
 *   cd apps/api && npx tsx ../../scripts/e2e/p9-web-seed.ts
 * Prints one line: P9WEBSEED {json}
 *
 * One PUBLISHED job with: applicants A and B (forwarded), professional R (recommended, forwarded)
 * and applicant C (still in platform review, so hidden from the hospital).
 */
import { prisma } from "../../apps/api/src/lib/prisma";
import { setup, api, createTestSession } from "../../apps/api/test-candidate-pipeline";

async function main() {
  const ctx = await setup();
  const { ts } = ctx;
  const tag = String(ts).slice(-6);
  const job = await prisma.job.update({ where: { id: ctx.job.id }, data: { title: `ZZ P9 WEB Job ${tag}` } });

  const nameA = `ZZ P9 WEB Applicant A ${tag}`;
  const nameB = `ZZ P9 WEB Applicant B ${tag}`;
  await prisma.doctorProfile.update({ where: { id: ctx.doctorA.profile.id }, data: { fullName: nameA } });
  await prisma.doctorProfile.update({ where: { id: ctx.doctorB.profile.id }, data: { fullName: nameB } });
  await prisma.user.update({ where: { id: ctx.doctorA.user.id }, data: { displayName: nameA } });
  await prisma.user.update({ where: { id: ctx.doctorB.user.id }, data: { displayName: nameB } });

  async function makePro(name: string, n: number) {
    const user = await prisma.user.create({
      data: {
        email: `zz_p9_web_${n}_${ts}@test.com`,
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
      },
    });
    return { user, profile, token: await createTestSession(user.id) };
  }
  const nameR = `ZZ P9 WEB Recommended ${tag}`;
  const nameC = `ZZ P9 WEB Applicant C ${tag}`;
  const proR = await makePro(nameR, 5);
  const proC = await makePro(nameC, 6);

  for (const d of [ctx.doctorA, ctx.doctorB, proC]) {
    const r = await api(d.token, "POST", `/doctor/jobs/${job.id}/apply`, { currentJobTitle: "ZZ P9 Consultant", yearsOfExperience: 7 });
    if (r.status !== 201) throw new Error(`apply failed ${r.status} ${JSON.stringify(r.json)}`);
  }

  const cand = (doctorId: string) =>
    prisma.jobCandidate.findUniqueOrThrow({ where: { jobId_doctorId: { jobId: job.id, doctorId } } });
  const candA = await cand(ctx.doctorA.profile.id);
  const candB = await cand(ctx.doctorB.profile.id);
  const fwd = await api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [candA.id, candB.id] });
  if (fwd.status !== 200) throw new Error(`forward failed ${fwd.status} ${JSON.stringify(fwd.json)}`);
  const rec = await api(ctx.adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend`, { doctorIds: [proR.profile.id] });
  if (rec.status !== 200 && rec.status !== 201) throw new Error(`recommend failed ${rec.status} ${JSON.stringify(rec.json)}`);
  const candR = await cand(proR.profile.id);
  const candC = await cand(proC.profile.id);

  const out = {
    facilityToken: ctx.facilityToken,
    tokenA: ctx.doctorA.token,
    tokenB: ctx.doctorB.token,
    tokenR: proR.token,
    jobId: job.id,
    jobTitle: job.title,
    city: ctx.city.nameEn,
    country: ctx.country.nameEn,
    tag,
    names: [nameA, nameB, nameR, nameC],
    codeA: candA.candidateCode,
    codeB: candB.candidateCode,
    codeR: candR.candidateCode,
    codeC: candC.candidateCode,
  };
  console.log(`P9WEBSEED ${JSON.stringify(out)}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
