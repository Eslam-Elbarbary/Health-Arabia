/**
 * SUPERSEDED by scripts/e2e/recruitment-workspace.cjs (Recruitment V2 workspace). Kept for reference; its
 * selectors target the earlier job-page pipeline and CandidatePanel.
 *
 * Admin hiring workspace (job page > Candidates) and the corrected hiring flow, end to end in the browser.
 * Uses the clean realistic seed (Gulf Care paediatrician job: the hospital asked to hire Layla, no decision yet).
 *
 * Run it against a TEST database, never the real one:
 *   API on :4100 with DATABASE_URL=<test db>, dashboard on :5174 with VITE_API_URL=http://localhost:4100/api
 *   TEST_DATABASE_URL=<test db> NODE_PATH=<root>/node_modules node scripts/e2e/hiring-workspace.cjs
 * Checks: pipeline strip, Applicants / Database matches tabs, search, side panel (details, documents, timeline),
 * admin disclosure with no doctor consent, offer answered only by the candidate, admin records the hire.
 */
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const path = require("path");

const DASH = process.env.DASH || "http://localhost:5174";
const API = process.env.API || "http://localhost:4100/api";
const DB = process.env.TEST_DATABASE_URL;
const SHOTS = process.env.SHOTS || "";
if (!DB) {
  console.error("Set TEST_DATABASE_URL (a test copy of the database).");
  process.exit(1);
}

let pass = 0;
let fail = 0;
const check = (ok, name, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
};

const apiDir = path.resolve(__dirname, "../../apps/api");
function token(email) {
  const out = execFileSync("npx", ["tsx", "../../scripts/e2e/session-token.ts", email], {
    cwd: apiDir, env: { ...process.env, DATABASE_URL: DB }, encoding: "utf8", shell: true,
  });
  return out.split("\n").find((l) => l.startsWith("TOKEN ")).slice(6).trim();
}
async function call(tok, method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: "visible", timeout }).then(() => true, () => false);

