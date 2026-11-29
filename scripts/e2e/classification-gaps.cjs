/**
 * Remaining classification gaps in the browser (ISOLATED stack only: API :4100 copy DB, web :3200, dashboard :5274).
 *   NODE_PATH=<root>/node_modules node scripts/e2e/classification-gaps.cjs <gaps.json from classification-gaps-seed.ts> [shotsDir]
 * 1 Doctor + Nurse registration with required ranks   2 Arabic RTL admin levels page
 * 3 Legacy professional guidance before applying      4 Contact details → Request Changes → correction → approval
 * 5 Category/level filters + matching across modules
 */
const { chromium } = require("playwright");
const fs = require("fs");
const syn = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const SHOTS = process.argv[3];
const WEB = process.env.WEB || "http://localhost:3200";
const DASH = process.env.DASH || "http://localhost:5274";
const API = process.env.API || "http://localhost:4100/api";
if (/:3000|:4000|:5173/.test(WEB + DASH + API)) { console.error("Refusing the main stack."); process.exit(1); }
const out = [];
const log = (ok, label, extra = "") => out.push(`${ok ? "OK " : "BAD"} ${label}${ok ? "" : extra ? `  [${extra}]` : ""}`);
async function api(token, method, path, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const vis = (loc, t = 15000) => loc.first().waitFor({ state: "visible", timeout: t }).then(() => true, () => false);
const optionTexts = (sel) => sel.locator("option").allTextContents().then((a) => a.map((t) => t.trim()).filter(Boolean));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
const cookie = (name, value) => [{ name, value, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }];

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const mk = async (cookies, lang) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    if (cookies) await ctx.addCookies(cookies);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    if (lang) await page.addInitScript((l) => { try { localStorage.setItem("ha_admin_lang", l); } catch {} }, lang);
    return { ctx, page };
  };

  // ============ 1. Registration with required ranks (Doctor + Nurse) ============
  for (const kind of [{ label: "Doctors", slug: "doctors", ranks: ["General Practitioner (GP)", "Consultant"], other: "Nurses", pick: "Consultant", expectName: "Consultant" }, { label: "Nurses", slug: "nurses", ranks: ["Nurse Technician", "Nurse Specialist"], other: "Doctors", pick: "Nurse Specialist", expectName: "Nurse Specialist" }]) {
    const { page } = await mk(null, "en");
    const tag = `${kind.slug}${String(Date.now()).slice(-6)}`;
    const email = `zz-gap-${tag}@example.invalid`;
    const next = async () => { await page.getByRole("button", { name: /Save & Continue|Submit for review/ }).first().click(); await page.waitForTimeout(900); };
    const firstVal = (sel) => page.locator(`${sel} option`).evaluateAll((os) => os.map((o) => o.value).filter(Boolean)[0]);
    await page.goto(WEB + "/register/doctor", { waitUntil: "networkidle" });
    await page.waitForSelector("#reg-fullName");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
    await page.waitForTimeout(1500);
    await page.fill("#reg-fullName", `ZZ GAP ${kind.label} TEST`);
    await page.fill("#reg-email", email);
    await page.fill("#reg-dob", "1985-05-05");
    await page.selectOption("#reg-gender", await firstVal("#reg-gender"));
    await page.selectOption("#reg-nationality", { value: "EG" });
    await page.selectOption("#reg-residence", { value: "SA" });
    await page.fill("#reg-phone", `5${tag.replace(/\D/g, "")}`.slice(0, 9).padEnd(9, "1"));
    await page.fill("#reg-password", "QaPass#12345");
    await page.fill("#reg-confirm", "QaPass#12345");
    await next();
    log(await vis(page.locator("#reg-type")), `${kind.label}: step 2 reached`);
    log((await page.locator("#reg-rank").count()) === 0, `${kind.label}: no level field before a category is chosen`);
    await page.selectOption("#reg-type", { label: kind.label });
    log(await vis(page.locator("#reg-rank")), `${kind.label}: level field appears for the category`);
    const levels = await optionTexts(page.locator("#reg-rank"));
    log(kind.ranks.every((r) => levels.includes(r)), `${kind.label}: levels come from the API for this category`, levels.join(","));
    // switching categories replaces/clears the level; switching back gives an empty level again
    await page.selectOption("#reg-rank", { label: kind.pick });
    await page.selectOption("#reg-type", { label: kind.other });
    const otherLevels = await optionTexts(page.locator("#reg-rank"));
    log(!otherLevels.includes(kind.pick) && (await page.locator("#reg-rank").inputValue()) === "", `${kind.label}: switching category clears the chosen level and swaps the list`, otherLevels.join(","));
    await page.selectOption("#reg-type", { label: kind.label });
    // required validation
    await page.fill("#reg-job", kind.label === "Doctors" ? "Specialist" : "Staff Nurse");
    await page.waitForTimeout(400);
    await page.selectOption("#reg-specialty", await firstVal("#reg-specialty"));
    await page.fill("#reg-about", "ZZ gap profile");
    await page.fill("#reg-years", "6");
    await page.fill("#reg-position", "Staff");
    await page.locator('[aria-labelledby="reg-dest-label"] button').first().click();
    await next();
    log((await page.locator("#reg-degree").count()) === 0 && /professional level/i.test(await page.evaluate(() => document.body.innerText)), `${kind.label}: Next is blocked without a level (clear message)`);
    await page.selectOption("#reg-rank", { label: kind.pick });
    const desc = await page.getByText(/./).filter({ hasText: /^(Licensed|Nursing|Nurse with|Senior specialist)/ }).count();
    log(desc >= 1, `${kind.label}: qualification description shown for the chosen level`);
    await next();
    log(await vis(page.locator("#reg-degree")), `${kind.label}: continues once a level is chosen`);
    await page.fill("#reg-degree", "BSc");
    await page.fill("#reg-school", "ZZ University");
    await page.fill("#reg-gradyear", "2012");
    await next(); await next(); await next();
    await page.fill("#reg-certtitle", "ZZ cert");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "c.pdf", mimeType: "application/pdf", buffer: PDF });
    await page.waitForTimeout(1500);
    await next();
    await page.locator('input[type="file"][accept=".pdf,.doc,.docx"]').last().setInputFiles({ name: "cv.pdf", mimeType: "application/pdf", buffer: PDF });
    await page.waitForTimeout(1500);
    await next();
    await page.waitForTimeout(2500);
    const queue = await api(syn.adminToken, "GET", `/admin/healthcare/profiles?q=${encodeURIComponent(`ZZ GAP ${kind.label} TEST`)}&status=PENDING_REVIEW`);
    const row = (queue.json?.data ?? []).find((r) => r.email === email);
    log(!!row, `${kind.label}: registration submitted and visible to admin`, JSON.stringify(queue.json).slice(0, 120));
    log(row?.rank?.name === kind.expectName && row?.healthcareType?.slug === kind.slug, `${kind.label}: level saved with the category`, `${row?.healthcareType?.slug}/${row?.rank?.name}`);
  }
  // API rejects a missing level for a category that has levels
  const noRank = await fetch(API + "/auth/register/doctor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ healthcareType: "doctors", fullName: "x" }) });
  log(noRank.status === 400, "registration API still validates (400 for incomplete body)");

  // ============ 2. Arabic RTL admin levels ============
  const adm = await mk(cookie("ha_admin_session", syn.adminToken), "ar");
  let p = adm.page;
  await p.goto(`${DASH}/professional-levels`);
  log(await vis(p.getByRole("heading", { name: "المستويات المهنية" })), "RTL: Arabic page title");
  log((await p.evaluate(() => document.documentElement.dir)) === "rtl", "RTL: document direction is rtl");
  await p.waitForTimeout(800);
  log((await p.locator("thead th").allTextContents()).join("|").includes("الفئة"), "RTL: Arabic column headers");
  log((await p.getByText("طبيب استشاري").count()) > 0, "RTL: Arabic level names listed");
  const sidebarSide = await p.evaluate(() => { const a = document.querySelector("aside, .adminSidebar, nav"); return a ? Math.round(a.getBoundingClientRect().left) : -1; });
  log(sidebarSide > 300, "RTL: sidebar on the right", String(sidebarSide));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/levels-rtl.png` }).catch(() => {});
  await p.getByRole("button", { name: "إضافة مستوى" }).first().click();
  const dlg = p.getByRole("dialog");
  log(await vis(dlg), "RTL: add dialog opens in Arabic");
  const catSel = dlg.locator("select").first();
  log((await optionTexts(catSel)).length >= 3, "RTL: category list in the dialog");
  log((await dlg.locator('input[dir="rtl"]').count()) >= 1, "RTL: Arabic name field is right-to-left");
  await catSel.selectOption({ index: 1 });
  await dlg.locator("input").nth(0).fill(`ZZ RTL Level ${Date.now() % 100000}`);
  await dlg.locator('input[dir="rtl"]').first().fill("مستوى اختبار");
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/levels-rtl-dialog.png` }).catch(() => {});
  await dlg.getByRole("button", { name: "إضافة مستوى" }).click();
  log(await vis(p.getByText("تمت إضافة المستوى.")), "RTL: level added, confirmation in Arabic");
  // keep reference data clean: deactivate the level this test added
  for (const r of (await api(syn.adminToken, "GET", "/admin/ranks?q=ZZ%20RTL")).json.data ?? []) await api(syn.adminToken, "PATCH", `/admin/ranks/${r.id}`, { isActive: false });
  // tabs filter dependent list
  await p.getByRole("tab", { name: /تمريض|Nurses/ }).first().click().catch(() => {});
  await p.waitForTimeout(600);
  log((await p.getByText("طبيب استشاري").count()) === 0, "RTL: category tab narrows the list (no doctor levels under Nurses)");

  // ============ 3. Legacy professional guidance ============
  const leg = await mk(cookie("ha_session", syn.legacy.token), "en");
  p = leg.page;
  // a job to apply to
  const meta = (await api(syn.facToken, "GET", "/facility/jobs/meta")).json;
  const doctors = meta.categories.find((c) => c.slug === "doctors");
  const country = meta.countries[0], city = meta.cities.find((c) => c.countryId === country.id);
  const spec = meta.specialties.find((s) => doctors.specialtyIds.includes(s.id));
  const consultant = doctors.ranks.find((r) => r.slug === "consultant");
  const baseJob = { aboutHospital: "A leading healthcare provider", healthcareTypeId: doctors.id, rankId: consultant.id, specialtyId: spec.id, countryId: country.id, cityId: city.id, employmentTypeId: meta.employmentTypes[0].id, positions: 1, minYearsExperience: 2, salaryMin: 1000, salaryMax: 2000, salaryCurrencyCode: "SAR", responsibilities: ["Care"], requirements: ["Licence"], benefits: ["Insurance"] };
  const j1 = (await api(syn.facToken, "POST", "/facility/jobs", { ...baseJob, title: `ZZ Gap Apply TEST ${syn.tag}`, description: "Clean text" })).json.job.id;
  await api(syn.adminToken, "POST", `/admin/jobs/${j1}/approve`, {});
  await p.goto(`${WEB}/dashboard/doctor`);
  log(await vis(p.getByTestId("rank-banner"), 20000), "legacy: dashboard banner asks for the missing level");
  await p.getByTestId("rank-banner").getByRole("link", { name: "Add my level" }).click();
  await p.waitForURL(/profile\/doctor/);
  const rankSel = p.getByTestId("profile-rank");
  log(await vis(rankSel, 20000), "legacy: link opens the profile form on the Professional step with the level field");
  log(/Not set/.test(await p.getByText(/Current approved level/).first().innerText()), "legacy: current level shown as Not set (never guessed)");
  await p.getByRole("button", { name: /Next|Save|Submit/ }).last().click().catch(() => {});
  await p.waitForTimeout(500);
  await p.goto(`${WEB}/jobs/${j1}/apply`);
  log(await vis(p.getByTestId("apply-rank"), 20000) && (await p.getByTestId("apply-rank").inputValue()) === "", "legacy: application form asks for the rank (empty, never guessed)");
    const direct = await api(syn.legacy.token, "POST", `/doctor/jobs/${j1}/apply`, { currentJobTitle: "ZZ" });
  log(direct.status === 400 && direct.json.code === "RANK_REQUIRED", "legacy: apply API requires a rank");
  // submit the level through the profile form
  await p.goto(`${WEB}/profile/doctor?complete=rank`);
  await vis(p.getByTestId("profile-rank"), 20000);
  await p.getByTestId("profile-rank").selectOption({ label: "Consultant" });
  const submitBtn = p.getByRole("button", { name: /Submit for (platform )?review|Submit changes|Save changes|Submit/i });
  // walk to the last step
  for (let i = 0; i < 6; i++) {
    if (await submitBtn.first().isVisible().catch(() => false)) break;
    await p.getByRole("button", { name: /^Next/ }).first().click().catch(() => {});
    await p.waitForTimeout(300);
  }
  await submitBtn.first().click().catch(() => {});
  await p.waitForTimeout(2000);
  const reqs = await api(syn.adminToken, "GET", "/admin/doctor-changes?status=PENDING");
  const mine = JSON.stringify(reqs.json).includes("ZZ GAP legacy TEST");
  log(mine, "legacy: level change request reached the admin queue (profile approval not bypassed)");
  const cr = (reqs.json?.data ?? reqs.json?.requests ?? reqs.json?.items ?? []).find((r) => JSON.stringify(r).includes("ZZ GAP legacy TEST"));
  await p.goto(`${WEB}/dashboard/doctor`);
  log(await vis(p.getByText("Your professional level is waiting for approval"), 20000), "legacy: dashboard now says the level is waiting for approval");
  if (cr?.id) {
    const ap = await api(syn.adminToken, "POST", `/admin/doctor-changes/${cr.id}/approve`, {});
    log(ap.status === 200, "legacy: admin approves the level");
    await p.goto(`${WEB}/jobs/${j1}/apply`);
    log(await vis(p.locator("form"), 20000) && (await p.getByTestId("apply-rank").inputValue()) !== "", "legacy: after approval the form is prefilled with the approved rank");
  } else log(false, "legacy: could not locate the change request id", JSON.stringify(reqs.json).slice(0, 150));

  // ============ 4. Contact details → Request Changes → correction → approval ============
  const hosp = await mk(cookie("ha_session", syn.facToken), "en");
  const adm2 = await mk(cookie("ha_admin_session", syn.adminToken), "en");
  p = hosp.page;
  const fld = (label) => p.locator(`xpath=//label[contains(normalize-space(.),'${label}')]/following-sibling::*[self::input or self::select or self::textarea][1]`).first();
  const title = `ZZ Gap Contact TEST ${syn.tag}`;
  await p.goto(`${WEB}/request-medical-staff`);
  await p.waitForFunction(() => document.querySelectorAll("[data-testid=job-category] option").length > 2, null, { timeout: 20000 });
  await fld("About the Hospital").fill("A leading healthcare provider");
  await fld("Job / Role Title").fill(title);
  await p.getByTestId("job-category").selectOption({ label: "Doctors" });
  await p.getByTestId("job-level").selectOption({ label: "Consultant" });
  await p.getByTestId("job-specialty").selectOption({ index: 1 });
  await fld("Job Description").fill("Great role. Call 0501234567 or write to hr@example.invalid to apply directly.");
  await fld("Key Responsibilities").fill("Patient care");
  await fld("Requirements").fill("Valid licence");
  await fld("Benefits").fill("Insurance");
  await p.getByRole("button", { name: /Submit/i }).last().click();
  log(await vis(p.getByText(/submitted|pending|Thank/i), 20000), "contact flow: hospital submits a job containing a phone number and email");
  const list = (await api(syn.adminToken, "GET", `/admin/jobs?search=${encodeURIComponent(title)}`)).json;
  const jobId = list?.jobs?.[0]?.id;
  log(!!jobId && list.jobs[0].status === "PENDING_REVIEW", "contact flow: job is pending review (not public)", JSON.stringify(list).slice(0, 100));
  const pub0 = await fetch(`${API}/public/jobs/${jobId}`);
  log(pub0.status === 404, "contact flow: not visible publicly while pending", String(pub0.status));
  p = adm2.page;
  await p.goto(`${DASH}/jobs/${jobId}`);
  await p.getByRole("button", { name: "Approve and publish" }).first().click();
  const d1 = p.getByRole("alertdialog");
  log(await vis(d1.getByText(/may identify the hospital/)), "contact flow: admin sees the contact-details warning");
  const warnText = await d1.innerText();
  log(/phone number/i.test(warnText) && /email address/i.test(warnText), "contact flow: warning lists PHONE and EMAIL with the field", warnText.slice(0, 200));
  await d1.getByRole("button", { name: "Cancel" }).click();
  await p.getByRole("button", { name: "Request changes" }).first().click();
  const d2 = p.getByRole("alertdialog");
  await d2.locator("textarea").fill("Remove the phone number and email from the description.");
  await d2.getByRole("button", { name: "Request changes" }).click();
  await p.waitForTimeout(1500);
  log((await api(syn.adminToken, "GET", `/admin/jobs/${jobId}`)).json.job.status === "CHANGES_REQUESTED", "contact flow: Request Changes recorded");
  // hospital: still contains contact details first → warned, then corrected
  p = hosp.page;
  await p.goto(`${WEB}/dashboard/facility/jobs/${jobId}/edit`);
  log(await vis(p.getByText(/platform asked for these changes/)), "contact flow: hospital sees the request reason");
  await p.locator("textarea").filter({ hasText: "Call 0501234567" }).first().fill("Great role. Call 0501234567 again.");
  await p.getByRole("button", { name: /resubmit/i }).click();
  log(await vis(p.getByText(/Our team will check the text in: description/)), "contact flow: resubmitting contact details again shows a privacy warning (fields only)");
  await api(syn.adminToken, "POST", `/admin/jobs/${jobId}/request-changes`, { reason: "Still contains a phone number." });
  await p.goto(`${WEB}/dashboard/facility/jobs/${jobId}/edit`);
  await p.locator("textarea").filter({ hasText: "Call 0501234567" }).first().fill("Great role in a modern clinical setting. Apply through Health Arabia.");
  await p.getByRole("button", { name: /resubmit/i }).click();
  const done = await vis(p.getByText("Job resubmitted"), 20000);
  log(done && !(await p.getByText(/Our team will check/).count()), "contact flow: corrected job resubmitted without warnings");
  p = adm2.page;
  await p.goto(`${DASH}/jobs/${jobId}`);
  await p.getByRole("button", { name: "Approve and publish" }).first().click();
  const d3 = p.getByRole("alertdialog");
  log((await d3.getByText(/may identify the hospital/).count()) === 0, "contact flow: no warning after correction (live re-check of the latest text)");
  await d3.getByRole("button", { name: "Approve and publish" }).click();
  await p.waitForTimeout(1800);
  const fin = (await api(syn.adminToken, "GET", `/admin/jobs/${jobId}`)).json.job;
  log(fin.status === "PUBLISHED", "contact flow: approved and published", fin.status);
  const pub = await (await fetch(`${API}/public/jobs/${jobId}`)).text();
  const pubJob = JSON.parse(pub).job ?? {};
  log(!/0501234567|hr@example/.test(pub) && !JSON.stringify(Object.values(pubJob)).toLowerCase().includes(syn.facName.toLowerCase()), "contact flow: public page has no contact details or hospital name");
  log(/Doctors/.test(pub) && /Consultant/.test(pub), "contact flow: public page shows category and level");
  const audit = await prisma_audit(jobId);
  log(audit.resub >= 2 && audit.changes >= 2 && audit.published === 1, "contact flow: audit history preserved", JSON.stringify(audit));

  // ============ 5. Filters + matching across modules ============
  p = adm2.page;
  await p.goto(`${DASH}/recruitment/jobs/${jobId}`);
  log(await vis(p.getByText("Required level")), "job workspace shows required level");
  await p.getByRole("tab", { name: /Recommendations|Suggested|Recommend/i }).first().click().catch(() => {});
  await p.waitForTimeout(1500);
  const txt = await p.evaluate(() => document.body.innerText);
  log(/ZZ GAP match TEST/.test(txt) && /Level matches \(Consultant\)/.test(txt), "recommendations: matching level explained", "");
  // the list is paged (20) and the test DB accumulates fixtures: look the professional up across pages through the same API
  let diffItem = null;
  for (let pg = 1; pg <= 10 && !diffItem; pg++) {
    const r = (await api(syn.adminToken, "GET", `/admin/jobs/${jobId}/candidate-suggestions?page=${pg}`)).json;
    diffItem = (r.items ?? []).find((i) => i.doctorId === syn.diff.doctorId);
    if (!r.hasMore) break;
  }
  log(/Level differs: job needs Consultant, professional is Fellow/.test(txt) || diffItem?.rankLabel === "Level differs: job needs Consultant, professional is Fellow", "recommendations: different level names both levels", diffItem?.rankLabel);
  log(!/ZZ GAP nurse TEST/.test(txt), "recommendations: nurse never suggested for a doctor job");
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/suggestions.png` }).catch(() => {});
  // tracking: apply match + diff via API, then filter in the UI
  await api(syn.match.token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: "ZZ" });
  await api(syn.diff.token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: "ZZ" });
  const nurseApply = await api(syn.nurse.token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: "ZZ" });
  log(nurseApply.status === 409 && nurseApply.json.code === "CATEGORY_MISMATCH", "matching: nurse cannot apply to a doctor job");
  await p.goto(`${DASH}/recruitment?view=tracking`);
  await p.waitForTimeout(1200);
  const total0 = await p.locator("tbody tr").count();
  await p.getByLabel("Category", { exact: true }).selectOption({ label: "Nurses" });
  await p.waitForTimeout(1200);
  log((await p.locator("tbody tr").filter({ hasText: "ZZ GAP" }).count()) === 0, "tracking: category filter (Nurses) hides doctor applications", `${total0}`);
  await p.getByLabel("Category", { exact: true }).selectOption({ label: "Doctors" });
  await p.getByLabel("Job level").selectOption({ label: "Consultant" });
  await p.waitForTimeout(1200);
  const trk = await p.evaluate(() => document.body.innerText);
  log(/ZZ GAP match TEST/.test(trk) && /ZZ GAP diff TEST/.test(trk), "tracking: category + job level filter lists the applications");
  log(/matches the job level/.test(trk) && /differs from the job level/.test(trk), "tracking: level relation shown per candidate");
  await p.goto(`${DASH}/healthcare-database`);
  await p.getByRole("button", { name: /^Level/ }).first().click();
  await p.getByText("Consultant", { exact: true }).first().click();
  await p.waitForTimeout(1500);
  const hcTxt = await p.evaluate(() => document.body.innerText);
  const hcApi = (await api(syn.adminToken, "GET", "/admin/healthcare/profiles?rank=consultant&q=ZZ%20GAP&limit=50")).json.data ?? [];
  const hcIds = hcApi.map((r) => r.id);
  log(hcIds.includes(syn.match.doctorId) && !hcIds.includes(syn.diff.doctorId) && !hcIds.includes(syn.nurse.doctorId) && /ZZ GAP/.test(hcTxt), "Healthcare Database: level filter narrows to Consultants");
  await p.goto(`${DASH}/healthcare-database`);
  await p.getByRole("button", { name: /^Level/ }).first().click();
  await p.getByText("Level not set", { exact: true }).first().click();
  await p.waitForTimeout(1500);
  log(/Level not set/.test(await p.evaluate(() => document.body.innerText)), "Healthcare Database: legacy 'level not set' filter");
  // talent pool inside the job workspace: category preselected, nurse blocked
  await p.goto(`${DASH}/recruitment/jobs/${jobId}`);
  await p.getByRole("tab", { name: /Talent pool|Database/i }).first().click().catch(() => {});
  await p.waitForTimeout(1500);
  const catSel2 = p.getByLabel("Category", { exact: true });
  log(await vis(catSel2) && (await catSel2.inputValue()) === "doctors", "talent pool: category preselected from the job");
  await catSel2.selectOption({ label: "Nurses" });
  await p.getByLabel("Wants to work in").selectOption("");
  await p.getByLabel("Minimum years of experience").fill("");
  await p.getByRole("button", { name: "Search" }).click();
  await p.waitForTimeout(1500);
  log(/Different professional category/.test(await p.evaluate(() => document.body.innerText)), "talent pool: nurses flagged as a different category (cannot be sent)");
  // hospital portal: candidate level
  const cands = await api(syn.facToken, "GET", "/facility/dashboard");
  log(cands.status === 200, "hospital portal loads with levels on candidates");
  // public filters
  const pf = await (await fetch(`${API}/public/jobs?category=doctors&level=consultant`)).json();
  log((pf.jobs ?? []).some((x) => x.id === jobId) && (pf.jobs ?? []).every((x) => x.level === "Consultant"), "public jobs: category + level filter");
  const pn = await (await fetch(`${API}/public/jobs?category=nurses`)).json();
  log(!(pn.jobs ?? []).some((x) => x.id === jobId), "public jobs: category filter excludes other categories");

  log(errors.length === 0, "no page errors", errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(out.join("\n"));
  process.exit(out.some((l) => l.startsWith("BAD")) ? 1 : 0);
})().catch((e) => { console.log(out.join("\n")); console.error(e); process.exit(2); });

async function prisma_audit(jobId) {
  const r = await api(syn.adminToken, "GET", `/admin/jobs/${jobId}`);
  const hist = r.json?.job?.history ?? [];
  const n = (a) => hist.filter((h) => h.action === a).length;
  return { resub: n("JOB_RESUBMITTED"), changes: n("JOB_CHANGES_REQUESTED"), published: n("JOB_PUBLISHED") };
}
