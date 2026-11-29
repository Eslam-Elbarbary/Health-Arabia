/**
 * Browser test of the password reset pages (web /forgot-password, /reset-password and dashboard /forgot-password,
 * /reset-password). ISOLATED: password-reset API calls from the browser are redirected to an API on :4300 that runs on a
 * scratch DB copy with SMTP_HOST=127.0.0.1 SMTP_PORT=2525 (this script is the SMTP sink; no mail leaves the machine).
 * Fixture users in the scratch DB: zz-ui-admin@example.invalid, zz-ui-facility@example.invalid (old password OldPass#12345).
 * Needs: web :3000, dashboard :5173, isolated API :4300. Run: node scripts/e2e/password-reset-ui.cjs
 */
const net = require("net");
const { chromium } = require("playwright");

const ISO = "http://localhost:4300/api";
const mails = [];
let pass = 0, fail = 0;
const check = (n, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sink = net.createServer((sock) => {
  let data = false, buf = "";
  sock.write("220 sink\r\n");
  sock.on("data", (c) => {
    buf += c.toString();
    if (data) { if (buf.includes("\r\n.\r\n")) { mails.push(buf); buf = ""; data = false; sock.write("250 ok\r\n"); } return; }
    for (const l of buf.split("\r\n").slice(0, -1)) {
      const u = l.toUpperCase();
      if (u.startsWith("DATA")) { data = true; sock.write("354 go\r\n"); }
      else if (u.startsWith("QUIT")) { sock.write("221 bye\r\n"); sock.end(); }
      else sock.write("250 ok\r\n");
    }
    if (!data) buf = "";
  });
});
const linkFrom = (m) => (m.replace(/=\r\n/g, "").replace(/=3D/g, "=").match(/https?:\/\/localhost:\d+\/reset-password\?token=[A-Za-z0-9_%-]+/) || [])[0];
const login = (path, body) => fetch(`${ISO}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.status);

async function run() {
  await new Promise((r) => sink.listen(2525, "127.0.0.1", r));
  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext();
  await ctx.route("**/api/auth/password-reset/**", async (route) => {
    const req = route.request();
    const url = ISO + new URL(req.url()).pathname.replace(/^.*\/api/, "");
    const res = await fetch(url, { method: req.method(), headers: { "Content-Type": "application/json" }, body: req.postData() ?? undefined });
    await route.fulfill({ status: res.status, contentType: "application/json", body: await res.text(), headers: { "access-control-allow-origin": req.headers().origin || "*", "access-control-allow-credentials": "true" } });
  });
  const errors = [];
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));

  // ---------------- Web (hospital account) ----------------
  await page.goto("http://localhost:3000/login/facility", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Forgot Password?" }).click();
  await page.waitForURL("**/forgot-password");
  check("web: login 'Forgot Password?' opens /forgot-password", true);
  await page.fill("#reset-email", "zz-ui-facility@example.invalid");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await page.getByText("If an account with that email exists").waitFor({ timeout: 10000 });
  check("web: generic confirmation shown", true);
  await sleep(1500);
  const wl = mails[0] && linkFrom(mails[0]);
  check("web: mail captured with site reset link", !!wl && wl.startsWith("http://localhost:3000/reset-password?token="));
  await page.goto(wl, { waitUntil: "networkidle" });
  await page.fill("#new-password", "short");
  await page.fill("#confirm-password", "short");
  await page.getByRole("button", { name: "Update password" }).click();
  check("web: short password blocked", await page.getByText("at least 8 characters").isVisible());
  await page.fill("#new-password", "NewPass#67890");
  await page.fill("#confirm-password", "Different#1");
  await page.getByRole("button", { name: "Update password" }).click();
  check("web: mismatch blocked", await page.getByText("do not match").isVisible());
  await page.fill("#confirm-password", "NewPass#67890");
  await page.getByRole("button", { name: "Update password" }).click();
  await page.getByText("Password updated").waitFor({ timeout: 10000 });
  check("web: password updated message", true);
  await page.goto(wl, { waitUntil: "networkidle" });
  await page.fill("#new-password", "Another#12345");
  await page.fill("#confirm-password", "Another#12345");
  await page.getByRole("button", { name: "Update password" }).click();
  await page.getByText("invalid or has expired").waitFor({ timeout: 10000 });
  check("web: reused link rejected", true);
  await page.goto("http://localhost:3000/reset-password", { waitUntil: "networkidle" });
  check("web: no token shows invalid-link message", await page.getByText("invalid or has expired").isVisible());
  await page.screenshot({ path: process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/reset-web.png` : undefined }).catch(() => {});

  // ---------------- Dashboard (admin) ----------------
  await page.goto("http://localhost:5173/login", { waitUntil: "networkidle" });
  await page.getByText("Forgot password?").click();
  await page.waitForURL("**/forgot-password");
  check("admin: login link opens /forgot-password", true);
  await page.fill("#reset-email", "zz-ui-admin@example.invalid");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await page.getByText("If an account with that email exists").waitFor({ timeout: 10000 });
  check("admin: generic confirmation shown", true);
  await sleep(1500);
  const al = mails[1] && linkFrom(mails[1]);
  check("admin: mail captured with dashboard reset link", !!al && al.startsWith("http://localhost:5173/reset-password?token="));
  await page.goto(al, { waitUntil: "networkidle" });
  await page.fill("#new-password", "AdminNew#67890");
  await page.fill("#confirm-password", "AdminNew#67890");
  await page.getByRole("button", { name: "Update password" }).click();
  await page.getByText("Password updated").waitFor({ timeout: 10000 });
  check("admin: password updated message", true);
  check("admin: old password rejected by API", (await login("/auth/login/admin", { email: "zz-ui-admin@example.invalid", password: "OldPass#12345" })) === 401);
  check("admin: new password works", (await login("/auth/login/admin", { email: "zz-ui-admin@example.invalid", password: "AdminNew#67890" })) === 200);
  await page.screenshot({ path: process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/reset-admin.png` : undefined }).catch(() => {});
  check("no uncaught page errors", errors.length === 0);
  if (errors.length) console.log(errors);
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
}
run().catch((e) => { console.error(e); fail++; }).finally(() => { sink.close(); process.exit(fail ? 1 : 0); });
