/**
 * Dashboard redesign phase 3: Talent pool (/healthcare-database) and the professional profile page.
 * Covers: sidebar item, redirects from the old /healthcare-lists URLs, lists panel (create, rename, delete),
 * quick filter + chip removal, More filters drawer, save / run a search, add to list from a selection,
 * remove from list, recommend to a job with a skipped member, profile page actions, no raw enum text,
 * no horizontal overflow at 1440/1024/768.
 * Needs: API on :4000, dashboard dev server on :5173.
 * Run: node scripts/e2e/dashboard-p3.cjs
 * Fixtures are named "ZZ DP3 ..." (dashboard-p3-seed.ts). At the end the job is closed, "ZZ DP3" lists and saved
 * searches deleted, accounts deactivated (deactivatedAt set) and the admin session revoked. Audit rows are kept.
 */
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const DASH = process.env.DASH || "http://localhost:5173";
const API = process.env.API || "http://localhost:4000/api";
const SHOTS = process.env.DP3_SHOTS || "C:/Users/qeema/AppData/Local/Temp/claude/592b4bcd2530d7db/9c6d650e-0a63-407c-afb8-77a961bfbd21/scratchpad";

let failed = 0;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
  if (!ok) failed += 1;
}

function tsx(script, args, extraEnv = {}) {
  return spawnSync("npx", ["tsx", path.join(ROOT, "scripts/e2e", script), ...args], {
    cwd: path.join(ROOT, "apps/api"), shell: true, encoding: "utf8", windowsHide: true, env: { ...process.env, ...extraEnv },
  });
}
function lineWith(r, prefix) {
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith(prefix));
  if (!line) console.error(r.stdout, r.stderr);
  return line ? line.slice(prefix.length) : null;
}
async function apiJson(token, method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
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
      [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 6).map((el) => `${el.tagName}.${el.className}`));
    console.log("  widest:", wide.join(" | "));
  }
}
async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(250);
}
/** Runs `fn` at 1440, 1024 and 768 wide, checking overflow; screenshots at 1440 and 768 when `shot` is given. */
async function atWidths(page, label, shot, fn, fullPage = true) {
  for (const w of [1440, 1024, 768]) {
    await page.setViewportSize({ width: w, height: 900 });
    await settle(page);
    if (fn) await fn(w);
    await noHorizontalScroll(page, `${label} ${w}`);
    if (shot && w !== 1024) await page.screenshot({ path: `${SHOTS}/${shot}-${w}.png`, fullPage });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page);
}
const rowsText = async (page) => (await page.locator(".talentCard .uiTable tbody tr").allInnerTexts()).join("\n");
const rowCount = (page) => page.locator(".talentCard .uiTable tbody tr.uiRowClickable").count();
async function waitRows(page, n) {
  await page.waitForFunction((k) => document.querySelectorAll(".talentCard .uiTable tbody tr.uiRowClickable").length === k && !document.querySelector(".talentCard .tableSpinner"), n, { timeout: 10000 })
    .catch(() => undefined);
  await settle(page);
}
const dialog = (page) => page.locator('[role="dialog"]').last();
const card = (page, title) => page.locator(".uiCard", { has: page.locator(".uiCardTitle", { hasText: title }) });

