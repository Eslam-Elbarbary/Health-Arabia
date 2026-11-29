/**
 * Dashboard redesign phase 2: Jobs list (tabs, counts, URL state, row click), job page (tabs, approve a pending
 * job, candidates sections, recommend from suggestions, recommend from a list with one ineligible member,
 * forward one applicant, history, close job), no raw enum codes, no horizontal overflow at 1440/1024/768.
 * Needs: API on :4000, dashboard dev server on :5173.
 * Run: node scripts/e2e/dashboard-p2.cjs
 * Fixtures are named "ZZ DP2 ..." (created by dashboard-p2-seed.ts). At the end the fixture jobs are closed,
 * fixture accounts deactivated, the test list deleted and sessions removed. Audit rows are never deleted.
 */
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const DASH = process.env.DASH || "http://localhost:5173";
const API = process.env.API || "http://localhost:4000/api";
const SHOTS = process.env.DP2_SHOTS || "C:/Users/qeema/AppData/Local/Temp/claude/592b4bcd2530d7db/9c6d650e-0a63-407c-afb8-77a961bfbd21/scratchpad";

let failed = 0;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
  if (!ok) failed += 1;
}

function tsx(script, args, extraEnv = {}) {
  return spawnSync("npx", ["tsx", path.join(ROOT, "scripts/e2e", script), ...args], {
    cwd: path.join(ROOT, "apps/api"),
    shell: true,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, ...extraEnv },
  });
}

function lineWith(r, prefix) {
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith(prefix));
  if (!line) console.error(r.stdout, r.stderr);
  return line ? line.slice(prefix.length) : null;
}

async function apiJson(token, method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

async function noRawEnums(page, label) {
  const text = await page.evaluate(() => document.body.innerText);
  const hits = [...new Set(text.match(/\b[A-Z]{2,}(?:_[A-Z]+)+\b/g) || [])];
  check(hits.length === 0, `${label}: no raw enum codes${hits.length ? ` (found ${hits.join(", ")})` : ""}`);
}

async function noHorizontalScroll(page, label) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  check(r.sw <= r.iw, `${label}: no horizontal scroll (${r.sw} <= ${r.iw})`);
  if (r.sw > r.iw) {
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(0, 6)
        .map((el) => `${el.tagName}.${el.className}`)
    );
    console.log("  widest:", wide.join(" | "));
  }
}

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(250);
}

