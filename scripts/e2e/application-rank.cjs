/**
 * Application form → Professional Rank (ISOLATED stack only: API :4100 copy DB, web :3200, dashboard :5274).
 *   NODE_PATH=<root>/node_modules node scripts/e2e/application-rank.cjs <gaps.json from classification-gaps-seed.ts>
 */
const { chromium } = require("playwright");
const fs = require("fs");
const syn = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const WEB = "http://localhost:3200", DASH = "http://localhost:5274", API = "http://localhost:4100/api";
const out = [];
const log = (ok, label, extra = "") => out.push(`${ok ? "OK " : "BAD"} ${label}${ok ? "" : extra ? `  [${extra}]` : ""}`);
async function api(token, method, path, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const vis = (loc, t = 20000) => loc.first().waitFor({ state: "visible", timeout: t }).then(() => true, () => false);
const optionTexts = (sel) => sel.locator("option").allTextContents().then((a) => a.map((t) => t.trim()).filter(Boolean));
const cookie = (name, value) => [{ name, value, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }];

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const mk = async (cookies) => { const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 } }); await ctx.addCookies(cookies); const page = await ctx.newPage(); page.on("pageerror", (e) => errors.push(e.message)); await page.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "en"); } catch {} }); return page; };

  // two published jobs: doctor (Consultant) and nurse (Nurse Specialist)
  const meta = (await api(syn.facToken, "GET", "/facility/jobs/meta")).json;
  const doctors = meta.categories.find((c) => c.slug === "doctors"), nurses = meta.categories.find((c) => c.slug === "nurses");
  const country = meta.countries[0], city = meta.cities.find((c) => c.countryId === country.id);
  const base = { aboutHospital: "A leading healthcare provider", countryId: country.id, cityId: city.id, employmentTypeId: meta.employmentTypes[0].id, positions: 1, minYearsExperience: 2, salaryMin: 1000, salaryMax: 2000, salaryCurrencyCode: "SAR", responsibilities: ["Care"], requirements: ["Licence"], benefits: ["Insurance"], description: "Clean text" };
  const publish = async (cat, rankSlug, title) => {
    const spec = meta.specialties.find((s) => cat.specialtyIds.includes(s.id));
    const r = await api(syn.facToken, "POST", "/facility/jobs", { ...base, title, healthcareTypeId: cat.id, rankId: cat.ranks.find((x) => x.slug === rankSlug).id, specialtyId: spec.id });
    await api(syn.adminToken, "POST", `/admin/jobs/${r.json.job.id}/approve`, {});
    return r.json.job.id;
  };
  const docJob = await publish(doctors, "consultant", `ZZ AppRank Doctor TEST ${syn.tag}`);
  const nurseJob = await publish(nurses, "nurse-specialist", `ZZ AppRank Nurse TEST ${syn.tag}`);
  const docRank = (slug) => doctors.ranks.find((r) => r.slug === slug).id;

  // ============ A. approved rank: prefilled, persisted ============
  let p = await mk(cookie("ha_session", syn.match.token));
  await p.goto(`${WEB}/jobs/${docJob}/apply`);
  const rank = p.getByTestId("apply-rank");
  log(await vis(rank), "form: Professional Rank dropdown is in Clinical & Professional Credentials");
  log((await p.getByTestId("apply-category").inputValue()) === "Doctors", "form: professional category shown (read-only)");
  log((await p.getByTestId("apply-category").getAttribute("readonly")) !== null, "form: category is read-only");
  const opts = await optionTexts(rank);
  log(opts.length === 7 && opts.includes("Consultant") && opts.includes("General Practitioner (GP)"), "form: category-specific rank options from the API", opts.join(","));
  log((await rank.inputValue()) === docRank("consultant"), "form: rank prefilled from the approved profile");
  log(/Consultant/.test(await p.getByTestId("apply-job-level").innerText()), "form: rank required by the job is displayed");
  log((await p.getByTestId("apply-rank-change").count()) === 0, "form: no approval notice when the approved rank is kept");
  await fillAndSubmit(p, true);
  const appM = await findCandidate(syn.match.doctorId, docJob);
  const subM = await prismaApp(appM.applicationId);
  log(subM?.rankId === docRank("consultant"), "persisted: application stores the chosen rank", String(subM?.rankId));
  const pend0 = await api(syn.adminToken, "GET", "/admin/doctor-changes?status=PENDING");
  log(!JSON.stringify(pend0.json).includes("ZZ GAP match TEST"), "same rank: no profile change request");
  const detail = (await api(syn.adminToken, "GET", `/admin/applications/${appM.applicationId}`)).json;
  const cls = detail.application?.classification ?? detail.classification;
  log(cls?.professionalLevel === "Consultant" && cls?.jobLevel === "Consultant" && cls?.levelPending === false && cls?.levelMatch?.status === "MATCH", "admin application API: category, job rank, chosen rank, MATCH", JSON.stringify(cls));

  // ============ B. changed rank → existing approval ============
  p = await mk(cookie("ha_session", syn.diff.token));
  await p.goto(`${WEB}/jobs/${docJob}/apply`);
  await vis(p.getByTestId("apply-rank"));
  log((await p.getByTestId("apply-rank").inputValue()) === docRank("fellow"), "changed: prefilled with the approved rank (Fellow)");
  await p.getByTestId("apply-rank").selectOption({ label: "Consultant" });
  log(await vis(p.getByTestId("apply-rank-change"), 3000), "changed: notice explains the new rank needs platform approval");
  await fillAndSubmit(p, true);
  const appD = await findCandidate(syn.diff.doctorId, docJob);
  log((await prismaApp(appD.applicationId))?.rankId === docRank("consultant"), "changed: application keeps the chosen rank");
  const profD = await prismaProfile(syn.diff.doctorId);
  log(profD.rankId === docRank("fellow"), "changed: profile rank NOT changed by the application (approval required)");
  const pend = await api(syn.adminToken, "GET", "/admin/doctor-changes?status=PENDING");
  const crList = pend.json?.data ?? pend.json?.requests ?? pend.json?.items ?? [];
  const cr = crList.find((r) => JSON.stringify(r).includes("ZZ GAP diff TEST"));
  log(!!cr, "changed: a pending profile change request (existing approval path) was opened");
  const cdet = (await api(syn.adminToken, "GET", `/admin/candidates/${appD.id}`)).json.candidate;
  log(cdet?.classification?.professionalLevel === "Consultant" && cdet?.classification?.levelPending === true && cdet?.classification?.approvedLevel === "Fellow", "admin candidate view: chosen rank flagged pending, approved rank Fellow", JSON.stringify(cdet?.classification));
  const ap = await mk(cookie("ha_admin_session", syn.adminToken));
  await ap.goto(`${DASH}/applications/${appD.applicationId}`);
  log(await vis(ap.getByText("pending approval; approved rank: Fellow", { exact: false })), "admin review page shows the pending rank");
  await ap.goto(`${DASH}/recruitment?view=tracking`);
  await ap.waitForTimeout(1500);
  log(/pending approval/.test(await ap.evaluate(() => document.body.innerText)), "tracking shows the pending rank");
  // hospital sees only the verified rank
  await api(syn.adminToken, "POST", `/admin/candidates/${appD.id}/forward`, {}).catch(() => null);
  const dash = (await api(syn.facToken, "GET", "/facility/dashboard")).json;
  const hv = JSON.stringify(dash).includes(appD.candidateCode) ? JSON.stringify(dash) : "";
  log(!hv || !/Consultant/.test(hv.slice(hv.indexOf(appD.candidateCode), hv.indexOf(appD.candidateCode) + 400)), "hospital view: unverified rank is not shown as verified");
  if (cr?.id) {
    log((await api(syn.adminToken, "POST", `/admin/doctor-changes/${cr.id}/approve`, {})).status === 200, "admin approves the rank change");
    log((await prismaProfile(syn.diff.doctorId)).rankId === docRank("consultant"), "approved: profile rank updated");
    const c2 = (await api(syn.adminToken, "GET", `/admin/candidates/${appD.id}`)).json.candidate;
    log(c2.classification.levelPending === false && c2.classification.levelMatch.status === "MATCH", "approved: no longer pending, matches the job");
  }

  // ============ C. legacy professional (no rank) ============
  p = await mk(cookie("ha_session", syn.legacy.token));
  await p.goto(`${WEB}/jobs/${docJob}/apply`);
  await vis(p.getByTestId("apply-rank"));
  log((await p.getByTestId("apply-rank").inputValue()) === "", "legacy: rank empty (never guessed)");
  log((await p.getByTestId("apply-gate").count()) === 0, "legacy: the form opens (no dead-end gate)");
  const noRank = await api(syn.legacy.token, "POST", `/doctor/jobs/${docJob}/apply`, { currentJobTitle: "ZZ" });
  log(noRank.status === 400 && noRank.json.code === "RANK_REQUIRED" && noRank.json.field === "rankId", "legacy: backend requires a rank", JSON.stringify(noRank.json));
  const wrongRank = await api(syn.legacy.token, "POST", `/doctor/jobs/${docJob}/apply`, { currentJobTitle: "ZZ", rankId: nurses.ranks[0].id });
  log(wrongRank.status === 400 && wrongRank.json.code === "RANK_CATEGORY_MISMATCH", "legacy: backend rejects a rank of another category");
  await p.getByTestId("apply-rank").evaluate((el) => el.removeAttribute("required"));
  await fillAndSubmit(p, false);
  log(await vis(p.getByText("Please choose your professional rank."), 5000), "legacy: frontend blocks submit without a rank");
  await p.getByTestId("apply-rank").selectOption({ label: "Fellow" });
  await fillAndSubmit(p, true);
  const appL = await findCandidate(syn.legacy.doctorId, docJob);
  log((await prismaApp(appL.applicationId))?.rankId === docRank("fellow") && (await prismaProfile(syn.legacy.doctorId)).rankId === null, "legacy: rank saved on the application, profile still unapproved");
  const pend2 = JSON.stringify((await api(syn.adminToken, "GET", "/admin/doctor-changes?status=PENDING")).json);
  log(pend2.includes("ZZ GAP legacy TEST"), "legacy: rank change request sent for approval");

  // ============ D. nurse: own category options ============
  p = await mk(cookie("ha_session", syn.nurse.token));
  await p.goto(`${WEB}/jobs/${nurseJob}/apply`);
  await vis(p.getByTestId("apply-rank"));
  const nopts = await optionTexts(p.getByTestId("apply-rank"));
  log((await p.getByTestId("apply-category").inputValue()) === "Nurses" && nopts.includes("Nurse Specialist") && !nopts.includes("Consultant"), "nurse: category Nurses, only nurse ranks", nopts.join(","));
  const cross = await api(syn.nurse.token, "POST", `/doctor/jobs/${docJob}/apply`, { currentJobTitle: "ZZ", rankId: nurses.ranks[0].id });
  log(cross.status === 409 && cross.json.code === "CATEGORY_MISMATCH", "nurse: cannot apply to a doctor job");

  // ============ E. matching/filters use the chosen rank ============
  const trk = await api(syn.adminToken, "GET", `/admin/recruitment?categoryId=${doctors.id}&rankId=${docRank("consultant")}`);
  const items = trk.json?.items ?? [];
  const l = items.find((i) => i.doctor.id === syn.legacy.doctorId);
  log(l?.doctor.level === "Fellow" && l?.doctor.levelPending === true && l?.rankMatch.status === "DIFFERENT", "tracking: chosen (pending) rank drives the match explanation", JSON.stringify(l?.rankMatch));

  log(errors.length === 0, "no page errors", errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(out.join("\n"));
  process.exit(out.some((x) => x.startsWith("BAD")) ? 1 : 0);

  async function fillAndSubmit(page, expectSuccess) {
    // required fields beyond the rank have prefilled defaults; add what the form needs
    const cv = page.locator('input[type="file"]');
    if ((await cv.count()) && !(await page.getByText(/\.pdf/).count())) { /* optional */ }
    for (const el of await page.locator('input[required][type="text"]').all()) if (!(await el.inputValue())) await el.fill("ZZ Specialist");
    const terms = page.locator('input[type="checkbox"]').last();
    if (!(await terms.isChecked())) await terms.check();
    await page.getByRole("button", { name: /Submit Application|Submit/i }).last().click();
    if (expectSuccess) await vis(page.getByText(/Candidate ID|application was sent/i), 20000);
    else await page.waitForTimeout(800);
  }
  async function findCandidate(doctorId, jobId) {
    const r = await api(syn.adminToken, "GET", `/admin/recruitment?jobId=${jobId}&limit=50`);
    const c = (r.json.items ?? []).find((i) => i.doctor.id === doctorId);
    return { id: c?.id, applicationId: c?.applicationId, candidateCode: c?.candidateCode };
  }
})().catch((e) => { console.log(out.join("\n")); console.error(e); process.exit(2); });

// stored values are read with prisma (the admin APIs would hide them)
function dbread(kind, id) {
  const { execFileSync } = require("child_process");
  const res = execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["tsx", "../../scripts/e2e/_dbread.ts", kind, id], { cwd: "d:/eslam/health-arabia/apps/api", env: process.env, shell: true }).toString();
  const lines = res.trim().split(String.fromCharCode(10));
  return JSON.parse(lines[lines.length - 1]);
}
async function prismaApp(id) { return dbread("submission", id); }
async function prismaProfile(id) { return dbread("profile", id); }
