/**
 * P9 web check: hospital candidate list, hire request, request more candidates, close job;
 * professional statuses and consent card; a recommended professional can still apply.
 * Needs: API on :4000, web dev server on :3000.
 * Run: node scripts/e2e/p9-web.cjs
 */
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const WEB = "http://localhost:3000";

let failed = 0;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
  if (!ok) failed += 1;
}

function seed() {
  const r = spawnSync("npx", ["tsx", path.join(ROOT, "scripts/e2e/p9-web-seed.ts")], {
    cwd: path.join(ROOT, "apps/api"),
    shell: true,
    encoding: "utf8",
  });
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith("P9WEBSEED "));
  if (!line) {
    console.error(r.stdout, r.stderr);
    throw new Error("seed failed");
  }
  return JSON.parse(line.slice("P9WEBSEED ".length));
}

async function visible(loc, timeout = 10000) {
  try {
    await loc.first().waitFor({ state: "visible", timeout });
    return true;
  } catch {
    return false;
  }
}

async function pageAs(browser, token) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "ha_session", value: token, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(`page error: ${e.message}`));
  return page;
}

const group = (page, jobId) => page.locator(`[data-testid="candidate-group"][data-job-id="${jobId}"]`);
const appCard = (page, title) => page.locator('[data-testid="application-card"]', { hasText: title });
const consentCard = (page, title) => page.locator('[data-testid="consent-card"]', { hasText: title });

async function openDoctor(page) {
  await page.goto(`${WEB}/dashboard/doctor`);
  await page.getByRole("heading", { name: "My Applications" }).waitFor({ timeout: 20000 });
}

async function openFacility(page, jobId) {
  await page.goto(`${WEB}/dashboard/facility`);
  await group(page, jobId).waitFor({ timeout: 20000 });
}