/** Runs `fn` at 1440, 1024 and 768 wide, checking overflow; screenshots at 1440 and 768 when `shot` is given. */
async function atWidths(page, label, shot, fn) {
  for (const w of [1440, 1024, 768]) {
    await page.setViewportSize({ width: w, height: 900 });
    await settle(page);
    if (fn) await fn(w);
    await noHorizontalScroll(page, `${label} ${w}`);
    if (shot && w !== 1024) await page.evaluate(() => window.scrollTo(0, 0));
    if (shot && w !== 1024) await page.screenshot({ path: `${SHOTS}/${shot}-${w}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page);
}

const card = (page, title) => page.locator(".uiCard", { has: page.locator(".uiCardTitle", { hasText: title }) });
// Candidate pipeline board (job page): one column per stage, one card per candidate
// Candidates workspace: pipeline strip counts, tab switch, table row by name
const pipeCounts = async (page) => (await page.locator(".rwStageNum").allInnerTexts()).map((t) => t.trim()).join(",");
const tab = (page, name) => page.locator('.jcTabs [role="tab"]', { hasText: name }).click();
const row = (page, name) => page.locator(".jobCandidates tbody tr", { hasText: name });

(async () => {
  const token = lineWith(tsx("admin-token.ts", []), "TOKEN ");
  if (!token) throw new Error("no admin token");
  const seedRaw = lineWith(tsx("dashboard-p2-seed.ts", ["setup"]), "DP2SEED ");
  if (!seedRaw) throw new Error("seed failed");
  const seed = JSON.parse(seedRaw);

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "ha_admin_session", value: token, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  try {
    // ---- Jobs list ----
    await page.goto(`${DASH}/jobs`);
    await page.waitForSelector(".uiTable tbody tr");
    await settle(page);
    const tabTexts = (await page.locator('[role="tab"]').allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    check(tabTexts.length === 7, `7 job tabs (${tabTexts.join(" | ")})`);
    for (const l of ["To approve", "Live", "Changes requested", "Rejected", "Closed", "Drafts", "All"]) {
      check(tabTexts.some((t) => new RegExp(`^${l} \\d+$`).test(t)), `tab "${l}" has a count`);
    }
    check((await page.locator('[role="tab"][aria-selected="true"]').innerText()).startsWith("To approve"), "To approve is the default tab");
    check((await page.locator(".uiTable tbody button").count()) === 0, "no per-row buttons");
    const headers = (await page.locator(".uiTable thead th").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    check(headers.map((h) => h.toLowerCase()).join(",") === "job,hospital,specialty · location,candidates,status,date", `columns: ${headers.join(", ")}`);
    await noRawEnums(page, "jobs list");
    await atWidths(page, "jobs list", "p2-jobs-list");

    // Live tab + search in the URL, marker + counts
    await page.locator('[role="tab"]', { hasText: "Live" }).click();
    await page.waitForURL(/status=PUBLISHED/);
    await page.fill('input[aria-label="Search jobs"]', `ZZ DP2 Job Live ${seed.tag}`);
    await page.press('input[aria-label="Search jobs"]', "Enter");
    await page.waitForURL(/search=/);
    await page.waitForSelector(`.uiTable tbody tr:has-text("ZZ DP2 Job Live ${seed.tag}")`);
    check(page.url().includes("status=PUBLISHED") && page.url().includes("search="), "tab and search kept in the URL");
    const liveRow = page.locator(".uiTable tbody tr", { hasText: `ZZ DP2 Job Live ${seed.tag}` });
    check((await liveRow.innerText()).includes("Hospital asked for more"), "row shows the 'Hospital asked for more' marker");
    check(/1 to review/.test(await liveRow.innerText()), "row shows 1 to review");
    await page.reload();
    await page.waitForSelector(`.uiTable tbody tr:has-text("ZZ DP2 Job Live ${seed.tag}")`);
    check((await page.locator('[role="tab"][aria-selected="true"]').innerText()).startsWith("Live"), "Live tab restored from the URL");

    // ---- Pending job: row click, details, approve ----
    await page.goto(`${DASH}/jobs?search=${encodeURIComponent(`ZZ DP2 Job Pending ${seed.tag}`)}`);
    await page.locator(".uiTable tbody tr", { hasText: `ZZ DP2 Job Pending ${seed.tag}` }).click();
    await page.waitForURL(new RegExp(`/jobs/${seed.pendingJobId}`));
    await page.waitForSelector(".jobTabs");
    await settle(page);
    check(true, "row click opens the job page");
    check((await page.locator('.jobTabs [role="tab"][aria-selected="true"]').innerText()).startsWith("Job details"), "Job details is the default tab for a job to approve");
    for (const t of ["Role and location", "Contract and salary", "Requirements", "Description", "Hospital"]) {
      check((await card(page, t).count()) > 0, `details section "${t}"`);
    }
    check((await page.locator(".uiDetailMain").innerText()).includes("ZZ DP2 Board certification"), "requirements listed");
    await noRawEnums(page, "job details");
    await atWidths(page, "job details", "p2-job-details");
    await page.getByRole("button", { name: "Approve and publish" }).first().click();
    const approveDialog = page.locator('[role="alertdialog"]');
    await approveDialog.getByRole("button", { name: "Approve and publish" }).click();
    await page.waitForSelector(".appsNotice");
    await page.waitForFunction(() => document.querySelector(".pageHeaderSection .uiPill")?.textContent === "Live");
    const approved = await apiJson(token, "GET", `/admin/jobs/${seed.pendingJobId}`);
    check(approved.json?.job?.status === "PUBLISHED", `API: pending job approved (got ${approved.json?.job?.status})`);
    check((await page.locator('.jobTabs [role="tab"][aria-selected="true"]').innerText()).startsWith("Candidates"), "after approval the Candidates tab opens");

    // ---- Live job: candidates workspace ----
    await page.goto(`${DASH}/jobs/${seed.liveJobId}`);
    await page.waitForSelector(".rwStages");
    await page.waitForFunction(() => !document.querySelector(".rwStageNum")?.textContent?.includes("–"));
    await settle(page);
    check((await page.locator('.jobTabs [role="tab"][aria-selected="true"]').innerText()).startsWith("Candidates"), "Candidates is the default tab for a live job");
    check((await page.locator(".jobBanner").innerText()).includes("asked for more candidates"), "banner: hospital asked for more");
    const counts1 = await pipeCounts(page);
    check(counts1 === "1,0,0,0", `four stages: ${counts1}`);
    check((await row(page, seed.applicant.name).innerText()).includes("Review candidate"), "applicant listed under Applicants, next step Review candidate");
    await tab(page, "Database matches");
    check(await page.getByText("No database matches yet").waitFor({ timeout: 10000 }).then(() => true, () => false), "Database matches empty");
    check((await page.locator('.pageHeaderSection a', { hasText: "View on website" }).count()) === 1, "View on website for a live job");

    // Recommend from suggestions (Find in database tab)
    await tab(page, "Find in database");
    const rec = page.locator(".jobRecommendCard");
    await rec.locator(`tr:has-text("${seed.suggest.name}")`).waitFor();
    check((await rec.locator(`tr:has-text("${seed.suggest.name}")`).innerText()).includes("Same specialty"), "suggestion shows match chips");
    await rec.locator(`tr:has-text("${seed.suggest.name}") input[type=checkbox]`).check();
    await rec.getByRole("button", { name: "Recommend selected (1)" }).click();
    let dlg = page.locator('[role="alertdialog"]');
    check((await dlg.locator(".modalTitle").innerText()).includes(`Send 1 professional to ${seed.hospitalName}?`), "confirm step names the count and hospital");
    check((await dlg.innerText()).includes("anonymously"), "confirm says they appear anonymously");
    await dlg.getByRole("button", { name: "Send 1" }).click();
    await page.locator(".jobNotice").first().waitFor();
    check((await page.locator(".jobNotice").first().innerText()).includes("1 sent"), "suggestions result: 1 sent");
    await tab(page, "Database matches");
    await row(page, seed.suggest.name).waitFor();
    check((await row(page, seed.suggest.name).innerText()).includes("Waiting for the hospital"), "database match with the hospital, on its own tab");

    // Side panel for a database match
    await row(page, seed.suggest.name).click();
    await page.waitForSelector(".rpPanel");
    await page.locator(".rpPanel").getByText("Privacy", { exact: true }).or(page.locator(".rpPanel").getByText("Documents", { exact: true })).first().waitFor();
    const panelText = await page.locator(".rpPanel").innerText();
    check(panelText.includes("Database match") && panelText.includes("Added from the database"), "database match opens the side panel with its source (admin only)");
    await page.locator(".rpPanel").getByRole("button", { name: "Close" }).first().click();

    // From a list (one ineligible member)
    await tab(page, "Find in database");
    await rec.locator('[role="tab"]', { hasText: "From a list" }).click();
    await rec.locator("#recommendList option", { hasText: seed.listName }).waitFor({ state: "attached" });
    await rec.locator("#recommendList").selectOption({ label: `${seed.listName} (2)` });
    await rec.locator(`tr:has-text("${seed.listAway.name}")`).waitFor();
    check((await rec.locator(`tr:has-text("${seed.listAway.name}")`).innerText()).includes("Not available"), "list member shows Not available");
    check((await rec.locator(`tr:has-text("${seed.listOk.name}")`).innerText()).includes("Eligible"), "list member shows Eligible");
    check((await rec.locator(".jobRecommendSummary").innerText()).includes("1 of 2 can be sent"), "list summary 1 of 2");
    await noRawEnums(page, "job candidates (from a list)");
    await atWidths(page, "job candidates", "p2-job-candidates");
    await rec.getByRole("button", { name: "Recommend all eligible (1)" }).click();
    dlg = page.locator('[role="alertdialog"]');
    await dlg.getByRole("button", { name: "Send 1" }).click();
    await page.waitForFunction(() => /1 sent, 1 skipped/.test(document.querySelector(".jobNotice")?.textContent || ""));
    const listMsg = await page.locator(".jobNotice").first().innerText();
    check(listMsg.includes("1 sent, 1 skipped (1 not available)"), `list result message: ${listMsg.trim()}`);
    const listOkCand = await apiJson(token, "GET", `/admin/jobs/${seed.liveJobId}/candidates`);
    const ids = (listOkCand.json?.items || []).map((c) => c.doctor.id);
    check(ids.includes(seed.listOk.doctorId) && !ids.includes(seed.listAway.doctorId), "API: eligible member recommended, unavailable one skipped");

    // Send one applicant to the hospital
    await tab(page, "Applicants");
    await row(page, seed.applicant.name).locator("input[type=checkbox]").check();
    await page.locator(".uiActionBar").getByRole("button", { name: "Send to hospital (1)" }).click();
    await page.waitForFunction(() => /sent to/.test(document.querySelector(".jobCandidates > .jobNotice")?.textContent || ""));
    const fwd = await apiJson(token, "GET", `/admin/jobs/${seed.liveJobId}/candidates`);
    const appCand = (fwd.json?.items || []).find((c) => c.id === seed.applicant.candidateId);
    check(appCand?.status === "FORWARDED", `API: applicant forwarded (got ${appCand?.status})`);
    await row(page, seed.applicant.name).getByText("Waiting for the hospital").waitFor({ timeout: 15000 }); // stage counts follow the tab (Applicants = applied candidates only)
    const counts2 = (await pipeCounts(page)).split(",");
    check(counts2.join(",") === "1,0,0,0", `stages on the Applicants tab after the forward (stays in Matching; recommended candidates are counted on the Database matches tab): ${counts2.join(",")}`);
    check((await row(page, seed.applicant.name).innerText()).includes("Waiting for the hospital"), "applicant with the hospital, on the Applicants tab");

    // Applicant row opens the side panel, which links to the application page
    await row(page, seed.applicant.name).click();
    await page.waitForSelector(".rpPanel");
    await page.locator(".rpPanel").getByRole("button", { name: "Open application" }).click();
    await page.waitForURL(new RegExp(`/applications/${seed.applicant.applicationId}`));
    check(true, "applicant panel opens the application page");
    await page.goBack();
    await page.waitForSelector(".rwStages");

    // History
    await page.locator('.jobTabs [role="tab"]', { hasText: "History" }).click();
    await page.waitForSelector(".uiTimeline");
    const hist = await page.locator(".uiTimeline").innerText();
    check(/2 professionals recommended|1 professional recommended/.test(hist), "history lists recommendations");
    check(hist.includes("1 candidate forwarded to the hospital"), "history lists the forward");
    check(hist.includes("Submitted by the hospital"), "history starts with the submission");
    await noRawEnums(page, "job history");

    // Close job
    await page.getByRole("button", { name: "Close job" }).first().click();
    dlg = page.locator('[role="alertdialog"]');
    await dlg.getByRole("button", { name: "Close job" }).click();
    await page.waitForFunction(() => document.querySelector(".pageHeaderSection .uiPill")?.textContent === "Closed");
    const closed = await apiJson(token, "GET", `/admin/jobs/${seed.liveJobId}`);
    check(closed.json?.job?.status === "CLOSED", `API: job closed (got ${closed.json?.job?.status})`);
    await tab(page, "Find in database");
    check((await page.locator(".jobRecommendCard").innerText()).includes("opens when the job is live"), "recommend card disabled on a closed job");
    await noRawEnums(page, "closed job");

    check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.join(" | ")}` : ""}`);
  } catch (e) {
    failed += 1;
    console.error("FAIL: unexpected error", e);
    await page.screenshot({ path: `${SHOTS}/p2-error.png`, fullPage: true }).catch(() => undefined);
  } finally {
    await browser.close();
    for (const id of [seed.pendingJobId, seed.liveJobId]) await apiJson(token, "POST", `/admin/jobs/${id}/close`);
    const clean = lineWith(
      tsx("dashboard-p2-seed.ts", ["cleanup"], { DP2_CLEANUP: JSON.stringify({ jobIds: [seed.pendingJobId, seed.liveJobId], listId: seed.listId, sessions: seed.sessions }) }),
      "DP2CLEAN ",
    );
    check(!!clean, `cleanup ran ${clean || ""}`);
    lineWith(tsx("admin-token.ts", ["--revoke", token]), "revoked");
    console.log(failed ? `\n${failed} CHECK(S) FAILED` : "\nALL DASHBOARD P2 CHECKS PASSED");
    process.exitCode = failed ? 1 : 0;
  }
})();
