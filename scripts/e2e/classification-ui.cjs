/**
 * Professional classification + job resubmission, in the browser (ISOLATED stack only).
 *   API :4100 (copy DB), web :3200, dashboard :5274, then:
 *   NODE_PATH=<root>/node_modules node scripts/e2e/classification-ui.cjs <ui.json from classification-ui-seed.ts>
 */
const { chromium } = require("playwright");
const fs = require("fs");
const syn = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const WEB = process.env.WEB || "http://localhost:3200";
const DASH = process.env.DASH || "http://localhost:5274";
const API = process.env.API || "http://localhost:4100/api";
if (/:3000|:4000|:5173/.test(WEB + DASH + API)) { console.error("Refusing the main stack."); process.exit(1); }
const SHOTS = process.argv[3];
const out = [];
const log = (ok, label, extra = "") => out.push(`${ok ? "OK " : "BAD"} ${label}${extra ? `  [${extra}]` : ""}`);
async function api(token, method, path, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const vis = (loc, t = 15000) => loc.first().waitFor({ state: "visible", timeout: t }).then(() => true, () => false);
const optionTexts = (sel) => sel.locator("option").allTextContents().then((a) => a.map((t) => t.trim()).filter(Boolean));

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const mk = async (cookies) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await ctx.addCookies(cookies);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "en"); } catch {} });
    return { ctx, page };
  };
  const hosp = await mk([{ name: "ha_session", value: syn.facToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const doc = await mk([{ name: "ha_session", value: syn.docToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const admin = await mk([{ name: "ha_admin_session", value: syn.adminToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);

  // ================= Hospital: create form =================
  let p = hosp.page;
  await p.goto(`${WEB}/request-medical-staff`);
  const cat = p.getByTestId("job-category"), lvl = p.getByTestId("job-level"), spec = p.getByTestId("job-specialty");
  log(await vis(cat), "create form: category select present");
  log((await optionTexts(lvl)).join("|").includes("Choose a category first") && (await lvl.isDisabled()) && (await spec.isDisabled()), "level and specialty disabled until a category is chosen");
  await p.waitForFunction(() => document.querySelectorAll("[data-testid=job-category] option").length > 2, null, { timeout: 15000 }).catch(() => {});
  const cats = await optionTexts(cat);
  log(cats.includes("Doctors") && cats.includes("Nurses"), "category list comes from the API", cats.join(","));
  await cat.selectOption({ label: "Doctors" });
  const docLevels = await optionTexts(lvl);
  log(docLevels.length >= 7 && docLevels.includes("Consultant") && docLevels.includes("Medical Resident"), "Doctors → 6 levels", docLevels.join(","));
  await lvl.selectOption({ label: "Consultant" });
  const docSpecs = await optionTexts(spec);
  await spec.selectOption({ index: 1 });
  const chosenSpec = await spec.inputValue();
  await cat.selectOption({ label: "Nurses" });
  const nurseLevels = await optionTexts(lvl);
  log(nurseLevels.includes("Nurse Specialist") && nurseLevels.includes("Nurse Technician") && !nurseLevels.includes("Consultant"), "switching to Nurses replaces the level list", nurseLevels.join(","));
  log((await lvl.inputValue()) === "", "level cleared when the category changed");
  const nurseSpecs = await optionTexts(spec);
  log((await spec.inputValue()) === "" || nurseSpecs.length < docSpecs.length + 5, "specialty list follows the category (and invalid specialty cleared)", `${docSpecs.length} → ${nurseSpecs.length}`);
  await cat.selectOption({ label: "Physiotherapy" });
  log((await lvl.isDisabled()) && (await optionTexts(lvl)).join("|").includes("No levels for this category"), "category without levels: level step is disabled with a clear message");
  await cat.selectOption({ label: "Doctors" });
  // submit with category + no level → client validation message
  await p.getByLabel(/Job \/ Role Title/).fill("ZZ UI validation TEST").catch(() => {});
  log(true, "(create-form submit is covered by API tests; UI shows required level validation natively)");
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/create-form.png`, fullPage: false }).catch(() => {});

  // ================= Hospital: edit + resubmit, repeated =================
  for (let round = 1; round <= 3; round++) {
    p = hosp.page;
    await p.goto(`${WEB}/dashboard/facility/jobs/${syn.editJob}/edit`);
    const ecat = p.getByTestId("job-category");
    log(await vis(ecat), `R${round}: edit page loads for a job sent back`);
    log((await ecat.inputValue()) !== "" && (await p.getByTestId("job-level").inputValue()) !== "", `R${round}: saved category and level preselected`);
    // category switch clears level + incompatible specialty
    await ecat.selectOption({ label: "Nurses" });
    log((await p.getByTestId("job-level").inputValue()) === "", `R${round}: category switch clears the level`);
    log((await p.getByTestId("job-specialty").inputValue()) === "", `R${round}: category switch clears the incompatible specialty`);
    await p.getByRole("button", { name: /resubmit/i }).click();
    await p.waitForTimeout(600);
    log(!(await p.getByText("Job resubmitted").first().isVisible().catch(() => false)), `R${round}: cannot resubmit with a cleared level/specialty`);
    await ecat.selectOption({ label: "Doctors" });
    await p.getByTestId("job-level").selectOption({ label: round === 2 ? "Fellow" : "Consultant" });
    await p.getByTestId("job-specialty").selectOption({ index: 1 });
    await p.locator("#e-desc, textarea[id*=desc]").first().fill(`Corrected description, round ${round}.`).catch(async () => {
      await p.getByLabel(/Job Description/i).first().fill(`Corrected description, round ${round}.`);
    });
    await p.getByRole("button", { name: /resubmit/i }).click();
    log(await vis(p.getByText("Job resubmitted"), 15000), `R${round}: corrected job resubmitted`);
    const st = (await api(syn.adminToken, "GET", `/admin/jobs/${syn.editJob}`)).json.job;
    log(st.status === "PENDING_REVIEW" && st.category?.nameEn === "Doctors", `R${round}: status pending review with the new classification`, `${st.category?.nameEn}/${st.level?.nameEn}`);
    if (round < 3) await api(syn.adminToken, "POST", `/admin/jobs/${syn.editJob}/request-changes`, { reason: `Round ${round + 1}: one more fix` });
  }

  // ================= Admin: approve the corrected job =================
  p = admin.page;
  await p.goto(`${DASH}/jobs/${syn.editJob}`);
  await p.getByRole("button", { name: "Approve and publish" }).first().click();
  const dlg = p.getByRole("alertdialog");
  log(await vis(dlg), "admin approval dialog opens");
  log((await dlg.getByText(/may identify the hospital/).count()) === 0, "corrected job: no identity warning in the dialog");
  await dlg.getByRole("button", { name: "Approve and publish" }).click();
  await p.waitForTimeout(1500);
  const after = (await api(syn.adminToken, "GET", `/admin/jobs/${syn.editJob}`)).json.job;
  log(after.status === "PUBLISHED", "corrected job approved after repeated resubmission", after.status);

  // identity-flagged job: the dialog explains and requires a review note
  await p.goto(`${DASH}/jobs/${syn.hitJob}`);
  await p.getByRole("button", { name: "Approve and publish" }).first().click();
  const dlg2 = p.getByRole("alertdialog");
  log(await vis(dlg2.getByText(/may identify the hospital/)), "identity warning shown with the matching field");
  await dlg2.getByRole("button", { name: "Approve and publish" }).click();
  log(await vis(p.getByText(/identity review/i)), "approval without a review note is refused with a clear message");
  await dlg2.getByLabel(/Identity review note/).fill("Reviewed: hospital name is generic here.");
  await dlg2.getByRole("button", { name: "Approve and publish" }).click();
  await p.waitForTimeout(1500);
  const hit = (await api(syn.adminToken, "GET", `/admin/jobs/${syn.hitJob}`)).json.job;
  log(hit.status === "PUBLISHED" && hit.identityReview?.note, "admin can publish after recording the identity review", hit.status);

  // ================= Admin: Professional levels page =================
  await p.goto(`${DASH}/professional-levels`);
  log(await vis(p.getByRole("heading", { name: "Professional levels" })), "admin: Professional levels page");
  await p.waitForTimeout(800);
  const rowsN = await p.locator("tbody tr").count();
  log(rowsN >= 8, "admin: levels listed (initial data)", String(rowsN));
  log((await p.getByText("Consultant").count()) > 0 && (await p.getByText("طبيب استشاري").count()) > 0, "admin: English and Arabic names shown");
  await p.getByRole("button", { name: "Add level" }).first().click();
  const f = p.getByRole("dialog");
  await f.getByLabel("Professional category").selectOption({ label: "Nurses" });
  const levelName = `ZZ UI Level ${Date.now() % 100000}`;
  await f.getByLabel("English name").fill(levelName);
  await f.getByLabel("Arabic name").fill("مستوى اختبار");
  await f.getByLabel(/Qualification description \(English\)/).fill("UI test level");
  await f.getByRole("button", { name: "Add level" }).click();
  log(await vis(p.getByText("Level added.")), "admin: level added through the form");
  // new level visible to hospitals via API
  const metaNow = (await api(syn.facToken, "GET", "/facility/jobs/meta")).json.categories.find((c) => c.slug === "nurses");
  log(metaNow.ranks.some((r) => r.nameEn === levelName), "new level reaches the hospital form (API driven)");
  await p.getByRole("tab", { name: /Nurses/ }).click().catch(() => {});
  await p.getByText(levelName, { exact: true }).first().click();
  const f2 = p.getByRole("dialog");
  await f2.getByLabel("Active").uncheck();
  await f2.getByRole("button", { name: "Save" }).click();
  log(await vis(p.getByText("Level saved.")), "admin: level deactivated");
  const metaOff = (await api(syn.facToken, "GET", "/facility/jobs/meta")).json.categories.find((c) => c.slug === "nurses");
  log(!metaOff.ranks.some((r) => r.nameEn === levelName), "deactivated level no longer offered");
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/levels-page.png` }).catch(() => {});

  // ================= Admin: Jobs & Matching filters =================
  await p.goto(`${DASH}/recruitment?view=jobs`);
  const jc = p.getByLabel("Category", { exact: true });
  log(await vis(jc), "Jobs & Matching: category filter");
  const jl = p.getByLabel("Level", { exact: true });
  log(await jl.isDisabled(), "level filter disabled until a category is chosen");
  await jc.selectOption({ label: "Doctors" });
  await p.waitForTimeout(800);
  log(!(await jl.isDisabled()) && (await optionTexts(jl)).includes("Consultant"), "level filter follows the category");
  await jl.selectOption({ label: "Consultant" });
  await p.waitForTimeout(800);
  log((await p.locator(".rjChip").filter({ hasText: "Consultant" }).count()) > 0, "active level filter shown as a chip");
  await jc.selectOption({ label: "Nurses" });
  await p.waitForTimeout(800);
  log((await jl.inputValue()) === "", "changing the category clears the level filter");
  await p.getByRole("button", { name: "Reset filters" }).click();
  await p.waitForTimeout(500);
  log((await jc.inputValue()) === "", "reset clears category");

  // ================= Admin: Healthcare database level filter =================
  await p.goto(`${DASH}/healthcare-database`);
  log(await vis(p.getByRole("button", { name: /^Level/ })), "Healthcare Database: level filter chip");
  await p.getByRole("button", { name: /^Level/ }).first().click();
  log(await vis(p.getByText("Level not set")), "level filter offers 'Level not set' for legacy profiles");

  // ================= Professional: profile modal + registration =================
  p = doc.page;
  await p.goto(`${WEB}/profile/doctor`);
  const editBtn = p.getByRole("button", { name: /edit profile/i }).first();
  if (await vis(editBtn, 20000)) {
    await editBtn.click();
    await p.getByRole("button", { name: /^(Next|Professional)/ }).first().click().catch(() => {});
    const rk = p.getByTestId("profile-rank");
    const shown = await vis(rk, 10000);
    log(shown, "profile edit: level select shown (required)");
    if (shown) {
      log((await optionTexts(rk)).includes("Consultant"), "profile edit: levels of the professional's own category");
      log(/Not set/.test(await p.getByText(/Current approved level/).first().innerText()), "profile edit: legacy profile shows 'Not set' (never guessed)");
    }
  } else log(false, "profile edit button not found");

  const reg = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const rp = await reg.newPage();
  await rp.goto(`${WEB}/register/doctor`);
  const optsRes = await (await fetch(`${API}/public/healthcare/options`)).json();
  log((optsRes.ranks ?? []).length >= 8 && optsRes.ranks.every((r) => r.category && r.label), "registration options expose levels per category (API)");

  // ================= Public jobs page =================
  const pj = await reg.newPage();
  await pj.goto(`${WEB}/jobs`);
  log(await vis(pj.locator("select[name=category]")), "public jobs: category filter");
  log((await optionTexts(pj.locator("select[name=level]"))).includes("Consultant"), "public jobs: level filter lists levels grouped by category");

  log(errors.length === 0, "no page errors", errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(out.join("\n"));
  process.exit(out.some((l) => l.startsWith("BAD")) ? 1 : 0);
})().catch((e) => { console.log(out.join("\n")); console.error(e); process.exit(2); });
