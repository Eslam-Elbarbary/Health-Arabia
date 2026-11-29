/**
 * Hospital dashboard smoke test (read-only: sends no hire requests, closes nothing).
 * T-05: four stage tabs (Matching / Discussion / Offer / Completed) from the API-derived stage.
 * Run against an isolated stack (WEB=http://localhost:3200 whose API_ORIGIN points at a copy-DB API).
 *   NODE_PATH=<root>/node_modules node scripts/e2e/facility-dashboard.cjs
 * Env: WEB (default http://localhost:3000), FAC_EMAIL / FAC_PASSWORD (approved hospital),
 *      PENDING_EMAIL (pending hospital, same password).
 */
const { chromium } = require("playwright");

const WEB = process.env.WEB || "http://localhost:3000";
const PASSWORD = process.env.FAC_PASSWORD || "HealthArabia@2026";
const FAC = process.env.FAC_EMAIL || "info@alnoor-hospital.example.com";
const PENDING = process.env.PENDING_EMAIL || "info@alsalam-hospital.example.com";
const SHOTS = process.env.SHOTS || "";

let pass = 0;
let fail = 0;
const check = (ok, name, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
};

async function login(page, email) {
  await page.goto(`${WEB}/login/facility`);
  const res = await page.evaluate(
    async ([email, password]) => {
      const r = await fetch("/api/auth/login/facility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      return r.status;
    },
    [email, PASSWORD]
  );
  return res;
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/favicon|404/.test(m.text()) && errors.push(m.text()));

  check((await login(page, FAC)) === 200, "approved hospital logs in");
  errors.length = 0; // the login page itself checks the (empty) session

  const api = (p) => page.evaluate(async (p) => (await fetch(p, { credentials: "include" })).json(), p);
  const dash = await api("/api/facility/dashboard");
  const jobs = (await api("/api/facility/jobs")).jobs;
  const cands = dash.jobsWithApplicants.flatMap((g) => g.applicants.map((a) => ({ ...a, jobStatus: g.jobStatus })));

  // Overview
  await page.goto(`${WEB}/dashboard/facility`);
  await page.waitForSelector('[data-testid="stat"]');
  check((await page.locator("header").count()) === 1, "site header hidden inside shell");
  check(await page.getByRole("link", { name: "Candidates" }).first().isVisible(), "sidebar visible");
  const stats = await page.locator('[data-testid="stat"]').allInnerTexts();
  const val = (i) => Number(stats[i].replace(/\D+/g, " ").trim().split(" ").pop());
  check(val(0) === jobs.filter((j) => j.status === "PUBLISHED").length, "live jobs count", stats[0]);
  check(val(1) === cands.filter((c) => c.stage === "MATCHING" && c.availableActions.includes("MARK_INTERESTED")).length, "new candidates count", stats[1]);
  check(val(2) === cands.filter((c) => c.stage === "DISCUSSION" || c.stage === "OFFER").length, "in-progress count", stats[2]);
  check(val(3) === cands.filter((c) => c.outcome === "HIRED").length, "hired count", stats[3]);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fd-overview.png`, fullPage: true });

  // Jobs
  await page.getByRole("link", { name: "Jobs", exact: true }).click();
  await page.waitForURL(/\/dashboard\/facility\/jobs$/);
  const jobRows = await page.locator('[data-testid="jobs-table"] tbody tr').count();
  check(jobRows === jobs.length, "jobs table lists every job", `${jobRows}/${jobs.length}`);
  if (jobs.length) {
    await page.locator('[data-testid="jobs-table"] tbody tr').first().click();
    await page.waitForURL(/\/jobs\/[^/]+$/);
    await page.getByRole("tab", { name: /Job details/ }).waitFor();
    check(true, "job row opens job page");
    await page.getByRole("tab", { name: /Job details/ }).click();
    check(await page.getByText("Positions").isVisible(), "job details tab shows details");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/fd-job.png`, fullPage: true });
  }

  // Candidates
  await page.goto(`${WEB}/dashboard/facility/candidates`);
  await page.locator('[data-testid="candidates-table"]').or(page.getByText(/No candidates/)).first().waitFor();
  // Each stage tab lists exactly the candidates the API puts in that stage.
  for (const [stage, label] of [["MATCHING", "Matching"], ["DISCUSSION", "Discussion"], ["OFFER", "Offer"], ["COMPLETED", "Completed"]]) {
    await page.getByRole("tab", { name: new RegExp(`^${label}`) }).click();
    const want = cands.filter((c) => c.stage === stage).length;
    const got = await page.locator('[data-testid="candidate-row"]').count();
    check(got === want, `${label} tab lists its candidates`, `${got}/${want}`);
    if (stage === "COMPLETED" && want) {
      const btns = await page.locator('[data-testid="candidate-row"] button').allInnerTexts();
      check(btns.every((b) => b === "View profile"), "Completed is read-only (only View profile)", btns.join(","));
    }
  }
  const newOnes = cands.filter((c) => c.stage === "MATCHING" && c.availableActions.includes("MARK_INTERESTED")).length;
  if (newOnes) {
    await page.getByRole("tab", { name: /^Matching/ }).click();
    await page.locator('[data-testid="candidate-row"] input[type=checkbox]:not([disabled])').first().check();
    check(await page.getByRole("button", { name: /Interested \(1\)/ }).isVisible(), "selecting shows Interested bar");
    await page.getByRole("button", { name: "Not interested" }).first().click();
    check(await page.getByRole("dialog", { name: /Not interested in/ }).isVisible(), "Not interested opens a dialog");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  }
  const pageText = (await page.locator("main").innerText()).replace(/JO\d{10}/g, "");
  check(!/@|\+?\d[\d\s-]{8,}\d/.test(pageText), "no email or phone text on Candidates page");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fd-candidates.png`, fullPage: true });

  // Messages, profile, plan, post a job
  for (const [path, text] of [
    ["messages", "Messages"],
    ["profile", "Hospital"],
    ["plan", "Your plan"],
    ["jobs/new", "Post a job"],
  ]) {
    await page.goto(`${WEB}/dashboard/facility/${path}`);
    await page.waitForLoadState("networkidle");
    check((await page.locator("aside").count()) === 1 && (await page.getByText(text).first().isVisible()), `${path} page renders in shell`);
  }
  await page.goto(`${WEB}/profile/facility`);
  await page.waitForURL(/\/dashboard\/facility\/profile/);
  check(true, "old /profile/facility redirects");
  check(await page.getByRole("link", { name: "Request Medical Staff" }).waitFor({ timeout: 15000 }).then(async () => (await page.getByRole("link", { name: "Request Medical Staff" }).getAttribute("href")) === "/dashboard/facility/jobs/new", () => false), "profile links to post a job inside dashboard");
  check(await page.getByRole("link", { name: "Back to website" }).isVisible(), "back to website link");
  await page.goto(`${WEB}/request-medical-staff`);
  await page.waitForURL(/\/dashboard\/facility\/jobs\/new/);
  check(true, "public job form opens inside dashboard");

  // Mobile: sidebar hidden behind menu
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${WEB}/dashboard/facility`);
  await page.waitForSelector('[data-testid="stat"]');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, "no horizontal scroll on mobile");
  await page.getByRole("button", { name: "Open menu" }).click();
  check(await page.getByRole("link", { name: "Plan" }).isVisible(), "mobile menu opens");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fd-mobile.png` });

  check(errors.length === 0, "no page errors", errors.slice(0, 3).join(" | "));

  // Pending hospital
  const p2 = await (await browser.newContext({ viewport: { width: 1366, height: 860 } })).newPage();
  check((await login(p2, PENDING)) === 200, "pending hospital logs in");
  await p2.goto(`${WEB}/dashboard/facility`);
  check(await p2.getByText("Your account is under review").waitFor({ timeout: 15000 }).then(() => true, () => false), "pending banner shown");

  await browser.close();
  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