(async () => {
  const admin = token("admin@healtharabia.com");
  let hospital = null; // the job owner, resolved below

  // Find Layla's open hire request item (waiting for the admin's disclosure decision).
  const list = await call(admin, "GET", "/admin/hire-requests?attention=decision&limit=50");
  const hr = (list.json.hireRequests || []).find((h) => !/^ZZ/.test(h.job.title) && h.items.some((i) => i.stage === "DISCLOSURE_PENDING"));
  check(Boolean(hr), "seed has a hire request waiting for disclosure");
  if (!hr) process.exit(1);
  const item = hr.items.find((i) => i.stage === "DISCLOSURE_PENDING");
  const jobId = hr.job.id;
  const cand = await call(admin, "GET", `/admin/candidates/${item.candidateId}`);
  const name = cand.json.candidate.doctor.fullName;
  const hrDetail = await call(admin, "GET", `/admin/hire-requests/${hr.id}`);
  hospital = token(hrDetail.json.hireRequest.facility.email);
  const doctorEmail = cand.json.candidate.doctor.email;
  check(cand.status === 200 && ["APPLIED", "RECOMMENDED"].includes(cand.json.candidate.source), `candidate detail for admin includes the source (${name}: ${cand.json.candidate.source})`);

  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "ha_admin_session", value: admin, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${DASH}/jobs/${jobId}`);
  const pipe = page.getByRole("navigation", { name: "Hiring pipeline" });
  check(await visible(pipe), "pipeline strip shown on the job page");
  check((await pipe.getByRole("button").count()) === 6, "six stages in the pipeline");
  const decideBtn = pipe.getByRole("button", { name: /Hospital wants to hire/ });
  await page.waitForFunction(() => !document.querySelector(".jcPipeNum")?.textContent?.includes("–"), null, { timeout: 10000 }).catch(() => {});
  const decideText = await decideBtn.innerText();
  check(/^\s*[1-9]/.test(decideText), `'Hospital wants to hire' stage has a count (${decideText.replace(/\s+/g, " ")})`);
  check(await visible(page.getByRole("tab", { name: /Applicants/ })), "Applicants tab");
  check(await visible(page.getByRole("tab", { name: /Database matches/ })), "Database matches tab");
  check(await visible(page.getByRole("tab", { name: /Find in database/ })), "Find in database tab");
  for (const h of ["Candidate", "Stage", "Disclosure", "Candidate's answer", "Next step"]) {
    check(await visible(page.getByRole("columnheader", { name: h })), `column '${h}'`);
  }

  // Database-sourced candidates are on their own tab
  const tabName = cand.json.candidate.source === "RECOMMENDED" ? /Database matches/ : /Applicants/;
  await page.getByRole("tab", { name: tabName }).click();
  // Search narrows the list
  await page.getByRole("searchbox", { name: "Search candidates" }).fill(name.split(" ").slice(-1)[0]);
  const rows = page.locator("tbody tr");
  check((await rows.count()) >= 1 && (await rows.first().innerText()).includes(name), "search finds the candidate");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hw-list.png`, fullPage: false });

  // Side panel
  await rows.filter({ hasText: name }).first().click();
  const panel = page.getByRole("dialog");
  check(await visible(panel.getByText("Identity disclosure", { exact: true })), "panel: disclosure box");
  check(await visible(panel.getByText("Offer and candidate's answer")), "panel: separate offer box");
  check(await visible(panel.getByText(/Documents \(\d+\)/)), "panel: documents");
  check(await visible(panel.getByText("Timeline", { exact: true })), "panel: timeline");
  check(await visible(panel.getByText(/Your decision: disclose their identity/)), "panel: next step asks the admin to decide disclosure");
  check((await panel.getByRole("button", { name: /Accept offer|Decline offer/ }).count()) === 0, "panel has no button to answer an offer for the candidate");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hw-panel.png` });

  // Admin discloses (no doctor consent)
  await panel.getByRole("button", { name: "Disclose identity" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Disclose identity" }).click();
  check(await visible(panel.getByText(/Waiting for the hospital to make an offer/), 10000), "after disclosure: waiting for the hospital's offer");
  const detail1 = await call(admin, "GET", `/admin/hire-requests/${hr.id}`);
  const it1 = detail1.json.hireRequest.items.find((i) => i.id === item.id);
  check(it1.identityRelease.status === "APPROVED" && it1.stage === "DISCLOSED", "API: disclosed by the admin, no consent step");

  // Hospital makes an offer; the candidate answers from their own account
  const offer = await call(hospital, "POST", `/facility/hire-requests/items/${item.id}/offer`, { note: "E2E offer" });
  check(offer.status === 201, `hospital offer 201 (got ${offer.status})`);
  const adminAnswer = await call(admin, "POST", `/doctor/offers/${item.id}/accept`);
  check(adminAnswer.status === 401 || adminAnswer.status === 403, `admin cannot accept for the candidate (got ${adminAnswer.status})`);
  const doctor = token(doctorEmail);
  const accept = await call(doctor, "POST", `/doctor/offers/${item.id}/accept`, { note: "E2E yes" });
  check(accept.status === 200, `candidate accepts (got ${accept.status})`);

  // Admin records the hire from the panel
  await page.reload();
  await page.getByRole("tab", { name: tabName }).click();
  await page.getByRole("searchbox", { name: "Search candidates" }).fill(name.split(" ").slice(-1)[0]);
  await page.locator("tbody tr").filter({ hasText: name }).first().click();
  const panel2 = page.getByRole("dialog");
  check(await visible(panel2.getByText("Candidate accepted", { exact: true })), "panel shows the candidate's own answer");
  await panel2.getByRole("button", { name: "Record hire" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Record hire" }).click();
  check(await visible(panel2.getByText(/Hired\. Nothing more to do\./), 10000), "hire recorded from the panel");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hw-hired.png` });
  await page.keyboard.press("Escape");

  // Arabic + RTL renders without horizontal overflow
  await page.evaluate(() => localStorage.setItem("ha_admin_lang", "ar"));
  await page.goto(`${DASH}/jobs/${jobId}`);
  await visible(page.locator(".jcPipe"));
  check((await page.locator("html").getAttribute("dir")) === "rtl", "Arabic: page is RTL");
  check(await visible(page.getByText("مراحل التوظيف").or(page.getByText("المستشفى يريد التعيين"))), "Arabic: pipeline labels translated");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, "Arabic: no horizontal overflow");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hw-ar.png` });
  await page.evaluate(() => localStorage.setItem("ha_admin_lang", "en"));

  check(errors.length === 0, "no page errors", errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
