/**
 * Password reset test on an ISOLATED stack (never the main DB). Needs:
 *   DATABASE_URL=<scratch copy>  API on API_URL (default http://localhost:4300/api) started with the same DATABASE_URL,
 *   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_REQUIRE_TLS=false MAIL_FROM=test@example.invalid PUBLIC_DASHBOARD_URL=http://localhost:5274
 * It runs its own SMTP sink on :2525 (no mail leaves the machine) and creates/keeps one "ZZ reset TEST" admin user (users cannot be deleted).
 */
import net from "net";
import { prisma } from "./src/lib/prisma";
import { hashPassword, hashSessionToken } from "./src/lib/security";

const API = process.env.API_URL ?? "http://localhost:4300/api";
const EMAIL = "zz-reset-test@example.invalid";
const OLD = "OldPass#12345", NEW = "NewPass#67890";
const mails: string[] = [];
let pass = 0, fail = 0;
const check = (name: string, ok: boolean) => { (ok ? pass++ : fail++); console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); };

// Minimal SMTP sink
const sink = net.createServer((sock) => {
  let data = false, buf = "";
  sock.write("220 sink ESMTP\r\n");
  sock.on("data", (chunk) => {
    buf += chunk.toString();
    if (data) {
      if (buf.includes("\r\n.\r\n")) { mails.push(buf); buf = ""; data = false; sock.write("250 queued\r\n"); }
      return;
    }
    for (const line of buf.split("\r\n").slice(0, -1)) {
      const c = line.toUpperCase();
      if (c.startsWith("EHLO") || c.startsWith("HELO")) sock.write("250 sink\r\n");
      else if (c.startsWith("DATA")) { data = true; sock.write("354 go\r\n"); }
      else if (c.startsWith("QUIT")) { sock.write("221 bye\r\n"); sock.end(); }
      else sock.write("250 ok\r\n");
    }
    if (!data) buf = "";
  });
});

const post = (path: string, body: unknown) => fetch(`${API}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tokenFrom = (mail: string) => decodeURIComponent((mail.replace(/=\r\n/g, "").replace(/=3D/g, "=").match(/token=([A-Za-z0-9_%-]+)/) ?? [])[1] ?? "");

async function main() {
  await new Promise<void>((r) => sink.listen(2525, "127.0.0.1", r));
  await prisma.passwordResetToken.deleteMany({ where: { user: { email: EMAIL } } });
  await prisma.session.deleteMany({ where: { user: { email: EMAIL } } });
  // Users cannot be deleted (retention trigger): reuse the fixture user and reset it
  const fixture = { passwordHash: await hashPassword(OLD), status: "APPROVED" as const, passwordChangedAt: null };
  const user = await prisma.user.upsert({ where: { email: EMAIL }, update: fixture, create: { email: EMAIL, role: "PLATFORM_ADMIN", displayName: "ZZ reset TEST", ...fixture } });
  const session = await prisma.session.create({ data: { userId: user.id, tokenHash: hashSessionToken("zz-test-session"), expiresAt: new Date(Date.now() + 3600_000) } });

  // unknown email: generic answer, no mail
  let r = await post("/auth/password-reset/request", { email: "nobody-zz@example.invalid" });
  const generic = (await r.json()).message;
  await sleep(500);
  check("unknown email gets generic 200, no mail", r.status === 200 && mails.length === 0);

  // known email: same answer, mail sent
  r = await post("/auth/password-reset/request", { email: EMAIL });
  check("known email gets identical response", r.status === 200 && (await r.json()).message === generic);
  await sleep(1500);
  check("one mail captured, link uses dashboard URL", mails.length === 1 && /localhost:5274\/reset-password\?token=/.test(mails[0].replace(/=\r\n/g, "")));
  const token = tokenFrom(mails[0] ?? "");
  const stored = await prisma.passwordResetToken.findMany({ where: { userId: user.id } });
  check("only a hash is stored (token not in DB)", stored.length === 1 && stored[0].tokenHash !== token && token.length >= 40);

  // cooldown: second request within 60 s sends nothing
  await post("/auth/password-reset/request", { email: EMAIL });
  await sleep(800);
  check("resend cooldown: no second mail", mails.length === 1);

  // bad token / weak password
  r = await post("/auth/password-reset/confirm", { token: "wrong-token", newPassword: NEW });
  check("bad token rejected (400)", r.status === 400);
  r = await post("/auth/password-reset/confirm", { token, newPassword: "short" });
  check("weak password rejected, token still valid", r.status === 400 && (await prisma.passwordResetToken.count({ where: { userId: user.id, usedAt: null } })) === 1);

  // expired token
  await prisma.passwordResetToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  r = await post("/auth/password-reset/confirm", { token, newPassword: NEW });
  check("expired token rejected", r.status === 400);
  await prisma.passwordResetToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() + 3600_000) } });

  // success: concurrent double use => exactly one wins
  const [a, b] = await Promise.all([post("/auth/password-reset/confirm", { token, newPassword: NEW }), post("/auth/password-reset/confirm", { token, newPassword: NEW + "x" })]);
  check("single use under concurrency (one 200, one 400)", [a.status, b.status].sort().join() === "200,400");
  const s = await prisma.session.findUnique({ where: { id: session.id } });
  check("existing sessions revoked", !!s?.revokedAt);
  const audit = await prisma.auditLog.count({ where: { entityId: user.id, action: "PASSWORD_RESET_COMPLETED" } });
  check("audit row written", audit === 1);

  // login
  const login = (pw: string) => post("/auth/login/admin", { email: EMAIL, password: pw });
  check("old password no longer works", (await login(OLD)).status === 401);
  const winner = a.status === 200 ? NEW : NEW + "x";
  check("new password works", (await login(winner)).status === 200);
  r = await post("/auth/password-reset/confirm", { token, newPassword: NEW });
  check("used token cannot be reused", r.status === 400);

  // suspended account gets no mail
  await prisma.user.update({ where: { id: user.id }, data: { status: "SUSPENDED" } });
  const before = mails.length;
  await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
  await post("/auth/password-reset/request", { email: EMAIL });
  await sleep(800);
  check("suspended account: no mail", mails.length === before);

  // cleanup (audit log is append-only and stays)
  await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
  await prisma.session.deleteMany({ where: { userId: user.id } });
  console.log(`\n${pass} passed, ${fail} failed`);
}
main().catch((e) => { console.error(e); fail++; }).finally(async () => { sink.close(); await prisma.$disconnect(); process.exit(fail ? 1 : 0); });
