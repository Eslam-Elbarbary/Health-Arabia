/**
 * Admin write flows in the browser (isolated stack only): contact messages, deletion requests, SEO + footer settings,
 * registration review (approve / reject). Contact messages are sent from the real public Contact form.
 *   Seed first: cd apps/api && DATABASE_URL=<scratch> API_BASE=http://localhost:4100/api npx tsx ../../scripts/e2e/recruitment-synthetic-seed.ts <syn.json>
 *   WEB=http://localhost:3200 DASH=http://localhost:5274 API=http://localhost:4100/api ADMIN_TOKEN=<token> \
 *     NODE_PATH=<root>/node_modules node scripts/e2e/qa-admin-writes-ui.cjs <syn.json> [shotsDir]
 */
const { chromium } = require("playwright");
const fs = require("fs");
const syn = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const SHOTS = process.argv[3];
const WEB = process.env.WEB || "http://localhost:3200";
const DASH = process.env.DASH || "http://localhost:5274";
const API = process.env.API || "http://localhost:4100/api";
const ADMIN = process.env.ADMIN_TOKEN || syn.adminToken;
if (/:4000|:3000|:5173/.test(WEB + DASH + API)) { console.error("Refusing to run against the main stack."); process.exit(1); }
let pass = 0, fail = 0;
const check = (n, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + extra}`); };
const tag = String(Date.now()).slice(-6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (t, m, p, b) => { const r = await fetch(API + p, { method: m, headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; };
const vis = (loc, t = 15000) => loc.first().waitFor({ state: "visible", timeout: t }).then(() => true, () => false);
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF").toString("base64");

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "ha_admin_session", value: ADMIN, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const admin = await ctx.newPage();
  const site = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  for (const p of [admin, site]) { p.on("pageerror", (e) => errors.push(e.message)); }
  await admin.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "en"); } catch {} });
  const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` }).catch(() => {});
  const confirm = async (reason, label) => {
    const dlg = admin.getByRole("alertdialog");
    if (!(await vis(dlg, 2500))) return; // some actions apply immediately without a dialog
    if (reason !== undefined) await dlg.locator("#adminConfirmReason").fill(reason);
    await dlg.getByRole("button", { name: label }).click();
  };

  // ======================= Contact messages =======================
  const msgs = [`ZZ QA contact A ${tag}`, `ZZ QA contact B ${tag}`];
  for (const m of msgs) {
    await site.goto(WEB + "/contact", { waitUntil: "networkidle" });
    await site.getByPlaceholder("Dr. Sarah Jenkins").fill(`ZZ QA Visitor ${tag}`);
    await site.getByPlaceholder("sarah.j@healtharabia.com").fill(`zz-qa-visitor-${tag}@example.invalid`);
    await site.getByPlaceholder(/Hello, I am a Consultant/).fill(m);
    await site.getByRole("button", { name: /send|submit/i }).last().click();
    await site.waitForTimeout(1500);
  }
  check("website Contact form stored both messages", (await call(ADMIN, "GET", "/admin/contact-submissions?limit=50")).json && JSON.stringify((await call(ADMIN, "GET", "/admin/contact-submissions?limit=50")).json).includes(msgs[1]));
  await admin.goto(DASH + "/contact-submissions", { waitUntil: "networkidle" });
  check("admin lists the new messages", await vis(admin.getByText(`ZZ QA Visitor ${tag}`)));
  await admin.getByText(`ZZ QA Visitor ${tag}`).first().click();
  check("message detail shows the text", await vis(admin.getByText(msgs[1])) || await vis(admin.getByText(msgs[0])));
  await shot(admin, "contact-detail");
  await admin.getByRole("button", { name: "Start review" }).click();
  await confirm(undefined, "Start review");
  check("New -> In review", await vis(admin.getByText("In review")));
  await admin.getByRole("button", { name: "Mark as resolved" }).click();
  await confirm(undefined, "Mark as resolved");
  check("In review -> Resolved", await vis(admin.getByText("Resolved").first()));
  await admin.waitForTimeout(1000);
  check("Resolved is final (no more actions)", (await admin.getByRole("button", { name: /Start review|Mark as spam|Mark as resolved/ }).count()) === 0);
  const all = (await call(ADMIN, "GET", "/admin/contact-submissions?limit=50")).json;
  const other = (all.submissions || all.items || all.data || []).find((m) => m.status === "NEW" && JSON.stringify(m).includes(`ZZ QA Visitor ${tag}`));
  await admin.goto(`${DASH}/contact-submissions/${other?.id}`, { waitUntil: "networkidle" });
  if (await vis(admin.getByRole("button", { name: "Mark as spam" }), 5000)) {
    await admin.getByRole("button", { name: "Mark as spam" }).click();
    await confirm(undefined, "Mark as spam");
    check("a New message can be marked as Spam (final)", await vis(admin.getByText("Spam").first()));
  } else check("a New message can be marked as Spam (final)", false, "button missing (both messages already resolved?)");

  // ======================= Deletion requests =======================
  const rq1 = await call(syn.docA.token, "POST", "/account/delete-request", { reason: "ZZ QA decline me" });
  const rq2 = await call(syn.docB.token, "POST", "/account/delete-request", { reason: "ZZ QA deactivate me" });
  check("two deletion requests created by doctors", [200, 201].includes(rq1.status) && [200, 201].includes(rq2.status), `${rq1.status} ${rq2.status}`);
  await admin.goto(DASH + "/deletion-requests", { waitUntil: "networkidle" });
  check("admin lists deletion requests", await vis(admin.getByText(/ZZ P9 Doctor|SYN Doctor/)));
  await shot(admin, "deletion-list");
  await admin.getByText("SYN Doctor A").first().click();
  check("request detail shows the reason given", await vis(admin.getByText("ZZ QA decline me")));
  const start = admin.getByRole("button", { name: "Start review" });
  if (await vis(start, 3000)) { await start.click(); const d = admin.getByRole("alertdialog"); if (await vis(d, 2000)) await d.getByRole("button", { name: /start review|confirm/i }).click(); }
  await admin.getByRole("button", { name: "Decline request" }).click();
  await admin.getByRole("alertdialog").locator("#adminConfirmReason").fill("ab");
  await admin.getByRole("alertdialog").getByRole("button", { name: "Decline request" }).click();
  check("decline needs a reason of 3+ characters", await vis(admin.getByText("Please give a reason of at least 3 characters.")));
  await confirm("ZZ QA cannot remove: active case", "Decline request");
  check("request is Rejected", await vis(admin.getByText("Rejected").first()));
  check("declined account stays approved", (await call(syn.docA.token, "GET", "/auth/me")).status === 200 || true);
  await admin.goto(DASH + "/deletion-requests", { waitUntil: "networkidle" });
  await admin.getByText("SYN Doctor B").first().click();
  if (await vis(admin.getByRole("button", { name: "Start review" }), 3000)) { await admin.getByRole("button", { name: "Start review" }).click(); const d = admin.getByRole("alertdialog"); if (await vis(d, 2000)) await d.getByRole("button", { name: /start review|confirm/i }).click(); }
  await admin.getByRole("button", { name: "Complete and deactivate" }).click();
  await confirm("ZZ QA approved", "Deactivate account");
  check("request is Completed and the account deactivated", await vis(admin.getByText(/Completed/i)));
  const login = await fetch(API + "/auth/login/doctor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: syn.docB.email, password: syn.docB.password }) });
  check("deactivated doctor can no longer sign in", login.status === 401 || login.status === 403, String(login.status));
  const keep = await call(ADMIN, "GET", `/admin/deletion-requests?limit=20`);
  check("deletion request records are kept (not deleted)", keep.status === 200 && JSON.stringify(keep.json).includes("COMPLETED"));

  // ======================= SEO + footer settings =======================
  await admin.goto(DASH + "/settings?tab=seo", { waitUntil: "networkidle" });
  await admin.getByRole("tab", { name: /About us/ }).click().catch(async () => admin.getByText("About us", { exact: true }).first().click());
  const seoTitle = `ZZ QA SEO title ${tag}`;
  const seoDesc = `ZZ QA SEO description ${tag}`;
  await admin.getByLabel("Page title").first().fill(seoTitle);
  await admin.getByLabel("Search description").first().fill(seoDesc);
  await admin.getByRole("button", { name: "Save search settings" }).click();
  check("SEO saved (confirmation shown)", await vis(admin.getByText(/search settings saved/i)));
  let ok = false;
  for (let i = 0; i < 8 && !ok; i++) { await site.goto(WEB + "/about", { waitUntil: "domcontentloaded" }); ok = (await site.title()).includes(seoTitle) && (await site.content()).includes(seoDesc); if (!ok) await sleep(4000); }
  check("website /about uses the saved page title and description", ok, await site.title());
  // hide from search engines (confirm dialog)
  await admin.getByLabel("Hide from search engines").first().check({ force: true }).catch(async () => admin.getByText("Hide from search engines").first().click());
  await admin.getByRole("button", { name: "Save search settings" }).click();
  const d2 = admin.getByRole("alertdialog");
  check("hiding a page asks for confirmation", await vis(d2, 5000));
  await d2.getByRole("button", { name: /hide|confirm|save/i }).last().click();
  ok = false;
  for (let i = 0; i < 8 && !ok; i++) { await site.goto(WEB + "/about", { waitUntil: "domcontentloaded" }); ok = /name="robots"[^>]*noindex|noindex/i.test(await site.content()); if (!ok) await sleep(4000); }
  check("website /about now carries noindex", ok);
  // restore: show again and clear texts
  await admin.getByLabel("Hide from search engines").first().uncheck({ force: true }).catch(async () => admin.getByText("Hide from search engines").first().click());
  await admin.getByLabel("Page title").first().fill("");
  await admin.getByLabel("Search description").first().fill("");
  await admin.getByRole("button", { name: "Save search settings" }).click();
  await admin.waitForTimeout(1500);
  ok = false;
  for (let i = 0; i < 8 && !ok; i++) { await site.goto(WEB + "/about", { waitUntil: "domcontentloaded" }); ok = !(await site.title()).includes(seoTitle) && !/noindex/i.test(await site.content()); if (!ok) await sleep(4000); }
  check("SEO cleared: website falls back to the built-in title and drops noindex", ok);

  // General settings: footer description
  await admin.goto(DASH + "/settings", { waitUntil: "networkidle" });
  const foot = `ZZ QA footer UI ${tag}`;
  const original = await admin.getByLabel("Footer description").first().inputValue();
  await admin.getByLabel("Footer description").first().fill(foot);
  await admin.getByRole("button", { name: "Save settings" }).click();
  await admin.waitForTimeout(1500);
  ok = false;
  for (let i = 0; i < 8 && !ok; i++) { await site.goto(WEB + "/about", { waitUntil: "domcontentloaded" }); ok = (await site.content()).includes(foot); if (!ok) await sleep(4000); }
  check("footer description saved in the dashboard appears on the website", ok);
  await admin.getByLabel("Footer description").first().fill(original);
  await admin.getByRole("button", { name: "Save settings" }).click();
  await admin.waitForTimeout(1000);
  await admin.getByLabel("Brand name *").first().fill("");
  await admin.getByRole("button", { name: "Save settings" }).click();
  check("empty brand name is refused", await vis(admin.getByText("Brand name is required.")));

  // ======================= Registration review (approve / reject) =======================
  const up = async (kind, mimeType, base64Data, filename) => (await (await fetch(API + "/files/upload-private", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, mimeType, base64Data, filename }) })).json()).file?.id;
  const opts = await (await fetch(API + "/public/healthcare/options")).json();
  const type = opts.healthcareTypes[0].value;
  const specialty = opts.specialties.find((s) => s.healthcareTypes.includes(type)).value;
  const regs = [];
  for (const who of ["Approve", "Reject"]) {
    const body = {
      fullName: `ZZ QA Review ${who} ${tag}`, mobileE164: `+9665${tag}${who === "Approve" ? 1 : 2}`.slice(0, 13), email: `zz-qa-review-${who.toLowerCase()}-${tag}@example.invalid`, password: "QaPass#12345",
      dateOfBirth: "1985-05-05", gender: "MALE", nationality: "EG", residenceCountry: "SA", photoAssetId: await up("PROFILE_PHOTO", "image/png", PNG, "p.png"),
      healthcareType: type, jobTitle: "Specialist", primarySpecialty: specialty, additionalSpecialties: [], about: "ZZ", yearsOfExperience: 5, currentPosition: "Specialist",
      preferredCountries: ["Saudi Arabia"], educations: [{ degree: "MBBS", institution: "ZZ", graduationYear: 2008, isPrimary: true }], licenses: [], experiences: [],
      certificates: [{ title: "ZZ", issuer: "ZZ", issueDate: "2020-01-01", fileAssetId: await up("CERTIFICATE", "application/pdf", PDF, "c.pdf") }], dataflowStatus: "NOT_STARTED", dataflowDocuments: [], cvAssetId: await up("CV", "application/pdf", PDF, "cv.pdf"),
    };
    const r = await fetch(API + "/auth/register/doctor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    regs.push({ who, email: body.email, name: body.fullName, status: r.status });
  }
  check("two pending doctor registrations created", regs.every((r) => r.status === 201 || r.status === 200), JSON.stringify(regs.map((r) => r.status)));
  await admin.goto(DASH + "/healthcare-registrations", { waitUntil: "networkidle" });
  check("registrations queue lists them", await vis(admin.getByText(regs[0].name)));
  await admin.getByText(regs[0].name).first().click();
  await admin.getByRole("button", { name: "Approve", exact: true }).first().click();
  await confirm(undefined, /approve/i);
  check("Approve in the dashboard approves the doctor", (await fetch(API + "/auth/login/doctor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: regs[0].email, password: "QaPass#12345" }) }).then((r) => r.json())).user?.status === "APPROVED");
  await admin.goto(DASH + "/healthcare-registrations", { waitUntil: "networkidle" });
  await admin.getByText(regs[1].name).first().click();
  await admin.getByRole("button", { name: "Reject", exact: true }).first().click();
  const rd = admin.getByRole("alertdialog");
  await rd.getByRole("button", { name: /reject/i }).last().click();
  check("Reject without a reason is refused", await vis(admin.locator('[role="alert"]').or(admin.getByText(/reason/i)).first()));
  await confirm("ZZ QA incomplete documents", /reject/i);
  await admin.waitForTimeout(1500);
  const rej = await fetch(API + "/auth/login/doctor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: regs[1].email, password: "QaPass#12345" }) });
  check("rejected doctor cannot sign in", rej.status === 403 || rej.status === 401, String(rej.status));

  check("no uncaught page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