(async () => {
  const token = lineWith(tsx("admin-token.ts", []), "TOKEN ");
  if (!token) throw new Error("no admin token");
  const seedRaw = lineWith(tsx("dashboard-p3-seed.ts", ["setup"]), "DP3SEED ");
  if (!seedRaw) throw new Error("seed failed");
  const seed = JSON.parse(seedRaw);
  const listName = `ZZ DP3 List ${seed.tag}`;
  const listRenamed = `ZZ DP3 Shortlist ${seed.tag}`;
  const searchName = `ZZ DP3 Search ${seed.tag}`;

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "ha_admin_session", value: token, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  try {
    // ---- Navigation + redirects ----
    await page.goto(`${DASH}/healthcare-database`);
    await page.waitForSelector(".talentLists");
    await settle(page);
    const navText = await page.locator("nav").first().innerText();
    check(/Talent pool/.test(navText), "sidebar has Talent pool");
    check(!/Healthcare lists/.test(navText) && !/Healthcare database/.test(navText), "old Healthcare database / lists items are gone");
    const pro = page.locator(".sidebarNav, nav").getByText("Professionals").first();
    check((await pro.count()) > 0, "Professionals group present");
    check((await page.locator("h1.pageHeaderTitle").innerText()).trim() === "Talent pool", "page title Talent pool");

    await page.goto(`${DASH}/healthcare-lists`);
    await page.waitForURL((u) => u.pathname === "/healthcare-database" && !u.search.includes("list="));
    check(true, "/healthcare-lists redirects to /healthcare-database");
    await page.goto(`${DASH}/healthcare-lists/${seed.seedListId}`);
    await page.waitForURL((u) => u.pathname === "/healthcare-database" && u.searchParams.get("list") === seed.seedListId);
    await waitRows(page, 1);
    check((await page.locator(".talentListBtnOn").innerText()).includes(seed.seedListName), "/healthcare-lists/:id opens that list in the Talent pool");
    check((await rowsText(page)).includes(seed.ok1.name), "seed list shows its member");

    // ---- Lists panel: create + rename ----
    await page.goto(`${DASH}/healthcare-database`);
    await page.waitForSelector(".talentLists");
    await page.locator(".talentNewList").click();
    await page.fill("#talent-name", listName);
    await dialog(page).getByRole("button", { name: "Create list" }).click();
    await page.waitForURL((u) => !!u.searchParams.get("list"));
    const newListId = new URL(page.url()).searchParams.get("list");
    await page.waitForSelector(`.talentListBtnOn:has-text("${listName}")`);
    check(true, "new list created and opened");
    await waitRows(page, 0);
    check((await page.locator(".talentCard .uiTableState").innerText()).includes("This list is empty"), "new list is empty");
    const row = page.locator(".talentListRow", { hasText: listName });
    await row.hover();
    await row.locator(".talentListMore").click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.fill("#talent-name", listRenamed);
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await page.waitForSelector(`.talentListBtnOn:has-text("${listRenamed}")`);
    check(true, "list renamed");

    // ---- Search, quick filter chip, chip removal ----
    await page.locator(".talentListBtn", { hasText: "Whole pool" }).click();
    await page.waitForURL((u) => !u.searchParams.get("list"));
    await page.fill('input[aria-label="Search professionals"]', `DP3 Doctor`);
    await page.fill('input[aria-label="Search professionals"]', `${seed.tag}`);
    await page.waitForURL((u) => u.searchParams.get("q") === seed.tag);
    await waitRows(page, 3);
    check((await rowCount(page)) === 3, `search by tag finds the 3 approved (got ${await rowCount(page)})`);
    check(!(await rowsText(page)).includes(seed.pending.name), "talent pool shows approved professionals only (pending one hidden)");
    const headers = (await page.locator(".talentCard .uiTable thead th").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    check(headers.map((h) => h.toLowerCase()).join(",") === "professional,type · specialty,experience,residence,availability,registration,lists", `columns: ${headers.join(", ")}`);
    await page.locator(".talentChipBtn", { hasText: "Availability" }).click();
    await page.locator(".talentPopover label", { hasText: /^Available$/ }).click();
    await page.waitForURL((u) => u.searchParams.get("available") === "true");
    await waitRows(page, 2);
    check((await rowCount(page)) === 2 && !(await rowsText(page)).includes(seed.away.name), "Availability chip filters out the unavailable one");
    await page.keyboard.press("Escape");
    const chip = page.locator(".talentActiveChips .appsFilterChip", { hasText: "Available" });
    check((await chip.count()) === 1, "active filter chip shown");
    await chip.getByRole("button").click();
    await page.waitForURL((u) => !u.searchParams.get("available"));
    await waitRows(page, 3);
    check((await rowCount(page)) === 3, "removing the chip restores the results");
    check((await page.locator(`.talentCard tr:has-text("${seed.ok1.name}")`).innerText()).includes(seed.seedListName.slice(0, 10)), "row shows list tags");
    await noRawEnums(page, "talent pool");

    // ---- Save + run a search ----
    await page.getByRole("button", { name: "Save this search" }).click();
    await page.fill("#talent-name", searchName);
    await dialog(page).getByRole("button", { name: "Save search" }).click();
    await page.waitForURL((u) => !!u.searchParams.get("saved"));
    check((await page.locator(".jobNotice").innerText()).includes(`Saved search “${searchName}”`), "search saved");
    await page.locator(".talentClearAll").click();
    await page.waitForURL((u) => !u.searchParams.get("q") && !u.searchParams.get("saved"));
    await page.locator(".talentSavedBtn").click();
    await page.locator(".talentSavedRun", { hasText: searchName }).click();
    await page.waitForURL((u) => u.searchParams.get("q") === seed.tag && !!u.searchParams.get("saved"));
    await waitRows(page, 3);
    check((await rowCount(page)) === 3, "running the saved search restores its results");
    check((await page.inputValue('input[aria-label="Search professionals"]')) === seed.tag, "search box filled from the saved search");

    // ---- Add to list from selection ----
    await page.locator(`.talentCard tr:has-text("${seed.ok1.name}") input[type=checkbox]`).check();
    await page.locator(`.talentCard tr:has-text("${seed.ok2.name}") input[type=checkbox]`).check();
    await page.waitForSelector(".uiActionBar");
    check((await page.locator(".uiActionBar").innerText()).includes("2 professionals selected"), "ActionBar shows 2 selected");
    check((await page.locator(".uiActionBar").getByRole("button", { name: "Remove from list" }).count()) === 0, "no Remove from list without an open list");
    await page.locator(".uiActionBar").getByRole("button", { name: "Add to list" }).click();
    await dialog(page).locator(".talentChoice", { hasText: listRenamed }).click();
    await dialog(page).getByRole("button", { name: "Add to list" }).click();
    await page.waitForFunction(() => /Added 2 to/.test(document.querySelector(".jobNotice")?.textContent || ""));
    check(true, "added 2 to the list");
    check((await page.locator(".talentListRow", { hasText: listRenamed }).locator(".talentListCount").innerText()).trim() === "2", "list count updates to 2");

    // ---- Open the list, select both (screenshot), remove one ----
    await page.locator(".talentListBtn", { hasText: listRenamed }).click();
    await page.waitForURL((u) => u.searchParams.get("list") === newListId);
    await waitRows(page, 2);
    check((await rowCount(page)) === 2, "list shows its 2 members (search kept)");
    await page.locator('.talentCard thead input[type=checkbox]').check();
    await page.waitForSelector(".uiActionBar");
    check((await page.locator(".uiActionBar").getByRole("button", { name: "Remove from list" }).count()) === 1, "Remove from list offered when a list is open");
    await noRawEnums(page, "talent pool list");
    await atWidths(page, "talent pool list", "p3-talent-list", async (w) => {
      if (w <= 1024) check(await page.locator(".talentListPicker").isVisible(), `list picker shown at ${w}`);
      else check(await page.locator(".talentLists").isVisible(), `lists panel shown at ${w}`);
    }, false);
    await page.locator(".uiActionBar").getByRole("button", { name: "Clear selection" }).click();
    await page.locator(`.talentCard tr:has-text("${seed.ok2.name}") input[type=checkbox]`).check();
    await page.locator(".uiActionBar").getByRole("button", { name: "Remove from list" }).click();
    await dialog(page).getByRole("button", { name: "Remove from list" }).click();
    await waitRows(page, 1);
    check((await rowCount(page)) === 1 && !(await rowsText(page)).includes(seed.ok2.name), "removed one member from the list");
    const members = await apiJson(token, "GET", `/admin/healthcare/lists/${newListId}`);
    check(members.json?.list?.memberCount === 1, `API: list has 1 member (got ${members.json?.list?.memberCount})`);

    // ---- More filters drawer ----
    await page.locator(".talentMoreBtn").click();
    await page.waitForSelector(".talentDrawer");
    await atWidths(page, "more filters", "p3-filters", null, false);
    await page.fill('input[aria-label="Minimum years of experience"]', "5");
    await page.locator(".talentDrawer").getByRole("button", { name: "Apply filters" }).click();
    await page.waitForURL((u) => u.searchParams.get("minYears") === "5");
    check((await page.locator(".talentActiveChips").innerText()).includes("Experience from 5 years"), "drawer filter shows as a chip");
    check((await page.locator(".talentMoreBtn .talentChipValue").innerText()).trim() === "1", "More filters shows its count");

    // ---- Recommend to a job (one skipped) ----
    await page.goto(`${DASH}/healthcare-database?q=${seed.tag}`);
    await waitRows(page, 4);
    await page.locator(`.talentCard tr:has-text("${seed.ok1.name}") input[type=checkbox]`).check();
    await page.locator(`.talentCard tr:has-text("${seed.away.name}") input[type=checkbox]`).check();
    await page.locator(".uiActionBar").getByRole("button", { name: "Recommend to a job" }).click();
    await page.fill('input[aria-label="Search live jobs"]', seed.jobTitle);
    await dialog(page).locator(".talentChoice", { hasText: seed.jobTitle }).waitFor();
    await dialog(page).locator(".talentChoice", { hasText: seed.jobTitle }).click();
    await dialog(page).getByRole("button", { name: "Continue" }).click();
    check((await dialog(page).innerText()).includes(`Send 2 professionals to ${seed.hospitalName}`), "confirm names the count and hospital");
    check((await dialog(page).innerText()).includes("anonymously"), "confirm says they appear anonymously");
    await dialog(page).getByRole("button", { name: "Send to hospital" }).click();
    await dialog(page).locator(".jobNotice").waitFor();
    const recMsg = await dialog(page).locator(".jobNotice").innerText();
    check(recMsg.includes("1 sent, 1 skipped (1 not available)"), `recommend result: ${recMsg.trim()}`);
    await dialog(page).getByRole("button", { name: "Done" }).click();
    const cands = await apiJson(token, "GET", `/admin/jobs/${seed.jobId}/candidates`);
    const candIds = (cands.json?.items || []).map((c) => c.doctor.id);
    check(candIds.includes(seed.ok1.doctorId) && !candIds.includes(seed.away.doctorId), "API: available one recommended, unavailable one skipped");

    // ---- Profile page ----
    await page.locator(`.talentCard tr:has-text("${seed.ok1.name}")`).click();
    await page.waitForURL(new RegExp(`/healthcare-database/${seed.ok1.doctorId}`));
    await page.waitForSelector(".talentProfilePage .uiCard");
    await settle(page);
    for (const t of ["Actions", "Lists", "Professional details", "Applications and candidacies", "Experience and education", "Licences and languages", "Documents", "Activity"]) {
      check((await card(page, t).count()) > 0, `profile card "${t}"`);
    }
    check((await card(page, "Applications and candidacies").innerText()).includes(seed.jobTitle), "candidacy listed with the job");
    check((await card(page, "Applications and candidacies").innerText()).includes("With hospital"), "candidacy status shown as a pill label");
    check((await card(page, "Lists").innerText()).includes(listRenamed), "profile lists the list");
    check((await card(page, "Activity").innerText()).includes("Recommended to a job"), "activity shows the recommendation");
    check((await page.locator(".pageHeaderSection").innerText()).includes("Approved"), "header shows registration pill");
    await noRawEnums(page, "profile");
    await atWidths(page, "profile", "p3-profile");
    await card(page, "Actions").getByRole("button", { name: "Recommend to a job" }).click();
    await page.fill('input[aria-label="Search live jobs"]', seed.jobTitle);
    await dialog(page).locator(".talentChoice", { hasText: seed.jobTitle }).click();
    await dialog(page).getByRole("button", { name: "Continue" }).click();
    await dialog(page).getByRole("button", { name: "Send to hospital" }).click();
    await dialog(page).locator(".jobNotice").waitFor();
    check((await dialog(page).locator(".jobNotice").innerText()).includes("0 sent, 1 skipped (1 already a candidate)"), "profile recommend: already a candidate is skipped");
    await dialog(page).getByRole("button", { name: "Done" }).click();
    await card(page, "Actions").getByRole("button", { name: "Add to list" }).click();
    await dialog(page).locator(".talentChoice", { hasText: seed.seedListName }).click();
    await dialog(page).getByRole("button", { name: "Add to list" }).click();
    const already = await page.waitForFunction(() => /already in the list/.test(document.querySelector(".jobNotice")?.textContent || ""), null, { timeout: 8000 }).then(() => true).catch(() => false);
    check(already, "profile add to list: already in the list");
    await card(page, "Lists").getByRole("button", { name: `Remove from ${listRenamed}` }).click();
    await dialog(page).getByRole("button", { name: "Remove" }).click();
    await page.waitForFunction((n) => !document.querySelector(".talentProfileLists")?.textContent?.includes(n), listRenamed);
    check(true, "profile: removed from a list");

    await page.goto(`${DASH}/healthcare-database/${seed.pending.doctorId}`);
    await page.waitForSelector(".talentProfilePage .uiCard");
    check((await card(page, "Actions").innerText()).includes("Open registration review"), "pending professional: open registration review");
    check(await card(page, "Actions").getByRole("button", { name: "Add to list" }).isDisabled(), "pending professional: actions disabled");
    await noRawEnums(page, "pending profile");

    // ---- Delete the list (confirm says professionals are not deleted) ----
    await page.goto(`${DASH}/healthcare-database?list=${newListId}`);
    await page.waitForSelector(`.talentListBtnOn:has-text("${listRenamed}")`);
    const row2 = page.locator(".talentListRow", { hasText: listRenamed });
    await row2.locator(".talentListMore").click();
    await page.getByRole("menuitem", { name: "Delete list" }).click();
    check((await dialog(page).innerText()).includes("Professionals are not deleted"), "delete confirm: professionals are not deleted");
    await dialog(page).getByRole("button", { name: "Delete list" }).click();
    await page.waitForURL((u) => !u.searchParams.get("list"));
    check((await page.locator(".talentListRow", { hasText: listRenamed }).count()) === 0, "list deleted");
    const prof = await apiJson(token, "GET", `/admin/healthcare/profiles/${seed.ok1.doctorId}`);
    check(prof.status === 200, "professional still exists after the list is deleted");

    // ---- Delete the saved search ----
    await page.locator(".talentSavedBtn").click();
    await page.getByRole("button", { name: `Delete ${searchName}` }).click();
    await dialog(page).getByRole("button", { name: "Delete search" }).click();
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    const saved = await apiJson(token, "GET", "/admin/healthcare/saved-searches");
    check(!(saved.json?.data || []).some((s) => s.name === searchName), "saved search deleted");

    check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.join(" | ")}` : ""}`);
  } catch (e) {
    failed += 1;
    console.error("FAIL: unexpected error", e);
    await page.screenshot({ path: `${SHOTS}/p3-error.png`, fullPage: true }).catch(() => undefined);
  } finally {
    await browser.close();
    const clean = lineWith(tsx("dashboard-p3-seed.ts", ["cleanup"], { DP3_CLEANUP: JSON.stringify({ jobIds: [seed.jobId], tag: seed.tag }) }), "DP3CLEAN ");
    check(!!clean, `cleanup ran ${clean || ""}`);
    lineWith(tsx("admin-token.ts", ["--revoke", token]), "revoked");
    console.log(failed ? `\n${failed} CHECK(S) FAILED` : "\nALL DASHBOARD P3 CHECKS PASSED");
    process.exitCode = failed ? 1 : 0;
  }
})();
