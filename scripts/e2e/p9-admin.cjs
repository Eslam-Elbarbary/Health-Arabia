/**
 * P9 dashboard check: job Candidates tab, /applications screening queue, Recommend from profile.
 * Needs: API on :4000, dashboard dev server on :5173.
 * Run: node scripts/e2e/p9-admin.cjs
 */
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const DASH = "http://localhost:5173";
const API = "http://localhost:4000/api";

let failed = 0;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
  if (!ok) failed += 1;
}

function seed() {
  const r = spawnSync("npx", ["tsx", path.join(ROOT, "scripts/e2e/p9-admin-seed.ts")], {
    cwd: path.join(ROOT, "apps/api"),
    shell: true,
    encoding: "utf8",
  });
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith("P9SEED "));
  if (!line) {
    console.error(r.stdout, r.stderr);
    throw new Error("seed failed");
  }
  return JSON.parse(line.slice("P9SEED ".length));
}

async function apiCall(token, method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const section = (page, key) => page.locator(`[data-testid="candidates-${key}"]`);
const rowIn = (loc, name) => loc.locator("tr", { hasText: name });

async function openCandidates(page, jobId) {
  await page.goto(`${DASH}/jobs/${jobId}`);
  await page.getByRole("tab", { name: /Candidates/ }).click();
  await section(page, "applicants").waitFor({ timeout: 10000 });
}

async function noHorizontalScroll(page, label) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  check(r.sw <= r.iw, `${label}: no horizontal scroll (${r.sw} <= ${r.iw})`);
  if (r.sw > r.iw) {
    // Name the widest offenders outside scrollable table wraps
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && !el.closest(".tableResponsiveWrap"))
        .slice(0, 8)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} -> ${Math.round(el.getBoundingClientRect().right)}`),
    );
    console.log(`  overflowing: ${wide.join(" | ")}`);
  }
}

async function visible(loc, timeout = 8000) {
  try {
    await loc.first().waitFor({ state: "visible", timeout });
    return true;
  } catch {
    return false;
  }
}

async function gone(loc, timeout = 8000) {
  try {
    await loc.first().waitFor({ state: "detached", timeout });
    return true;
  } catch {
    return (await loc.count()) === 0;
  }
}

(async () => {
  const s = seed();
  console.log(`seeded job ${s.jobTitle}`);

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "ha_admin_session", value: s.adminToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(`page error: ${e.message}`));

  try {
    // 1. Candidates tab with three sections
    await openCandidates(page, s.jobId);
    check(await visible(section(page, "applicants")), "Applicants section shown");
    check(await visible(section(page, "suggestions")), "Suggestions section shown");
    check(await visible(section(page, "hospital")), "With hospital section shown");
    check(await visible(rowIn(section(page, "applicants"), s.nameA)), "applicant A listed under Applicants");
    check(await visible(rowIn(section(page, "applicants"), s.nameB)), "applicant B listed under Applicants");
    check((await page.getByText("Hospital asked for more candidates").count()) === 0, "no more-candidates banner before a request");

    // 2. Forward one applicant -> moves to With hospital
    await rowIn(section(page, "applicants"), s.nameA).locator('input[type="checkbox"]').check();
    await section(page, "applicants").getByRole("button", { name: /Forward selected/ }).click();
    check(await visible(rowIn(section(page, "hospital"), s.nameA)), "forwarded applicant appears under With hospital");
    check(await gone(rowIn(section(page, "applicants"), s.nameA)), "forwarded applicant left Applicants");

    // 3. Recommend from Suggestions -> With hospital
    const sugRow = rowIn(section(page, "suggestions"), s.nameS);
    check(await visible(sugRow), "suggested professional listed under Suggestions");
    await sugRow.locator('input[type="checkbox"]').check();
    await section(page, "suggestions").getByRole("button", { name: /Recommend and send/ }).click();
    check(await visible(rowIn(section(page, "hospital"), s.nameS)), "recommended professional appears under With hospital");
    check(await gone(rowIn(section(page, "suggestions"), s.nameS)), "recommended professional left Suggestions");

    // 4. Banner after the hospital asks for more
    const more = await apiCall(s.facilityToken, "POST", `/facility/jobs/${s.jobId}/request-more-candidates`);
    check(more.status === 200, `facility request-more accepted (${more.status})`);
    await openCandidates(page, s.jobId);
    check(await visible(page.getByText("Hospital asked for more candidates")), "more-candidates banner shown after a request");
    for (const w of [1440, 768, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(200);
      await noHorizontalScroll(page, `job candidates tab @${w}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // 5. /applications is the PLATFORM_REVIEW queue; reject from it
    await page.goto(`${DASH}/applications?search=${encodeURIComponent(s.tag)}`);
    const queue = page.locator(".queueTable");
    check(await visible(rowIn(queue, s.nameB)), "/applications lists the applicant still in platform review");
    check((await rowIn(queue, s.nameA).count()) === 0, "/applications hides the forwarded applicant");
    const pills = await queue.locator("tbody .statusPill").allTextContents();
    check(pills.length > 0 && pills.every((t) => t.trim() === "Platform review"), `/applications rows are all Platform review (${[...new Set(pills)].join(", ")})`);
    await page.goto(`${DASH}/applications`);
    const allPills = await page.locator(".queueTable tbody .statusPill").allTextContents();
    check(allPills.every((t) => t.trim() === "Platform review"), "/applications default view shows only Platform review");
    for (const w of [1440, 768, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(200);
      await noHorizontalScroll(page, `/applications @${w}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${DASH}/applications?search=${encodeURIComponent(s.tag)}`);
    await rowIn(page.locator(".queueTable"), s.nameB).getByRole("button", { name: "Reject" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reject candidate" }).click();
    check(await gone(rowIn(page.locator(".queueTable"), s.nameB)), "rejected applicant leaves the queue");
    const cands = await apiCall(s.adminToken, "GET", `/admin/jobs/${s.jobId}/candidates`);
    const b = (cands.json?.items || []).find((c) => c.doctor.fullName === s.nameB);
    check(b?.status === "NOT_SELECTED", `rejected applicant is NOT_SELECTED (${b?.status})`);

    // 6. Profile page: Recommend for a job
    await page.goto(`${DASH}/healthcare-database/${s.profileId}`);
    await page.getByRole("button", { name: "Recommend for a job" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Search published jobs").fill(s.jobTitle);
    await dlg.getByRole("button", { name: "Search" }).click();
    const jobSelect = dlg.getByLabel("Job", { exact: true });
    await page.waitForFunction((id) => !!document.querySelector(`option[value="${id}"]`), s.jobId, { timeout: 8000 }).catch(() => {});
    await jobSelect.selectOption(s.jobId);
    await dlg.getByRole("button", { name: "Recommend and send" }).click();
    check(await visible(page.getByText(`Recommended for "${s.jobTitle}"`)), "profile page confirms the recommendation");
    const after = await apiCall(s.adminToken, "GET", `/admin/jobs/${s.jobId}/candidates`);
    const p = (after.json?.items || []).find((c) => c.doctor.fullName === s.nameP);
    check(p?.source === "RECOMMENDED" && p?.status === "FORWARDED", `profile professional is a RECOMMENDED, FORWARDED candidate (${p?.source}/${p?.status})`);
    for (const w of [1440, 768, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(200);
      await noHorizontalScroll(page, `profile page @${w}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // 7. Close job
    await page.goto(`${DASH}/jobs/${s.jobId}`);
    await page.getByRole("button", { name: "Close job" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, close job" }).click();
    check(await visible(page.getByText("This job is closed")), "Close job closes the job");
  } catch (err) {
    console.log(`FAIL: unexpected error: ${err.message.split("\n")[0]}`);
    failed += 1;
    await page.screenshot({ path: path.join(ROOT, "scripts/e2e/p9-admin-failure.png"), fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nALL P9 ADMIN CHECKS PASSED");
  process.exit(failed ? 1 : 0);
})();
