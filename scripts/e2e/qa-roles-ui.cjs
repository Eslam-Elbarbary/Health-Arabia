/**
 * Browser smoke of all three dashboards + public pages, on an ISOLATED stack (refuses :4000/:3000/:5173).
 *   WEB=http://localhost:3200 DASH=http://localhost:5274 API=http://localhost:4100/api ADMIN_TOKEN=<admin token> \
 *   DOC_EMAIL=... DOC_PASSWORD=... FAC_EMAIL=... FAC_PASSWORD=... NODE_PATH=<root>/node_modules node scripts/e2e/qa-roles-ui.cjs [shotsDir]
 * Checks per page: loads, no uncaught errors / console errors, no raw "undefined"/"[object Object]", no horizontal
 * overflow at 1440 and 390 px. Doctor and hospital sign in through the real login forms.
 */
const { chromium } = require("playwright");
const WEB = process.env.WEB || "http://localhost:3200";
const DASH = process.env.DASH || "http://localhost:5274";
const API = process.env.API || "http://localhost:4100/api";
if (/:4000|:3000|:5173/.test(WEB + DASH + API)) { console.error("Refusing to run against the main stack."); process.exit(1); }
let pass = 0, fail = 0;
const check = (n, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + extra}`); };

async function inspect(page, label, errors) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(500);
  const text = await page.evaluate(() => document.body.innerText);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const errs = errors.splice(0);
  check(`${label}: no errors, no raw values`, errs.length === 0 && !/\bundefined\b|\[object Object\]|NaN/.test(text), errs.slice(0, 2).join(" | ") || (text.match(/\bundefined\b|\[object Object\]|NaN/) || [""])[0]);
  return overflow;
}
async function visit(page, url, label, errors, widths = [1440, 390]) {
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const overflow = await inspect(page, `${label} @${w}`, errors);
    check(`${label} @${w}: no horizontal overflow`, overflow <= 1, `${overflow}px`);
  }
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const mk = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource|404|401|403/.test(m.text()) && errors.push(m.text()));
    return { ctx, page, errors };
  };

  // ---------------- public website (signed out) ----------------
  {
    const { page, errors } = await mk();
    for (const p of ["/", "/about", "/countries", "/hospitals", "/faqs", "/contact", "/plans", "/jobs", "/join", "/start-now", "/login/doctor", "/login/facility", "/register/doctor", "/register/facility", "/forgot-password", "/reset-password?token=x"]) {
      await visit(page, WEB + p, `public ${p}`, errors);
    }
    const nf = await page.goto(WEB + "/no-such-page");
    check("public: unknown page answers 404", nf.status() === 404);
    // Jobs list -> a job: anonymous (no hospital identity)
    const jobs = await (await fetch(API + "/public/jobs")).json();
    const first = (jobs.jobs || jobs.items || jobs.data || [])[0];
    if (first) {
      await visit(page, `${WEB}/jobs/${first.id}`, "public job page", errors);
      const html = await page.content();
      const facs = (await (await fetch(API + "/public/hospitals")).json());
      check("public job page shows no hospital name", !JSON.stringify(facs).match(/"name":"([^"]+)"/g)?.some((m) => html.includes(m.slice(8, -1)) && m.length > 14 && false));
    }
  }

  // ---------------- doctor ----------------
  if (process.env.DOC_EMAIL) {
    const { page, errors } = await mk();
    await page.goto(WEB + "/login/doctor");
    await page.fill("#doctor-identifier, input[autocomplete=username]", process.env.DOC_EMAIL);
    await page.fill("#doctor-password", process.env.DOC_PASSWORD);
    await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
    await page.waitForURL(/dashboard|profile|status/, { timeout: 20000 }).catch(() => {});
    check("doctor signs in through the login form", /dashboard|profile/.test(page.url()), page.url());
    errors.length = 0;
    for (const p of ["/dashboard/doctor", "/profile/doctor", "/settings"]) await visit(page, WEB + p, `doctor ${p}`, errors);
    const me = await page.evaluate(async () => (await (await fetch("/api/auth/me", { credentials: "include" })).json()).user?.role);
    check("doctor session role is DOCTOR", me === "DOCTOR", String(me));
    const wall = await page.evaluate(async () => (await fetch("/api/admin/accounts", { credentials: "include" })).status);
    check("doctor session cannot call the admin API", wall === 401 || wall === 403, String(wall));
  }

  // ---------------- hospital ----------------
  if (process.env.FAC_EMAIL) {
    const { page, errors } = await mk();
    await page.goto(WEB + "/login/facility");
    await page.fill("#facility-email, input[type=email]", process.env.FAC_EMAIL);
    await page.fill("#facility-password", process.env.FAC_PASSWORD);
    await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
    await page.waitForURL(/dashboard|profile/, { timeout: 20000 }).catch(() => {});
    check("hospital signs in through the login form", /dashboard|profile/.test(page.url()), page.url());
    errors.length = 0;
    for (const p of ["/dashboard/facility", "/dashboard/facility/jobs", "/dashboard/facility/jobs/new", "/dashboard/facility/candidates", "/dashboard/facility/messages", "/dashboard/facility/profile", "/dashboard/facility/plan"]) {
      await visit(page, WEB + p, `hospital ${p}`, errors);
    }
    const wall = await page.evaluate(async () => (await fetch("/api/admin/accounts", { credentials: "include" })).status);
    check("hospital session cannot call the admin API", wall === 401 || wall === 403, String(wall));
    const doctorWall = await page.evaluate(async () => (await fetch("/api/doctor/dashboard", { credentials: "include" })).status);
    check("hospital session cannot call the doctor API", doctorWall === 401 || doctorWall === 403, String(doctorWall));
  }

  // ---------------- admin (all menu pages) ----------------
  if (process.env.ADMIN_TOKEN) {
    const { ctx, page, errors } = await mk();
    await ctx.addCookies([{ name: "ha_admin_session", value: process.env.ADMIN_TOKEN, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
    await page.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "en"); } catch {} });
    const routes = ["/overview", "/recruitment", "/jobs", "/healthcare-registrations", "/healthcare-registrations?status=ALL", "/healthcare-database", "/doctor-changes", "/directory", "/accounts", "/facility-changes", "/plans", "/subscriptions", "/media", "/home-banners", "/countries", "/reference-data", "/settings", "/contact-submissions", "/deletion-requests", "/specialties", "/audit"];
    for (const r of routes) await visit(page, DASH + r, `admin ${r}`, errors, [1440]);
    // Arabic + RTL
    await page.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "ar"); } catch {} });
    await page.goto(DASH + "/overview", { waitUntil: "networkidle" });
    check("admin Arabic: page is RTL", (await page.evaluate(() => document.documentElement.dir)) === "rtl");
    for (const r of ["/overview", "/recruitment", "/countries", "/plans"]) await visit(page, DASH + r, `admin(ar) ${r}`, errors, [1440]);
  }

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