(async () => {
  const s = seed();
  console.log(`seeded job ${s.jobTitle}`);

  const browser = await chromium.launch({ channel: "chrome" });
  const hospital = await pageAs(browser, s.facilityToken);
  const proA = await pageAs(browser, s.tokenA);
  const proB = await pageAs(browser, s.tokenB);
  const proR = await pageAs(browser, s.tokenR);
  let current = hospital;

  try {
    // 1. Hospital sees only forwarded candidates, anonymously, with no source wording
    await openFacility(hospital, s.jobId);
    const g = group(hospital, s.jobId);
    const rows = g.locator('[data-testid="candidate-row"]');
    check((await rows.count()) === 3, `hospital sees 3 candidates on the job (${await rows.count()})`);
    const groupText = await g.innerText();
    check([s.codeA, s.codeB, s.codeR].every((c) => groupText.includes(c)), "hospital sees the forwarded candidate codes");
    check(!groupText.includes(s.codeC), "hospital does not see the candidate still in platform review");
    const bodyText = await hospital.locator("body").innerText();
    check(s.names.every((n) => !bodyText.includes(n)), "hospital page shows no professional names");
    check(!/appl(y|ied|icant)|recommend/i.test(groupText), "candidate list has no applied/recommended wording");

    current = proA;
    await openDoctor(proA);
    check(await visible(appCard(proA, s.jobTitle).getByText("Under review", { exact: true })), "forwarded applicant sees 'Under review' before selection");
    current = proR;
    await openDoctor(proR);
    check((await appCard(proR, s.jobTitle).count()) + (await consentCard(proR, s.jobTitle).count()) === 0, "recommended professional sees no application or consent for the job before selection");
    current = hospital;

    // 2. Select 2 of 3 and send
    await g.getByLabel(`Select ${s.codeA}`).check();
    await g.getByLabel(`Select ${s.codeR}`).check();
    await g.getByRole("button", { name: /Request hire \(2\)/i }).click();
    check(await visible(hospital.getByText(/Hire request sent for 2 candidates/)), "hire request for 2 candidates succeeds");

    // 3. Request more candidates -> button disabled with the retry time
    const more = g.getByRole("button", { name: "Request more candidates" });
    await more.click();
    check(await visible(g.getByText(/Next request available/)), "request-more shows the next available time");
    check(await more.isDisabled(), "request-more button disabled during the cooldown");
    await openFacility(hospital, s.jobId);
    const moreAfterReload = group(hospital, s.jobId).getByRole("button", { name: "Request more candidates" });
    check(await moreAfterReload.isDisabled(), "request-more stays disabled after reload");
    check(await visible(group(hospital, s.jobId).getByText(/Next request available/)), "retry time shown after reload");

    // 4. Professionals after selection
    current = proA;
    await openDoctor(proA);
    check(await visible(appCard(proA, s.jobTitle).getByText("Your consent is needed", { exact: true })), "selected applicant sees 'Your consent is needed'");
    const ccA = consentCard(proA, s.jobTitle);
    check(await visible(ccA), "selected applicant sees the consent card");
    const ccAText = (await ccA.innerText().catch(() => "")) || "";
    check(
      ccAText.includes(s.jobTitle) && ccAText.includes("Confidential Client Institution") && ccAText.includes(s.city) && ccAText.includes(s.country),
      "consent card shows job title, hospital, city and country",
    );

    current = proB;
    await openDoctor(proB);
    check(await visible(appCard(proB, s.jobTitle).getByText("Under review", { exact: true })), "unselected applicant still sees 'Under review'");

    current = proR;
    await openDoctor(proR);
    check(await visible(appCard(proR, s.jobTitle).getByText("Your consent is needed", { exact: true })), "selected recommended professional now sees 'Your consent is needed'");
    const ccR = consentCard(proR, s.jobTitle);
    const ccRText = (await ccR.innerText().catch(() => "")) || "";
    check(ccRText.includes(s.city) && ccRText.includes(s.country) && ccRText.includes("Confidential Client Institution"), "recommended professional's consent card shows job details");
    const rText = await proR.locator("body").innerText();
    check(!/recommended for you|you were recommended|platform (decided|rejected)|hospital (decided|rejected)/i.test(rText), "no wording reveals who decided or a recommendation");

    // 5. Close job -> waiting candidate becomes Not selected
    current = hospital;
    await openFacility(hospital, s.jobId);
    hospital.once("dialog", (d) => d.accept());
    await group(hospital, s.jobId).getByRole("button", { name: "Close job" }).click();
    check(await visible(hospital.getByText(/Job closed\./)), "hospital can close the job");
    current = proB;
    await openDoctor(proB);
    check(await visible(appCard(proB, s.jobTitle).getByText("Not selected", { exact: true })), "unselected applicant sees 'Not selected' after close");
  } catch (err) {
    console.log(`FAIL: unexpected error: ${err.message.split("\n")[0]}`);
    failed += 1;
    await current.screenshot({ path: path.join(ROOT, "scripts/e2e/p9-web-failure.png"), fullPage: true }).catch(() => {});
  }

  // 6. Recommended professional sees nothing until selected; applying then works normally (fresh fixtures)
  try {
    const s2 = seed();
    const pro = await pageAs(browser, s2.tokenR);
    current = pro;
    await openDoctor(pro);
    check((await appCard(pro, s2.jobTitle).count()) + (await consentCard(pro, s2.jobTitle).count()) === 0, "recommended professional (fresh) sees no application or consent before selection");
    await pro.goto(`${WEB}/jobs/${s2.jobId}/apply`);
    await pro.getByRole("button", { name: /Submit Application Anonymously/ }).waitFor({ timeout: 20000 });
    await pro.evaluate(() => document.querySelectorAll("form").forEach((f) => (f.noValidate = true)));
    await pro.getByLabel(/I confirm that all medical qualifications/).check();
    await pro.getByRole("button", { name: /Submit Application Anonymously/ }).click();
    // Fix wave (finding 5): applying after a hidden recommendation succeeds and shows a normal application.
    check(await visible(pro.getByText("Application Submitted Successfully!")), "recommended professional can apply (normal success)");
    await openDoctor(pro);
    check(await visible(appCard(pro, s2.jobTitle).getByText("Under review", { exact: true })), "after applying, the professional sees 'Under review'");
  } catch (err) {
    console.log(`FAIL: unexpected error: ${err.message.split("\n")[0]}`);
    failed += 1;
    await current.screenshot({ path: path.join(ROOT, "scripts/e2e/p9-web-failure.png"), fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nALL P9 WEB CHECKS PASSED");
  process.exit(failed ? 1 : 0);
})();
