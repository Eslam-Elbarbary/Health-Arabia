// Resubmits with the SAME payload shape the hospital edit page sends (isolated API only).
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";
const API = process.env.API_BASE || "http://localhost:4100/api";
if (/:4000/.test(API)) throw new Error("refusing main API");
async function call(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
}
async function main() {
  const job = await prisma.job.findFirstOrThrow({ where: { title: "ZZ Resubmit TEST" }, include: { facility: true } });
  const ft = await createTestSession(job.facility.userId);
  const at = await createTestSession((await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } })).id);
  await prisma.job.update({ where: { id: job.id }, data: { status: "PENDING_REVIEW", publishedAt: null } });
  console.log("request changes", (await call(at, "POST", `/admin/jobs/${job.id}/request-changes`, { reason: "Fix wording" })).status);
  const g = await call(ft, "GET", `/facility/jobs/${job.id}`);
  const j = g.json.job; console.log("GET job", g.status, Object.keys(j).join(","));
  const lines = (v: any) => (Array.isArray(v) ? v.join("\n") : String(v ?? ""));
  const form = { title: j.title, aboutHospital: j.aboutHospital ?? "", specialtyId: j.specialtyId, positions: String(j.positions), minYearsExperience: j.minYearsExperience === null ? "" : String(j.minYearsExperience), employmentTypeId: j.employmentTypeId, countryId: j.countryId, cityId: j.cityId, salaryMin: j.salaryMin ?? "", salaryMax: j.salaryMax ?? "", salaryCurrencyCode: j.salaryCurrencyCode ?? "", salaryPeriodId: j.salaryPeriodId ?? "", description: "Edited clean description", responsibilities: lines(j.responsibilities), requirements: lines(j.requirements), benefits: lines(j.benefits), isUrgent: j.isUrgent };
  const body = { ...form, positions: Number(form.positions) || 1, minYearsExperience: form.minYearsExperience === "" ? null : Number(form.minYearsExperience), salaryMin: form.salaryMin === "" ? null : Number(form.salaryMin), salaryMax: form.salaryMax === "" ? null : Number(form.salaryMax), salaryCurrencyCode: form.salaryCurrencyCode || null, salaryPeriodId: form.salaryPeriodId || null };
  const p = await call(ft, "PATCH", `/facility/jobs/${job.id}`, body);
  console.log("PATCH", p.status, JSON.stringify(p.json).slice(0, 200));
  const a = await call(at, "POST", `/admin/jobs/${job.id}/approve`, {});
  console.log("approve", a.status, JSON.stringify(a.json).slice(0, 200));
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
