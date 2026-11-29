/**
 * Admin closes a case AFTER the doctor accepted the offer, in the browser (isolated stack only):
 *   1. Recruitment workspace panel -> "Close recruitment": reason mandatory, acceptance preserved.
 *   2. Job page > Candidates panel -> "Record not hired" is offered next to "Record hire" when the offer is accepted.
 * The hiring steps before the close run through the APIs. Needs a synthetic.json (recruitment-synthetic-seed.ts):
 *   WEB=http://localhost:3200 DASH=http://localhost:5274 API=http://localhost:4100/api NODE_PATH=<root>/node_modules node scripts/e2e/qa-accepted-close-ui.cjs <syn.json>
 */
const { chromium } = require("playwright");
const fs = require("fs");
const syn = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const WEB = process.env.WEB || "http://localhost:3200";
const DASH = process.env.DASH || "http://localhost:5274";
const API = process.env.API || "http://localhost:4100/api";
if (/:4000|:3000|:5173/.test(WEB + DASH + API)) { console.error("Refusing to run against the main stack."); process.exit(1); }
let pass = 0, fail = 0;
const check = (n, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + extra}`); };
const call = async (t, m, p, b) => { const r = await fetch(API + p, { method: m, headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; };
const vis = (loc, t = 15000) => loc.first().waitFor({ state: "visible", timeout: t }).then(() => true, () => false);

async function toAccepted(docToken, name) {
  await call(docToken, "POST", `/doctor/jobs/${syn.jobId}/apply`, { currentJobTitle: "SYN", yearsOfExperience: 9 });
  const find = async () => (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.doctor.fullName === name);
  let c = await find();
  await call(syn.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [c.id] });
  await call(syn.facA.token, "POST", "/facility/hire-requests", { jobId: syn.jobId, candidateIds: [c.id] });
  c = await find();
  const { itemId, releaseId } = c.hire;
  await call(syn.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/approve`, { decisionNote: "ZZ QA" });
  await call(syn.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/permissions`, { doctorIdentity: true, hospitalIdentity: true, communication: true });
  await call(syn.facA.token, "POST", `/facility/hire-requests/items/${itemId}/offer`, { note: "ZZ QA offer" });
  const acc = await call(docToken, "POST", `/doctor/offers/${itemId}/accept`, { note: "ZZ QA I accept" });
  return { itemId, id: c.id, accepted: acc.status === 200 };
}

(async () => {
  const A = await toAccepted(syn.docA.token, "SYN Doctor A");
  const B = await toAccepted(syn.docB.token, "SYN Doctor B");
  check("two cases reach 'offer accepted' (API)", A.accepted && B.accepted);

  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "ha_admin_session", value: syn.adminToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "en"); } catch {} });

  // 1. Workspace: Close recruitment
  await page.goto(`${DASH}/recruitment?job=${syn.jobId}`, { waitUntil: "networkidle" });
  await page.locator("tbody tr", { hasText: "SYN Doctor A" }).first().click();
  const panel = page.getByRole("dialog", { name: "SYN Doctor A" });
  check("panel says the candidate accepted (Record hire offered)", await vis(panel.getByRole("button", { name: "Record hire" })));
  const closeBtn = panel.getByRole("button", { name: "Close recruitment" });
  check("'Close recruitment' is available after acceptance", await vis(closeBtn) && await closeBtn.isEnabled());
  await closeBtn.click();
  const dlg = page.getByRole("alertdialog");
  await dlg.getByRole("button", { name: /Close recruitment|Close/ }).last().click();
  check("closing without a reason is refused in the screen", await vis(page.getByText("Please give a reason of at least 3 characters.")));
  const itemBefore = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.id === A.id);
  check("nothing changed after the refused attempt", itemBefore.hire?.offer?.status === "ACCEPTED" && !itemBefore.outcome);
  await dlg.locator("textarea").first().fill("ZZ QA internal: position cancelled by hospital");
  await dlg.getByRole("button", { name: /Close recruitment|Close/ }).last().click();
  check("closing with a reason succeeds", await vis(page.getByText(/Recruitment closed/)));
  const after = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.id === A.id);
  check("the doctor's acceptance is preserved on the case", after.hire?.offer?.status === "ACCEPTED", JSON.stringify(after.hire?.offer));
  const opp = JSON.stringify((await call(syn.docA.token, "GET", "/doctor/opportunities")).json);
  check("doctor still has the accepted answer, not the internal reason", /ACCEPTED/.test(opp) && !opp.includes("position cancelled"));
  const fdash = JSON.stringify((await call(syn.facA.token, "GET", "/facility/dashboard")).json);
  check("hospital never receives the internal reason", !fdash.includes("position cancelled"));

  // 2. Job page > Candidates panel
  await page.goto(`${DASH}/jobs/${syn.jobId}`, { waitUntil: "networkidle" });
  await page.locator(".jobCandidates tbody tr", { hasText: "SYN Doctor B" }).first().click();
  const p2 = page.locator(".rpPanel");
  check("job-page panel offers 'Record hire' for an accepted offer", await vis(p2.getByRole("button", { name: "Record hire" })));
  const nh = p2.getByRole("button", { name: "Close recruitment" });
  check("job-page panel also offers 'Close recruitment' for an accepted offer", await vis(nh, 3000) && await nh.isEnabled());
  await nh.click();
  const d2 = page.getByRole("alertdialog");
  await d2.getByRole("button", { name: /Close recruitment|Close/ }).last().click();
  check("reason is mandatory in the job-page panel", await vis(page.getByText("Please give a reason of at least 3 characters.")));
  await d2.locator("textarea").first().fill("ZZ QA reason B");
  await d2.getByRole("button", { name: /Close recruitment|Close/ }).last().click();
  check("closed from the job page", await vis(page.getByText(/Recruitment closed/)));
  const b2 = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.id === B.id);
  check("acceptance preserved for the second case too", b2.hire?.offer?.status === "ACCEPTED");
  check("no uncaught page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
