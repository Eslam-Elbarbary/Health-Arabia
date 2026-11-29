/**
 * Dashboard redesign phase 1: sidebar groups + badges, Applications list (tabs, counts, row click, selection
 * + ActionBar, URL state), Application page (stepper, actions, forward, reject with internal note, next
 * application), no raw enum codes, no horizontal overflow at 1440/1024/768.
 * Needs: API on :4000, dashboard dev server on :5173.
 * Run: node scripts/e2e/dashboard-p1.cjs
 * Fixtures are named "ZZ DP1 ..." (created by dashboard-p1-seed.ts). At the end the fixture job is closed,
 * fixture accounts are deactivated and sessions removed. Audit rows are never deleted.
 */
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const DASH = process.env.DASH || "http://localhost:5173";
const API = process.env.API || "http://localhost:4000/api";
const SHOTS = process.env.DP1_SHOTS || "C:/Users/qeema/AppData/Local/Temp/claude/592b4bcd2530d7db/9c6d650e-0a63-407c-afb8-77a961bfbd21/scratchpad";
const RAW_ENUM = /\b[A-Z]{2,}(?:_[A-Z]+)+\b/g;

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

(async () => {
  const token = lineWith(tsx("admin-token.ts", []), "TOKEN ");
  if (!token) throw new Error("no admin token");
  const seedRaw = lineWith(tsx("dashboard-p1-seed.ts", ["setup"]), "DP1SEED ");
  if (!seedRaw) throw new Error("seed failed");
  const seed = JSON.parse(seedRaw);
  const [fwd, rej] = seed.apps;
  const tag = fwd.name.split(" ").pop();

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "ha_admin_session", value: token, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(e.message));

  try {
    // ---- Sidebar ----
    await page.goto(`${DASH}/applications`);
    await page.waitForSelector(".uiTabs");
    await settle(page);
    const groups = await page.locator(".navGroupTitle").allInnerTexts();
    for (const g of ["Hiring", "Healthcare professionals", "Healthcare facilities", "Website", "System"]) check(groups.some((t) => t.trim().toLowerCase() === g.toLowerCase()), `sidebar group "${g}"`);
    check((await page.locator(".navCounterBadge").count()) > 0, "sidebar shows at least one badge (fixtures wait for review)");

    // ---- List: tabs, counts, clean rows ----
    const tabs = page.locator('[role="tab"]');
    const tabTexts = (await tabs.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    check(tabTexts.length === 7, `7 status tabs (${tabTexts.join(" | ")})`);
    for (const l of ["To review", "With hospital", "Selected", "Hired", "Not selected", "Withdrawn", "All"]) {
      check(tabTexts.some((t) => new RegExp(`^${l} \\d+$`).test(t)), `tab "${l}" has a count`);
    }
    check((await page.locator('[role="tab"][aria-selected="true"]').innerText()).startsWith("To review"), "To review is the default tab");
    check((await page.locator(".uiTable tbody button").count()) === 0, "no per-row action buttons");
    check((await page.locator(".uiTable thead input[type=checkbox]").count()) === 1, "checkbox column on To review");
    const headers = (await page.locator(".uiTable thead th").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    check(headers.map((h) => h.toLowerCase()).join(",") === "doctor,job,hospital,status,submitted", `columns: ${headers.join(", ")}`);
    await noRawEnums(page, "list");
    await page.screenshot({ path: `${SHOTS}/p1-apps-list-1440.png`, fullPage: true });

    // ---- Search (kept in URL) ----
    await page.fill('input[aria-label="Search applications"]', `ZZ DP1 Doctor`);
    await page.press('input[aria-label="Search applications"]', "Enter");
    await page.waitForURL(/search=ZZ/);
    await settle(page);
    await page.fill('input[aria-label="Search applications"]', tag);
    await page.press('input[aria-label="Search applications"]', "Enter");
    await page.waitForURL(new RegExp(`search=${tag}`));
    await settle(page);
    const rowCount = await page.locator(".uiTable tbody tr.uiRowClickable").count();
    check(rowCount === 2, `search finds the two fixture applications (got ${rowCount})`);

    // ---- Selection + ActionBar ----
    await page.locator(".uiTable tbody tr").first().locator("input[type=checkbox]").check();
    const bar = page.locator(".uiActionBar");
    check(await bar.isVisible(), "ActionBar appears after selecting a row");
    check((await bar.innerText()).includes("Forward selected (1)"), "ActionBar offers Forward selected (1)");
    await page.locator(".uiTable thead input[type=checkbox]").check();
    check((await bar.innerText()).includes("Forward selected (2)"), "select all -> Forward selected (2)");
    await bar.getByRole("button", { name: "Clear selection" }).click();
    check((await page.locator(".uiActionBar").count()) === 0, "Clear selection hides the ActionBar");

    // ---- Tabs in URL + back navigation ----
    await page.getByRole("tab", { name: /^All/ }).click();
    await page.waitForURL(/status=ALL/);
    await settle(page);
    check((await page.locator(".uiTable thead input[type=checkbox]").count()) === 0, "no checkbox column on All");
    check(page.url().includes(`search=${tag}`), "search kept when switching tab");
    await page.goBack();
    await page.waitForURL((u) => !u.toString().includes("status=ALL"));
    await settle(page);
    check((await page.locator('[role="tab"][aria-selected="true"]').innerText()).startsWith("To review"), "browser back restores the To review tab");

    // ---- Row click opens the application page ----
    await page.locator(".uiTable tbody tr.uiRowClickable", { hasText: fwd.name }).click();
    await page.waitForURL(new RegExp(`/applications/${fwd.applicationId}`));
    await page.waitForSelector(".uiStepper");
    await settle(page);
    check((await page.locator("h1").innerText()).includes(fwd.name), "page title is the doctor's name");
    const steps = (await page.locator(".uiStep .uiStepLabel").allInnerTexts()).map((t) => t.trim());
    check(steps.join(",") === "Applied,Platform review,With hospital,Selected,Identity disclosed,Offer,Hired", `stepper steps: ${steps.join(", ")}`);
    check((await page.locator(".uiStep-current .uiStepLabel").innerText()).trim() === "Platform review", "current step is Platform review");
    check(await page.getByRole("button", { name: "Forward to hospital" }).isVisible(), "Forward to hospital action shown");
    check(await page.getByRole("button", { name: "Reject" }).isVisible(), "Reject action shown");
    const body = await page.locator(".uiDetailMain").innerText();
    check(body.includes("ZZ DP1 MBBS") && body.includes("ZZ DP1 note from the doctor"), "application answers shown");
    check(body.includes("Doctor applied"), "history shows a human label");
    check((await page.locator(".appQueueNav button").count()) === 2, "Previous / Next queue buttons shown");
    await noRawEnums(page, "application page");

    // Back link returns to the filtered list
    await page.locator(".uiBackLink").click();
    await page.waitForURL(new RegExp(`/applications\\?search=${tag}`));
    check(true, "Back link returns to the list with the search kept");

    // ---- Forward from the page ----
    await page.goto(`${DASH}/applications/${fwd.applicationId}`);
    await page.getByRole("button", { name: "Forward to hospital" }).click();
    await page.waitForSelector(".appSuccess");
    check((await page.locator(".appSuccess").innerText()).includes("Sent to"), "forward success message");
    check(await page.getByRole("button", { name: "Open next application" }).isVisible(), "Open next application offered after forward");
    await page.waitForFunction(() => document.querySelector(".uiPageHeaderTitleRow .uiPill")?.textContent === "With hospital");
    const afterFwd = await apiJson(token, "GET", `/admin/applications/${fwd.applicationId}`);
    check(afterFwd.json?.application?.status === "FORWARDED", `API: forwarded (got ${afterFwd.json?.application?.status})`);
    check((await page.locator(".uiStep-current .uiStepLabel").innerText()).trim() === "With hospital", "stepper moves to With hospital");

    // ---- Reject from the page, with an internal note ----
    await page.goto(`${DASH}/applications/${rej.applicationId}`);
    await page.waitForSelector(".uiStepper");
    await settle(page);
    await page.screenshot({ path: `${SHOTS}/p1-apps-detail-1440.png`, fullPage: true });
    for (const w of [1440, 1024, 768]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(200);
      await noHorizontalScroll(page, `application page ${w}`);
    }
    await page.screenshot({ path: `${SHOTS}/p1-apps-detail-768.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByRole("button", { name: "Reject" }).click();
    const dialog = page.locator('[role="alertdialog"]');
    check(await dialog.isVisible(), "Reject asks for confirmation");
    await dialog.locator("textarea").fill("ZZ DP1 internal note");
    await dialog.getByRole("button", { name: "Reject application" }).click();
    await page.waitForSelector(".appSuccess");
    check((await page.locator(".appSuccess").innerText()).includes("rejected"), "reject success message");
    const afterRej = await apiJson(token, "GET", `/admin/applications/${rej.applicationId}`);
    check(afterRej.json?.application?.status === "NOT_SELECTED", `API: not selected (got ${afterRej.json?.application?.status})`);
    check(afterRej.json?.application?.decisionNote === "ZZ DP1 internal note", "API: internal note saved");
    await page.waitForSelector(".uiStepEnd");
    check((await page.locator(".uiStepEnd").innerText()).trim() === "Not selected", "stepper shows Not selected end state");
    check((await page.locator(".uiDetailSide").innerText()).includes("ZZ DP1 internal note"), "internal note shown on the page");

    // ---- Next application navigation ----
    const nextId = afterRej.json?.application?.reviewQueue?.nextId;
    if (nextId) {
      await page.getByRole("button", { name: "Open next application" }).click();
      await page.waitForURL(new RegExp(`/applications/${nextId}`));
      await page.waitForSelector(".uiStepper");
      check(true, "Open next application goes to the next waiting application");
      const nextApp = await apiJson(token, "GET", `/admin/applications/${nextId}`);
      check(nextApp.json?.application?.status === "PLATFORM_REVIEW", "next application is waiting for review");
      await noRawEnums(page, "next application page");
    } else {
      check((await page.locator(".appSuccess").innerText()).includes("No other applications"), "no next application: says so");
    }
    // Header Next/Previous on a waiting page
    const queue = await apiJson(token, "GET", "/admin/applications?status=PLATFORM_REVIEW&limit=10");
    if ((queue.json?.items || []).filter((i) => i.id).length >= 2) {
      const [first, second] = queue.json.items.filter((i) => i.id);
      await page.goto(`${DASH}/applications/${first.id}`);
      await page.waitForSelector(".appQueueNav");
      await page.locator(".appQueueNav").getByRole("button", { name: "Next" }).click();
      await page.waitForURL(new RegExp(`/applications/${second.id}`));
      check(true, "header Next follows the To-review order");
      await page.waitForSelector(".appQueueNav");
      await page.locator(".appQueueNav").getByRole("button", { name: "Previous" }).click();
      await page.waitForURL(new RegExp(`/applications/${first.id}`));
      check(true, "header Previous goes back");
    }

    // ---- List overflow + screenshots ----
    await page.goto(`${DASH}/applications?status=ALL`);
    await page.waitForSelector(".uiTable tbody tr");
    await settle(page);
    await noRawEnums(page, "list (All)");
    for (const w of [1440, 1024, 768]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(`${DASH}/applications`);
      await page.waitForSelector(".uiTable tbody tr");
      await settle(page);
      await noHorizontalScroll(page, `list ${w}`);
      if (w === 768) await page.screenshot({ path: `${SHOTS}/p1-apps-list-768.png`, fullPage: true });
    }
    check(consoleErrors.length === 0, `no page errors${consoleErrors.length ? `: ${consoleErrors.join(" | ")}` : ""}`);
  } catch (e) {
    failed += 1;
    console.error("FAIL: unexpected error", e);
    await page.screenshot({ path: `${SHOTS}/p1-apps-error.png`, fullPage: true }).catch(() => undefined);
  } finally {
    await browser.close();
    const close = await apiJson(token, "POST", `/admin/jobs/${seed.jobId}/close`);
    check(close.status === 200 || close.status === 409, `fixture job closed (status ${close.status})`);
    const clean = lineWith(tsx("dashboard-p1-seed.ts", ["cleanup"], { DP1_CLEANUP: JSON.stringify({ jobId: seed.jobId, sessions: seed.sessions }) }), "DP1CLEAN ");
    check(!!clean, `cleanup ran ${clean || ""}`);
    lineWith(tsx("admin-token.ts", ["--revoke", token]), "revoked");
    console.log(failed ? `\n${failed} CHECK(S) FAILED` : "\nALL DASHBOARD P1 CHECKS PASSED");
    process.exitCode = failed ? 1 : 0;
  }
})();
