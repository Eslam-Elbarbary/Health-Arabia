/**
 * Doctor + hospital UI flow in the browser (isolated stack only): interest -> disclosure (admin API) -> documents/profile ->
 * chat both ways -> offer -> accept -> hire -> completed, with privacy and notification checks at each step.
 * The admin steps run through the admin API (the admin screens are covered by recruitment-workspace.cjs).
 *   node ../seed: cd apps/api && DATABASE_URL=<scratch> API_BASE=http://localhost:4100/api npx tsx ../../scripts/e2e/recruitment-synthetic-seed.ts <syn.json>
 *   WEB=http://localhost:3200 API=http://localhost:4100/api NODE_PATH=<root>/node_modules node scripts/e2e/qa-flow-ui.cjs <syn.json> [shotsDir]
 */
const { chromium } = require("playwright");
const fs = require("fs");
const syn = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const SHOTS = process.argv[3];
const WEB = process.env.WEB || "http://localhost:3200";
const API = process.env.API || "http://localhost:4100/api";
if (/:4000|:3000|:5173/.test(WEB + API)) { console.error("Refusing to run against the main stack."); process.exit(1); }
let pass = 0, fail = 0;
const check = (n, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + extra}`); };
const call = async (t, m, p, b) => { const r = await fetch(API + p, { method: m, headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; };
const vis = (loc, t = 15000) => loc.first().waitFor({ state: "visible", timeout: t }).then(() => true, () => false);
const text = (page) => page.evaluate(() => document.body.innerText);

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const mk = async (token, w = 1440) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: 1000 } });
    await ctx.addCookies([{ name: "ha_session", value: token, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource|404|401|403|409/.test(m.text()) && errors.push(m.text()));
    return { page, errors };
  };
  const fac = await mk(syn.facA.token);
  const doc = await mk(syn.docA.token);
  const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` }).catch(() => {});

  // 1. Doctor applies, admin sends to hospital (API)
  const ap = await call(syn.docA.token, "POST", `/doctor/jobs/${syn.jobId}/apply`, { currentJobTitle: "SYN", yearsOfExperience: 9 });
  check("doctor applies", ap.status === 201 || ap.status === 409, String(ap.status));
  const cand = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.doctor.fullName === "SYN Doctor A");
  const itemsBefore = cand.status;
  await call(syn.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [cand.id] });

  // 2. Doctor sees the opportunity, hospital hidden
  await doc.page.goto(WEB + "/dashboard/doctor", { waitUntil: "networkidle" });
  let dtext = await text(doc.page);
  check("doctor dashboard shows the opportunity", /ZZ P9 Job Cardiologist/.test(dtext));
  check("doctor cannot see the hospital name before it is shared", !/ZZ P9 Hospital/.test(dtext));

  // 3. Hospital: anonymous candidate, mark Interested (UI)
  await fac.page.goto(WEB + "/dashboard/facility/candidates", { waitUntil: "networkidle" });
  let ftext = await text(fac.page);
  check("hospital sees an anonymous candidate code", /CAND-[A-Z0-9]+/.test(ftext));
  check("hospital cannot see the doctor's name or source", !/SYN Doctor A/.test(ftext) && !/Applied|Recommended|APPLIED|RECOMMENDED/.test(ftext));
  await fac.page.getByRole("button", { name: "Interested" }).first().click();
  const confirm = fac.page.getByRole("dialog").or(fac.page.getByRole("alertdialog"));
  if (await vis(confirm, 3000)) await confirm.getByRole("button", { name: /confirm|yes|send|interested/i }).last().click();
  await fac.page.waitForTimeout(1500);
  const items = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.id === cand.id);
  check("hospital Interested creates the request (admin sees it)", items?.status === "SELECTED" && !!items?.hire?.itemId, JSON.stringify(items?.status));

  // 4. Admin discloses + shares both identities + opens chat (API)
  const full = (await call(syn.adminToken, "GET", `/admin/recruitment?jobId=${syn.jobId}`)).json.items.find((i) => i.id === cand.id);
  const itemId = full.hire?.itemId;
  const releaseId = full.hire?.releaseId;
  check("admin found the release to approve", !!releaseId && !!itemId, JSON.stringify(full.hire));
  if (releaseId) {
    check("admin discloses", (await call(syn.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/approve`, { decisionNote: "ZZ QA UI" })).status === 200);
    check("admin shares both identities + opens chat", (await call(syn.adminToken, "POST", `/admin/hire-requests/releases/${releaseId}/permissions`, { doctorIdentity: true, hospitalIdentity: true, communication: true })).status === 200);
  }

  // 5. Hospital sees the profile + documents; chat both ways (UI)
  await fac.page.goto(WEB + "/dashboard/facility/candidates", { waitUntil: "networkidle" });
  await fac.page.getByText("Discussion").first().click().catch(() => {});
  await fac.page.waitForTimeout(800);
  check("hospital row is Ready for an offer", /Ready for an offer/.test(await text(fac.page)));
  await fac.page.getByRole("button", { name: "View profile" }).first().click();
  check("hospital profile shows the doctor name after disclosure", await vis(fac.page.getByText("SYN Doctor A")));
  check("hospital profile has the CV and documents section", await vis(fac.page.getByText("CV and documents")));
  await fac.page.keyboard.press("Escape");
  await shot(fac.page, "flow-hospital-discussion");
  const openChat = fac.page.getByRole("button", { name: "Chat", exact: true }).first();
  check("hospital has a Chat button", await vis(openChat));
  await openChat.click();
  const box = fac.page.locator("textarea, input[type=text]").last();
  const msg1 = `ZZ QA hello ${Date.now() % 100000}`;
  await box.fill(msg1);
  await fac.page.getByRole("button", { name: "Send", exact: true }).click();
  check("hospital message shows in the chat", await vis(fac.page.getByText(msg1)));
  await doc.page.goto(WEB + "/dashboard/doctor", { waitUntil: "networkidle" });
  dtext = await text(doc.page);
  check("doctor now sees the hospital name", /ZZ P9 Hospital/.test(dtext));
  await shot(doc.page, "flow-doctor-disclosed");
  const dChat = doc.page.getByRole("button", { name: /open chat/i }).first();
  check("doctor has an Open chat button", await vis(dChat));
  await dChat.click();
  check("doctor sees the hospital message", await vis(doc.page.getByText(msg1)));
  const msg2 = `ZZ QA reply ${Date.now() % 100000}`;
  await doc.page.locator("textarea, input[type=text]").last().fill(msg2);
  await doc.page.getByRole("button", { name: "Send", exact: true }).click();
  check("doctor reply shows in the chat", await vis(doc.page.getByText(msg2)));
  const notes = await call(syn.docA.token, "GET", "/doctor/dashboard");
  check("doctor notifications carry no internal data", !JSON.stringify(notes.json.notifications || []).match(/applicationId|source|RECOMMENDED|decisionNote/));
  const sweep = await call(syn.adminToken, "GET", "/admin/hire-requests?limit=1");
  check("admin hire-requests API still answers", sweep.status === 200);
  await doc.page.keyboard.press("Escape");
  await fac.page.keyboard.press("Escape");

  // 6. Offer (hospital UI) -> accept (doctor UI)
  await fac.page.goto(WEB + "/dashboard/facility/candidates", { waitUntil: "networkidle" });
  await fac.page.getByText("Discussion").first().click().catch(() => {});
  await fac.page.getByRole("button", { name: /make offer|make an offer/i }).first().click();
  const od = fac.page.getByRole("dialog").or(fac.page.getByRole("alertdialog"));
  const note = od.locator("textarea").first();
  if (await vis(note, 3000)) await note.fill("ZZ QA offer: start 1 Jan");
  await od.getByRole("button", { name: /make offer|send offer|confirm/i }).last().click();
  await fac.page.waitForTimeout(1500);
  const offerStatus = JSON.stringify((await call(syn.facA.token, "GET", "/facility/dashboard")).json);
  check("offer is recorded (hospital dashboard)", /"offerStatus":"PENDING"/.test(offerStatus));
  await doc.page.goto(WEB + "/dashboard/doctor", { waitUntil: "networkidle" });
  const accept = doc.page.getByRole("button", { name: /accept offer/i }).first();
  check("doctor sees Accept offer", await vis(accept));
  await shot(doc.page, "flow-doctor-offer");
  await accept.click();
  const ad = doc.page.getByRole("dialog").or(doc.page.getByRole("alertdialog"));
  await ad.getByRole("button", { name: /accept/i }).last().click();
  await doc.page.waitForTimeout(1500);
  const opp = JSON.stringify((await call(syn.docA.token, "GET", "/doctor/opportunities")).json);
  check("acceptance is recorded (doctor opportunities)", /ACCEPTED/.test(opp));

  // 7. Admin records the hire (API); both sides see Completed
  const target = itemId;
  const place = await call(syn.adminToken, "POST", `/admin/hire-requests/items/${target}/complete-placement`, { note: "ZZ QA UI hire" });
  check("admin records the hire", place.status === 200, `${place.status} ${JSON.stringify(place.json)}`.slice(0, 160));
  await doc.page.goto(WEB + "/dashboard/doctor", { waitUntil: "networkidle" });
  check("doctor sees the case as Completed", await vis(doc.page.getByText(/Completed|Hired/i)));
  await fac.page.goto(WEB + "/dashboard/facility/candidates", { waitUntil: "networkidle" });
  await fac.page.getByText("Completed").first().click().catch(() => {});
  check("hospital sees the case under Completed", /SYN Doctor A|CAND-/.test(await text(fac.page)));
  const closedChat = await call(syn.facA.token, "GET", "/facility/dashboard");
  check("hospital dashboard has no forbidden fields", !JSON.stringify(closedChat.json).match(/"applicationId"|"source":"(APPLIED|RECOMMENDED)"/));

  check("no uncaught page errors (hospital)", fac.errors.length === 0, fac.errors.slice(0, 2).join(" | "));
  check("no uncaught page errors (doctor)", doc.errors.length === 0, doc.errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
