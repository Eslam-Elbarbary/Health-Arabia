/**
 * Hospital login email vs recruitment officer email (isolated API + scratch DB only):
 *   DATABASE_URL=<scratch> API_BASE=http://localhost:4300/api npx tsx test-facility-login-email.ts
 * Uses the seeded demo hospital "Al Noor" (login info@alnoor-hospital.example.com after the officer-email migration).
 */
import { prisma } from "./src/lib/prisma";
import { generateSessionToken, hashSessionToken } from "./src/lib/security";

const API = process.env.API_BASE ?? "http://localhost:4300/api";
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + extra}`); };
async function http(method: string, path: string, body?: unknown, cookie?: string) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null), cookie: r.headers.getSetCookie?.().map((c) => c.split(";")[0]).join("; ") || "" };
}

async function main() {
  const PW = "HealthArabia@2026";
  const user = await prisma.user.findFirstOrThrow({ where: { role: "FACILITY", email: "info@alnoor-hospital.example.com" }, include: { facility: true } });
  check("migrated: officer email kept as a contact field", user.facility?.officerEmail === "hr@alnoor-hospital.example.com");
  check("old officer email no longer signs in", (await http("POST", "/auth/login/facility", { email: "hr@alnoor-hospital.example.com", password: PW })).status === 401);
  const login = await http("POST", "/auth/login/facility", { email: "info@alnoor-hospital.example.com", password: PW });
  check("hospital email signs in", login.status === 200);
  const profile = await http("GET", "/facility/profile", undefined, login.cookie);
  check("profile shows hospital email (login) and officer email (contact) separately", profile.json?.profile?.hospitalEmail === "info@alnoor-hospital.example.com" && profile.json?.profile?.officerEmail === "hr@alnoor-hospital.example.com", JSON.stringify(profile.json?.profile)?.slice(0, 200));

  const tag = Date.now().toString().slice(-6);
  const newLogin = `zz-newlogin-${tag}@example.invalid`, newOfficer = `zz-newofficer-${tag}@example.invalid`;
  check("change request: invalid hospital email -> 400", (await http("POST", "/facility/profile/change-request", { hospitalEmail: "nope" }, login.cookie)).status === 400);
  check("change request: hospital email used by another account -> 409", (await http("POST", "/facility/profile/change-request", { hospitalEmail: "info@gulfcare.example.com".replace("info", "contact") }, login.cookie)).status === 409);
  const cr = await http("POST", "/facility/profile/change-request", { hospitalEmail: newLogin, officerEmail: newOfficer }, login.cookie);
  check("hospital submits a change of both emails", cr.status === 200 || cr.status === 201, JSON.stringify(cr.json)?.slice(0, 160));
  const stillOld = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  check("nothing changes before admin approval", stillOld.email === "info@alnoor-hospital.example.com");

  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const tok = generateSessionToken();
  await prisma.session.create({ data: { userId: admin.id, tokenHash: hashSessionToken(tok), expiresAt: new Date(Date.now() + 3600_000) } });
  const ac = `ha_admin_session=${tok}`;
  const list = await http("GET", "/admin/facility-changes?status=PENDING", undefined, ac);
  const req = (list.json?.requests ?? list.json?.items ?? list.json?.data ?? []).find((r: any) => r.facilityName === "Al Noor Specialist Hospital");
  check("admin sees the request with the officer email as contact", !!req && req.officerEmail === "hr@alnoor-hospital.example.com", JSON.stringify(req)?.slice(0, 160));
  const approve = await http("POST", `/admin/facility-changes/${req?.id}/approve`, {}, ac);
  check("admin approves the change", approve.status === 200, JSON.stringify(approve.json)?.slice(0, 160));
  const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { facility: true } });
  check("login moved to the new hospital email; officer email updated separately", after.email === newLogin && after.facility?.officerEmail === newOfficer && after.facility?.hospitalEmail === newLogin, `${after.email} ${after.facility?.officerEmail}`);
  check("new hospital email signs in, the officer email does not", (await http("POST", "/auth/login/facility", { email: newLogin, password: PW })).status === 200 && (await http("POST", "/auth/login/facility", { email: newOfficer, password: PW })).status === 401);
  check("password reset goes to the hospital email (account lookup)", (await prisma.user.findUnique({ where: { email: newLogin } }))?.id === user.id);
  console.log(`\n${pass} passed, ${fail} failed`);
}
main().catch((e) => { console.error(e); fail++; }).finally(async () => { await prisma.$disconnect(); process.exit(fail ? 1 : 0); });
