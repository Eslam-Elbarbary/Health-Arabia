// Fixtures for scripts/e2e/classification-gaps.cjs on an ISOLATED copy DB (never main).
//   cd apps/api && DATABASE_URL=<copy db> API_BASE=http://localhost:4100/api npx tsx ../../scripts/e2e/classification-gaps-seed.ts > gaps.json
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";
const API = process.env.API_BASE || "http://localhost:4100/api";
if (/:4000/.test(API)) throw new Error("refusing the main API");
async function main() {
  const fac = await prisma.facility.findFirstOrThrow({ where: { user: { status: "APPROVED", email: { not: { contains: "zz" } } } }, include: { user: true } });
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const ft = await createTestSession(fac.userId);
  const at = await createTestSession(admin.id);
  const meta = await (await fetch(API + "/facility/jobs/meta", { headers: { Authorization: `Bearer ${ft}` } })).json();
  const doctors = meta.categories.find((c: any) => c.slug === "doctors");
  const nurses = meta.categories.find((c: any) => c.slug === "nurses");
  const spec = meta.specialties.find((s: any) => doctors.specialtyIds.includes(s.id));
  const nurseSpec = meta.specialties.find((s: any) => nurses.specialtyIds.includes(s.id));
  const tag = String(Date.now()).slice(-6);
  const mk = async (label: string, typeId: string, rankId: string | null, specialtyId: string) => {
    const user = await prisma.user.create({ data: { email: `zz_gap_${label}_${tag}@example.invalid`, passwordHash: "x", displayName: `ZZ GAP ${label} TEST`, role: "DOCTOR", status: "APPROVED", mobileE164: `+9665${tag}${label.length}${label.charCodeAt(0) % 10}` } });
    const prof = await prisma.doctorProfile.create({ data: { userId: user.id, fullName: `ZZ GAP ${label} TEST`, healthcareTypeId: typeId, rankId, primarySpecialtyId: specialtyId, yearsOfExperience: 9, isAvailable: true } });
    return { userId: user.id, doctorId: prof.id, token: await createTestSession(user.id) };
  };
  const consultant = doctors.ranks.find((r: any) => r.slug === "consultant").id;
  const fellow = doctors.ranks.find((r: any) => r.slug === "fellow").id;
  const out = {
    facToken: ft, adminToken: at, facName: fac.name,
    legacy: await mk("legacy", doctors.id, null, spec.id),
    match: await mk("match", doctors.id, consultant, spec.id),
    diff: await mk("diff", doctors.id, fellow, spec.id),
    nurse: await mk("nurse", nurses.id, nurses.ranks[0].id, nurseSpec.id),
    tag,
  };
  console.log(JSON.stringify(out));
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
