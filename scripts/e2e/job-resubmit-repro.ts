// Reproduces job Request Changes -> correct -> resubmit -> approve on an ISOLATED API (API_BASE env, e.g. http://localhost:4100/api).
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";
const API = process.env.API_BASE || "http://localhost:4100/api";
if (/:4000/.test(API)) throw new Error("refusing main API");
async function call(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
}
async function main() {
  const fac = await prisma.facility.findFirstOrThrow({ where: { user: { status: "APPROVED", email: { not: { contains: "zz" } } } }, include: { user: true } });
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const [ft, at] = [await createTestSession(fac.userId), await createTestSession(admin.id)];
  const spec = await prisma.specialty.findFirstOrThrow({ where: { isActive: true } });
  const country = await prisma.country.findFirstOrThrow({ include: { cities: true } as any });
  const city = (country as any).cities[0];
  const et = await prisma.employmentTypeOption.findFirstOrThrow();
  const base = { title: "ZZ Resubmit TEST", aboutHospital: "A hospital", specialtyId: spec.id, countryId: country.id, cityId: city.id, employmentTypeId: et.id, positions: 1, minYearsExperience: 2, salaryMin: 1000, salaryMax: 2000, salaryCurrencyCode: "SAR", responsibilities: ["Care"], requirements: ["Licence"], benefits: ["Insurance"] };
  const log = (l: string, r: any) => console.log(l.padEnd(46), r.status, r.json?.code ?? r.json?.message?.slice(0, 70) ?? "");
  const bad = `${base.aboutHospital} ${fac.name} — call 0501234567`;
  const c = await call(ft, "POST", "/facility/jobs", { ...base, description: bad });
  log("create (identifying text)", c);
  const id = c.json.job.id;
  for (let round = 1; round <= 2; round++) {
    log(`R${round} approve w/ identifying text`, await call(at, "POST", `/admin/jobs/${id}/approve`, {}));
    log(`R${round} request changes`, await call(at, "POST", `/admin/jobs/${id}/request-changes`, { reason: "Remove hospital name and phone" }));
    log(`R${round} resubmit (still identifying)`, await call(ft, "PATCH", `/facility/jobs/${id}`, { description: `Round ${round} ${fac.name}` }));
    log(`R${round} approve (hits remain)`, await call(at, "POST", `/admin/jobs/${id}/approve`, {}));
    if (round === 1) {
      log("R1 request changes again", await call(at, "POST", `/admin/jobs/${id}/request-changes`, { reason: "Still identifying" }));
      log("R1 resubmit corrected", await call(ft, "PATCH", `/facility/jobs/${id}`, { description: `Corrected clean text round ${round}` }));
      log("R1 approve corrected", await call(at, "POST", `/admin/jobs/${id}/approve`, {}));
      const j = await prisma.job.findUniqueOrThrow({ where: { id } });
      console.log("state", j.status, "identityReviewedAt", j.identityReviewedAt, "reviewNote", j.reviewNote);
      await prisma.job.update({ where: { id }, data: { status: "PENDING_REVIEW", publishedAt: null } });
    }
  }
  await prisma.session.deleteMany({ where: { userId: { in: [fac.userId, admin.id] } } });
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
