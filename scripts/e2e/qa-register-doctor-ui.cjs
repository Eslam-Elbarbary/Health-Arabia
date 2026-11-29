/**
 * Doctor registration wizard (7 steps) in the browser, isolated stack only. Fills every required step with ZZ data,
 * uploads photo/certificate/CV, submits, then checks the account is PENDING_REVIEW (sign-in works, admin queue lists it).
 *   WEB=http://localhost:3200 API=http://localhost:4100/api ADMIN_TOKEN=<token> NODE_PATH=<root>/node_modules node scripts/e2e/qa-register-doctor-ui.cjs [shotsDir]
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
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
const body = (page) => page.evaluate(() => document.body.innerText);
const firstVal = (page, sel) => page.locator(`${sel} option`).evaluateAll((os) => os.map((o) => o.value).filter(Boolean)[0]);
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1100 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const next = async () => { await page.getByRole("button", { name: /Save & Continue|Submit for review/ }).first().click(); await page.waitForTimeout(900); };
  await page.goto(WEB + "/register/doctor", { waitUntil: "networkidle" });
  await page.waitForSelector("#reg-fullName");

  // Step 1: validation, then data
  await next();
  check("step 1: empty form is blocked", (await page.locator("#reg-fullName").count()) === 1);
  const email = `zz-qa-ui-doc-${tag}@example.invalid`;
  const mobile = `5${tag}`.slice(0, 9);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
  await page.waitForTimeout(1500);
  await page.fill("#reg-fullName", "ZZ QA UI Doctor");
  await page.fill("#reg-email", email);
  await page.fill("#reg-dob", "05/05/1985");
  await page.selectOption("#reg-gender", await firstVal(page, "#reg-gender"));
  await page.selectOption("#reg-nationality", { value: "EG" });
  await page.selectOption("#reg-residence", { value: "SA" });
  await page.fill("#reg-phone", mobile);
  await page.fill("#reg-password", "QaPass#12345");
  await page.fill("#reg-confirm", "QaPass#12345");
  await next();
  check("step 1 -> 2 (professional)", (await page.locator("#reg-type").count()) === 1, (await body(page)).slice(0, 400));

  // Step 2
  await page.selectOption("#reg-type", await firstVal(page, "#reg-type"));
  await page.fill("#reg-job", "Specialist");
  await page.waitForTimeout(500);
  await page.selectOption("#reg-specialty", await firstVal(page, "#reg-specialty"));
  await page.fill("#reg-about", "ZZ QA UI profile text");
  await page.fill("#reg-years", "8");
  await page.fill("#reg-position", "Specialist");
  const pills = page.locator('[aria-labelledby="reg-dest-label"] button');
  check("preferred countries come from the admin Countries list", (await pills.count()) >= 1);
  await pills.first().click();
  await next();
  check("step 2 -> 3 (education)", (await page.locator("#reg-degree").count()) === 1, (await body(page)).slice(0, 400));

  // Step 3
  await page.fill("#reg-degree", "MBBS");
  await page.fill("#reg-school", "ZZ University");
  await page.fill("#reg-gradyear", "2008");
  await next();
  check("step 3 -> 4 (licenses)", (await page.locator("#reg-lictype").count()) === 1, (await body(page)).slice(0, 300));
  await next();           // optional
  check("step 4 -> 5 (experience)", (await page.locator("#reg-org").count()) === 1);
  await next();           // optional
  check("step 5 -> 6 (certificates)", (await page.locator("#reg-certtitle").count()) === 1);

  // Step 6
  await page.fill("#reg-certtitle", "ZZ QA cert");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "c.pdf", mimeType: "application/pdf", buffer: PDF });
  await page.waitForTimeout(1500);
  await next();
  check("step 6 -> 7 (CV upload)", /CV Upload/.test(await body(page)), (await body(page)).slice(0, 300));

  // Step 7
  await page.locator('input[type="file"][accept=".pdf,.doc,.docx"]').last().setInputFiles({ name: "cv.pdf", mimeType: "application/pdf", buffer: PDF });
  await page.waitForTimeout(1500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/register-doctor-step7.png` });
  await next();
  await page.waitForTimeout(2500);
  const done = await body(page);
  check("submission confirmation is shown", /submitted|review|thank|success/i.test(done), done.slice(0, 300));
  const res = await fetch(API + "/auth/login/doctor", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ identifier: email, password: "QaPass#12345" }) });
  const j = await res.json().catch(() => ({}));
  check("registered doctor can sign in (pending review)", res.status === 200, `${res.status} ${JSON.stringify(j).slice(0, 160)}`);
  if (process.env.ADMIN_TOKEN) {
    const list = await (await fetch(API + "/admin/accounts?status=PENDING_REVIEW&role=DOCTOR&limit=200", { headers: { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` } })).json();
    check("admin sees the new doctor in the review queue", JSON.stringify(list).includes("ZZ QA UI Doctor"));
  }
  check("no uncaught page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
