// Fixtures for scripts/e2e/classification-ui.cjs on an ISOLATED copy DB (never the main DB).
//   cd apps/api && DATABASE_URL=<copy db> API_BASE=http://localhost:4100/api npx tsx ../../scripts/e2e/classification-ui-seed.ts > ui.json
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";
const API = process.env.API_BASE || "http://localhost:4100/api";
if (/:4000/.test(API)) throw new Error("refusing the main API");
async function call(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
}
async function main() {
  const fac = await prisma.facility.findFirstOrThrow({ where: { user: { status: "APPROVED", email: { not: { contains: "zz" } } } }, include: { user: true } });
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const ft = await createTestSession(fac.userId);
  const at = await createTestSession(admin.id);
  const meta = (await call(ft, "GET", "/facility/jobs/meta")).json;
  const doctors = meta.categories.find((c: any) => c.slug === "doctors");
  const spec = meta.specialties.find((s: any) => doctors.specialtyIds.includes(s.id));
  const country = await prisma.country.findFirstOrThrow({ where: { isActive: true } });
  const city = await prisma.city.findFirstOrThrow({ where: { countryId: country.id } });
  const et = await prisma.employmentTypeOption.findFirstOrThrow();
  const mk = async (title: string, description: string) => {
    const r = await call(ft, "POST", "/facility/jobs", { title, aboutHospital: "A leading healthcare provider", healthcareTypeId: doctors.id, rankId: doctors.ranks[5].id, specialtyId: spec.id, countryId: country.id, cityId: city.id, employmentTypeId: et.id, positions: 1, minYearsExperience: 2, salaryMin: 1000, salaryMax: 2000, salaryCurrencyCode: "SAR", description, responsibilities: ["Care"], requirements: ["Licence"], benefits: ["Insurance"] });
    if (r.status !== 201) throw new Error(JSON.stringify(r.json));
    return r.json.job.id as string;
  };
  const stamp = Date.now() % 10000;
  const editJob = await mk(`ZZ UI Edit TEST ${stamp}`, "Clean text");
  await call(at, "POST", `/admin/jobs/${editJob}/request-changes`, { reason: "Please fix the wording" });
  const hitJob = await mk(`ZZ UI Identity TEST ${stamp}`, `Join ${fac.name} today`);
  const doc = await prisma.doctorProfile.findFirstOrThrow({ where: { fullName: { contains: "ZZ CLS legacy" } }, include: { user: true } });
  // a legacy doctor with no level for the profile modal / wizard checks
  const legacy = await prisma.doctorProfile.findFirstOrThrow({ where: { healthcareType: { slug: "doctors" }, rankId: null, user: { status: "APPROVED" } }, include: { user: true } });
  const dt = await createTestSession(legacy.userId);
  console.log(JSON.stringify({ facToken: ft, adminToken: at, docToken: dt, editJob, hitJob, hitJobTitle: `ZZ UI Identity TEST ${stamp}`, facName: fac.name, legacyName: legacy.fullName, unused: doc.id }));
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
