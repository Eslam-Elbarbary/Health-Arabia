/**
 * Creates the synthetic.json that recruitment-workspace.cjs needs. ISOLATED scratch DB only:
 *   cd apps/api && DATABASE_URL=<scratch> API_BASE=http://localhost:4100/api npx tsx ../../scripts/e2e/recruitment-synthetic-seed.ts <out.json>
 * Fixtures: "ZZ P9 ..." hospital A with a published job, hospital B, two approved doctors (A, B).
 */
import fs from "fs";
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession, setup } from "../../apps/api/test-candidate-pipeline";

async function main() {
  const ctx = await setup();
  const userB = await prisma.user.create({ data: { email: `zz_p9_facb_${ctx.ts}@test.com`, passwordHash: "x", displayName: "ZZ P9 Hospital B", role: "FACILITY", status: "APPROVED" } });
  await prisma.facility.create({ data: { userId: userB.id, name: "ZZ P9 Hospital B", cityId: ctx.city.id, countryId: ctx.country.id, officerName: "ZZ P9 Officer B" } });
  // recruitment-workspace.cjs looks the applicants up by these names
  await prisma.doctorProfile.update({ where: { id: ctx.doctorA.profile.id }, data: { fullName: "SYN Doctor A" } });
  await prisma.doctorProfile.update({ where: { id: ctx.doctorB.profile.id }, data: { fullName: "SYN Doctor B" } });
  const out = {
    jobId: ctx.job.id,
    adminToken: ctx.adminToken,
    facA: { token: ctx.facilityToken, name: "ZZ P9 Hospital", email: ctx.facilityUser.email, password: "ZzP9Pass123!" },
    facB: { token: await createTestSession(userB.id) },
    docA: { token: ctx.doctorA.token, email: ctx.doctorA.user.email, password: "ZzP9Pass123!" },
    docB: { token: ctx.doctorB.token },
  };
  fs.writeFileSync(process.argv[2], JSON.stringify(out));
  console.log("synthetic written");
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
