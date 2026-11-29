/**
 * Recruitment V2 admin workspace, end to end in the browser (prepared; run only on an ISOLATED stack).
 *   Isolated API (test copy of the DB) + dashboard with VITE_API_URL pointing at it, then:
 *   DASH=http://localhost:5174 API=http://localhost:4100/api NODE_PATH=<root>/node_modules  *     node scripts/e2e/recruitment-workspace.cjs <synthetic.json> [screenshotDir]
 * synthetic.json: { jobId, adminToken, facA:{token,name}, facB:{token}, docA:{token}, docB:{token} } created on the copy.
 * Covers: four stages, sidebar, table columns, panel review/send, privacy switches (doctor, hospital, chat),
 * documents, offer accepted + record hire (archived), warning before withdrawing a pending offer, stage filter,
 * job-page reuse, Arabic RTL with approved stage names.
 */
const { chromium } = require("playwright");
const fs = require("fs");
const syn = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const SHOTS = process.argv[3];
const DASH = process.env.DASH || "http://localhost:5174";
const API = process.env.API || "http://localhost:4100/api";
if (/:4000|:5173/.test(DASH + API)) { console.error("Refusing to run against the main stack (:4000/:5173)."); process.exit(1); }
const out = [];
const log = (ok, label, extra = "") => out.push(`${ok ? "OK " : "BAD"} ${label}${extra ? `  [${extra}]` : ""}`);
async function call(token, method, path, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const vis = (loc, t = 10000) => loc.first().waitFor({ state: "visible", timeout: t }).then(() => true, () => false);

(async () => {
  // doctor A and B apply (API)
  const apA = await call(syn.docA.token, "POST", `/doctor/jobs/${syn.jobId}/apply`, { currentJobTitle: "SYN", yearsOfExperience: 9 });
  const apB = await call(syn.docB.token, "POST", `/doctor/jobs/${syn.jobId}/apply`, { currentJobTitle: "SYN", yearsOfExperience: 9 });
  log(apA.status === 201 && apB.status === 201, "two synthetic doctors applied");

  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "ha_admin_session", value: syn.adminToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "en"); } catch {} });

  // Workspace
  await page.goto(`${DASH}/recruitment?job=${syn.jobId}`);
  const stages = page.getByRole("navigation", { name: "Recruitment stages" });
  log(await vis(stages), "workspace: stage cards");
  log((await stages.getByRole("button").count()) === 4, "exactly four stages");
  log(await vis(page.locator(".adminSidebar, nav").getByText("Recruitment", { exact: true })), "sidebar: Recruitment entry");
  log((await page.getByRole("link", { name: "Hire requests" }).count()) === 0 && (await page.getByRole("link", { name: "Hiring workspace" }).count()) === 0, "sidebar: Hiring desk / Hire requests hidden");
  const rowA = page.locator("tbody tr", { hasText: "SYN Doctor A" });
  log(await vis(rowA), "table lists the synthetic applicant");
  for (const h of ["Candidate", "Job and hospital", "Stage", "Privacy", "Offer", "Latest activity", "Next step"]) log(await vis(page.getByRole("columnheader", { name: h })), `column ${h}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rw-list-en.png` });

  // Panel: review -> send
  await rowA.click();
  const panel = page.getByRole("dialog", { name: "SYN Doctor A" });
  log(await vis(panel.getByText("Review this candidate")), "panel: next step review");
  log(await vis(panel.getByText("Applicant", { exact: true })), "panel: source visible to admin");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rw-panel-review.png` });
  await panel.getByRole("button", { name: "Send to hospital" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Send to hospital" }).click();
  log(await vis(panel.getByText("With the hospital. Waiting for its decision.")), "after send: waiting for the hospital");
  await panel.getByRole("button", { name: "Close" }).first().click();

  // Hospital interested (API)
  const candA = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.doctor.fullName === "SYN Doctor A");
  log((await call(syn.facA.token, "POST", "/facility/hire-requests", { jobId: syn.jobId, candidateIds: [candA.id] })).status === 201, "hospital interested (API)");

  // Reveal doctor -> hospital -> communication from the panel
  await page.reload();
  await page.locator("tbody tr", { hasText: "SYN Doctor A" }).click();
  log(await vis(panel.getByText("The hospital is interested")), "panel: decide disclosure");
  await panel.getByRole("button", { name: "Reveal doctor to hospital" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
  log(await vis(panel.getByText("Reveal the hospital to the doctor")), "next: reveal hospital");
  log((await panel.getByRole("switch", { name: "Reveal doctor identity to hospital" }).getAttribute("aria-checked")) === "true", "doctor switch on");
  log(await vis(panel.getByText("Profile CV")) && await vis(panel.getByText("Professional certificates")), "documents: CV + certificates");
  await panel.getByRole("button", { name: "Reveal hospital to doctor" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
  log(await vis(panel.getByText("Waiting for the hospital to make an offer.")), "next: waiting for the hospital's offer");
  const comm = panel.getByRole("switch", { name: "Enable communication" });
  log(!(await comm.isDisabled()), "communication switch enabled once both identities are on");
  await comm.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
  log(await vis(panel.getByRole("button", { name: "Open conversation" })), "communication on: conversation available");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rw-panel-privacy.png` });
  await panel.getByRole("button", { name: "Close" }).first().click();

  // Offer (hospital) + accept (doctor) via API, then record hire in the UI
  const detail = (await call(syn.adminToken, "GET", `/admin/candidates/${candA.id}`)).json.candidate;
  log((await call(syn.facA.token, "POST", `/facility/hire-requests/items/${detail.hire.itemId}/offer`, { note: "Start in January" })).status === 201, "hospital offer (API)");
  log((await call(syn.docA.token, "POST", `/doctor/offers/${detail.hire.itemId}/accept`)).status === 200, "doctor accepts (API)");
  await page.reload();
  await page.locator("tbody tr", { hasText: "SYN Doctor A" }).click();
  log(await vis(panel.getByText("Candidate accepted").first()), "panel: offer accepted shown");
  log((await panel.getByRole("button", { name: /accept|decline/i }).count()) === 0, "no accept/decline buttons for the admin");
  await panel.locator(".cpNextActions").getByRole("button", { name: "Record hire" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Record hire" }).click();
  log(await vis(panel.getByText("This case is completed and archived")), "hire recorded: archived");
  log(await panel.getByRole("switch", { name: "Reveal doctor identity to hospital" }).isDisabled(), "completed: switches disabled");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rw-panel-completed.png` });
  await panel.getByRole("button", { name: "Close" }).first().click();

  // Doctor B: offer pending, then hide doctor -> explicit warning and withdrawal
  const candB = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.doctor.fullName === "SYN Doctor B");
  await call(syn.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [candB.id] });
  await call(syn.facA.token, "POST", "/facility/hire-requests", { jobId: syn.jobId, candidateIds: [candB.id] });
  const dB = (await call(syn.adminToken, "GET", `/admin/candidates/${candB.id}`)).json.candidate;
  await call(syn.adminToken, "POST", `/admin/hire-requests/releases/${dB.hire.disclosure.id}/permissions`, { doctorIdentity: true, hospitalIdentity: true });
  await call(syn.facA.token, "POST", `/facility/hire-requests/items/${dB.hire.itemId}/offer`, { note: "Offer B" });
  await page.reload();
  await page.locator("tbody tr", { hasText: "SYN Doctor B" }).click();
  const panelB = page.getByRole("dialog", { name: "SYN Doctor B" });
  await panelB.getByRole("switch", { name: "Reveal doctor identity to hospital" }).click();
  const dlg = page.getByRole("alertdialog");
  log(await vis(dlg.getByText("The pending employment offer will be withdrawn")), "warning before withdrawing a pending offer");
  await dlg.getByRole("button", { name: "Hide and withdraw offer" }).click();
  log(await vis(page.getByText("The pending offer was withdrawn")), "success notice: offer withdrawn");
  log(await vis(panelB.getByText("Offer withdrawn").first()), "panel shows offer withdrawn; case open");
  await panelB.getByRole("button", { name: "Close" }).first().click();

  // Stage filter
  await page.getByRole("navigation", { name: "Recruitment stages" }).getByRole("button", { name: /Completed/ }).click();
  await page.waitForURL(/stage=COMPLETED/);
  log(await vis(page.locator("tbody tr", { hasText: "SYN Doctor A" })), "stage filter COMPLETED shows the hired case");

  // Job page Candidates tab reuses the same components
  await page.goto(`${DASH}/jobs/${syn.jobId}`);
  log(await vis(page.getByRole("navigation", { name: "Recruitment stages" })), "job page: same four stages");
  log(await vis(page.getByRole("tab", { name: /Database matches/ })) && await vis(page.getByRole("tab", { name: /Find in database/ })), "job page: applicants / database matches / find");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rw-job-tab.png` });

  // Arabic + RTL
  await page.evaluate(() => localStorage.setItem("ha_admin_lang", "ar"));
  const pageAr = await ctx.newPage();
  await pageAr.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "ar"); } catch {} });
  await pageAr.goto(`${DASH}/recruitment?job=${syn.jobId}`);
  await vis(pageAr.locator(".rwStages"));
  log((await pageAr.locator("html").getAttribute("dir")) === "rtl", "Arabic: RTL");
  log(await vis(pageAr.getByText("الترشيح")) && await vis(pageAr.getByText("المكتملة")), "Arabic: approved stage names");
  log(await vis(pageAr.getByText("إدارة التوظيف").first()), "Arabic: إدارة التوظيف");
  log(!(await pageAr.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), "Arabic: no horizontal overflow");
  if (SHOTS) await pageAr.screenshot({ path: `${SHOTS}/rw-list-ar.png` });
  await pageAr.locator("tbody tr").first().click();
  await pageAr.waitForTimeout(800);
  if (SHOTS) await pageAr.screenshot({ path: `${SHOTS}/rw-panel-ar.png` });

  log(errors.length === 0, "no page errors", errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(out.join("\n"));
  console.log(`\n${out.filter((x) => x.startsWith("OK")).length} ok, ${out.filter((x) => x.startsWith("BAD")).length} bad`);
})().catch((e) => { console.log(out.join("\n")); console.error(e.message.split("\n")[0]); process.exit(1); });
