/**
 * Hospital registration wizard in the browser (isolated stack only). Fills the 3 steps with ZZ data, uploads a logo,
 * submits, then checks the account exists as PENDING_REVIEW through the API (pending login works, admin sees it).
 *   WEB=http://localhost:3200 API=http://localhost:4100/api ADMIN_TOKEN=<token> NODE_PATH=<root>/node_modules node scripts/e2e/qa-register-ui.cjs [shotsDir]
 */
const { chromium } = require("playwright");
const WEB = process.env.WEB || "http://localhost:3200";
const API = process.env.API || "http://localhost:4100/api";
const SHOTS = process.argv[2];
if (/:4000|:3000|:5173/.test(WEB + API)) { console.error("Refusing to run against the main stack."); process.exit(1); }
let pass = 0, fail = 0;
const check = (n, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + extra}`); };
const tag = String(Date.now()).slice(-7);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(WEB + "/register/facility", { waitUntil: "networkidle" });
  // Step 1: required-field validation first
  await page.getByRole("button", { name: /Save & Continue/ }).first().click();
  check("step 1: empty form is blocked with messages", /required|Please|enter/i.test(await page.evaluate(() => document.body.innerText)) && (await page.locator("#facility-name").count()) === 1);
  await page.fill("#facility-name", `ZZ QA UI Hospital ${tag}`);
  await page.fill("#facility-description", "ZZ QA UI test hospital");
  const city = await page.locator("#facility-city option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean)[0]);
  await page.selectOption("#facility-city", city);
  await page.fill("#facility-address", "ZZ street 1");
  await page.fill("#facility-location-url", "https://maps.example.invalid/zz");
  await page.fill("#facility-employees", "120");
  await page.fill("#facility-email", `zz-qa-ui-hospital-${tag}@example.invalid`);
  await page.fill("#facility-password", "QaPass#12345");
  await page.fill("#facility-confirm-password", "QaPass#12345");
  await page.setInputFiles('input[type="file"]', { name: "logo.png", mimeType: "image/png", buffer: PNG });
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /Save & Continue/ }).first().click();
  await page.waitForSelector("#officer-name", { timeout: 10000 }).catch(() => {});
  check("step 1 -> step 2 (officer information)", (await page.locator("#officer-name").count()) === 1, (await page.evaluate(() => document.body.innerText)).slice(0, 300));
  const officerEmail = `zz-qa-ui-${tag}@example.invalid`; const email = `zz-qa-ui-hospital-${tag}@example.invalid`; // login = hospital email
  await page.fill("#officer-name", "ZZ QA Officer");
  await page.fill("#officer-email", officerEmail);
  await page.fill("#officer-phone", "500000000");
  const type = await page.locator("#organization-type option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean)[0]);
  await page.selectOption("#organization-type", type);
  if (await page.locator("#facility-password").count()) { await page.fill("#facility-password", "QaPass#12345"); await page.fill("#facility-confirm-password", "QaPass#12345"); }
  await page.getByRole("button", { name: /Save & Continue/ }).first().click();
  await page.waitForTimeout(1200);
  const t3 = await page.evaluate(() => document.body.innerText);
  check("step 2 -> step 3 (plan)", /Choose your plan|plan/i.test(t3));
  await page.locator('input[name="facility-plan"]').first().check({ force: true }).catch(() => {});
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/register-facility-step3.png` });
  await page.getByRole("button", { name: /Submit|Register|Finish|Create|Send/i }).last().click();
  await page.waitForTimeout(3000);
  const res = await fetch(API + "/auth/login/facility", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "QaPass#12345" }) });
  const body = await res.json().catch(() => ({}));
  check("registered hospital can sign in and is pending review", res.status === 200 && (body.isPendingReview !== false), `${res.status} ${JSON.stringify(body).slice(0, 160)}`);
  if (process.env.ADMIN_TOKEN) {
    const list = await (await fetch(API + "/admin/accounts?status=PENDING_REVIEW&role=FACILITY&limit=100", { headers: { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` } })).json();
    check("admin sees the new registration in the review queue", JSON.stringify(list).includes(`ZZ QA UI Hospital ${tag}`));
  }
  check("no uncaught page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
