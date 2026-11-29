/**
 * QA admin CRUD -> public site: FAQ and specialty changes made by an admin must show on the public API (no hardcoded content).
 * ISOLATED API + scratch DB only:  DATABASE_URL=<scratch> API_BASE=http://localhost:4300/api npx tsx test-qa-admin-content.ts
 * Test records are named "ZZ QA TEST ..." and are unpublished / deactivated at the end (no delete route exists for them).
 */
import { prisma } from "./src/lib/prisma";
import { generateSessionToken, hashSessionToken } from "./src/lib/security";

const API = process.env.API_BASE ?? "http://localhost:4300/api";
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`); };
async function http(method: string, path: string, body?: unknown, cookie?: string) {
  const res = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function main() {
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const token = generateSessionToken();
  await prisma.session.create({ data: { userId: admin.id, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
  const ac = `ha_admin_session=${token}`;
  const tag = Date.now().toString().slice(-6);

  // ---- FAQ ----
  const q1 = `ZZ QA TEST question ${tag}?`;
  const created = await http("POST", "/admin/content/faqs", { locale: "EN", question: q1, answer: "ZZ QA answer", isPublished: false }, ac);
  const faqId = created.json?.faq?.id ?? created.json?.id;
  check("admin creates an unpublished FAQ", created.status === 201 || created.status === 200, JSON.stringify(created.json)?.slice(0, 200));
  const pubHas = async (text: string) => JSON.stringify((await http("GET", "/public/faqs")).json).includes(text);
  check("unpublished FAQ is not on the public site", !(await pubHas(q1)));
  const pub = await http("PATCH", `/admin/content/faqs/${faqId}`, { isPublished: true }, ac);
  check("admin publishes the FAQ", pub.status === 200, JSON.stringify(pub.json)?.slice(0, 150));
  check("published FAQ appears on the public API", await pubHas(q1));
  const q2 = `ZZ QA TEST edited ${tag}?`;
  check("admin edits the FAQ text", (await http("PATCH", `/admin/content/faqs/${faqId}`, { question: q2 }, ac)).status === 200);
  check("public API shows the edit, not the old text", (await pubHas(q2)) && !(await pubHas(q1)));
  check("admin unpublishes the FAQ", (await http("PATCH", `/admin/content/faqs/${faqId}`, { isPublished: false }, ac)).status === 200);
  check("unpublished FAQ disappears from the public API", !(await pubHas(q2)));
  check("FAQ write requires admin (anonymous -> 401/403)", [401, 403].includes((await http("POST", "/admin/content/faqs", { question: "x", answer: "y" })).status));
  check("FAQ validation: empty question -> 400", (await http("POST", "/admin/content/faqs", { question: "", answer: "y" }, ac)).status === 400);

  // ---- Specialty ----
  const specName = `ZZ QA TEST Specialty ${tag}`;
  const sp = await http("POST", "/admin/specialties", { nameEn: specName, nameAr: "تخصص تجريبي", healthcareTypes: ["doctors"] }, ac);
  const spId = sp.json?.specialty?.id ?? sp.json?.id;
  check("admin creates a specialty", sp.status === 201 || sp.status === 200, JSON.stringify(sp.json)?.slice(0, 200));
  const optHas = async () => JSON.stringify((await http("GET", "/public/healthcare/options")).json).includes(specName);
  check("new specialty appears in the registration options API", await optHas());
  check("admin deactivates the specialty", (await http("PATCH", `/admin/specialties/${spId}`, { isActive: false }, ac)).status === 200);
  check("deactivated specialty disappears from registration options", !(await optHas()));
  const dupSp = await http("POST", "/admin/specialties", { nameEn: specName, nameAr: "x", healthcareTypes: ["doctors"] }, ac);
  check("duplicate specialty name rejected (4xx)", dupSp.status >= 400 && dupSp.status < 500, JSON.stringify(dupSp.json)?.slice(0, 150));

  // ---- Plans are read from the database ----
  const plans = await http("GET", "/admin/plans", undefined, ac);
  check("admin plans list readable", plans.status === 200);
  const planId = (plans.json?.plans ?? plans.json?.data)?.[0]?.id;
  const before = (plans.json?.plans ?? plans.json?.data)?.[0];
  const tagline = `ZZ QA tagline ${tag}`;
  check("admin edits a plan tagline", (await http("PATCH", `/admin/plans/${planId}`, { taglineEn: tagline }, ac)).status === 200);
  check("public plans API shows the edit", JSON.stringify((await http("GET", "/public/plans")).json).includes(tagline));
  await http("PATCH", `/admin/plans/${planId}`, { taglineEn: before?.taglineEn ?? "" }, ac);

  console.log(`\n${pass} passed, ${fail} failed`);
}
main().catch((e) => { console.error(e); fail++; }).finally(async () => { await prisma.$disconnect(); process.exit(fail ? 1 : 0); });
