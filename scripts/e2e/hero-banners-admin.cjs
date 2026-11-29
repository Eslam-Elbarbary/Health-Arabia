/**
 * Dashboard "Home banners" page: nav, add, edit, link validation, photo upload, publish, reorder, hide,
 * unsaved-changes guard, delete, no horizontal overflow at 1440/768/390.
 * Needs: API on :4000, dashboard dev server on :5173.
 * Run: node scripts/e2e/hero-banners-admin.cjs
 * Test slides are titled "ZZ HB ..." and removed at the end with their uploaded files. Other slides are not changed
 * (their order is restored).
 */
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const DASH = process.env.DASH || "http://localhost:5173";
const API = process.env.API || "http://localhost:4000/api";
const PHOTO = path.join(ROOT, "apps/web/public/images/home/healthcare-team-desktop.png");
const DRAFT_ID = "01a1ac35-d926-76fe-ac1d-c05a7a61d254";

let failed = 0;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
  if (!ok) failed += 1;
}

function helper(args, extraEnv = {}) {
  return spawnSync("npx", ["tsx", path.join(ROOT, "scripts/e2e/hero-banners-admin-seed.ts"), ...args], {
    cwd: path.join(ROOT, "apps/api"),
    shell: true,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, ...extraEnv },
  });
}

function seed() {
  const r = helper(["setup"]);
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith("HBSEED "));
  if (!line) {
    console.error(r.stdout, r.stderr);
    throw new Error("seed failed");
  }
  return JSON.parse(line.slice("HBSEED ".length));
}

function cleanup(payload) {
  const r = helper(["cleanup"], { HB_CLEANUP: JSON.stringify(payload) });
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith("HBCLEAN "));
  if (!line) console.error(r.stdout, r.stderr);
  check(!!line, `cleanup ran ${line ? line.slice(8) : ""}`);
}

async function apiGet(token) {
  const res = await fetch(`${API}/admin/content/hero-slides`, { headers: { Authorization: `Bearer ${token}` } });
  return (await res.json()).data;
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

(async () => {
  const s = seed();
  const tag = String(Date.now()).slice(-6);
  const titleOne = `ZZ HB One ${tag}`;
  const titleTwo = `ZZ HB Two ${tag}`;
  const fileIds = new Set();
  const before = await apiGet(s.adminToken);
  const draftBefore = before.find((x) => x.id === DRAFT_ID);

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "ha_admin_session", value: s.adminToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(`page error: ${e.message}`));
  const card = (title) => page.locator('[data-testid="slide-card"]', { hasText: title });
  const form = page.locator('[data-testid="slide-form"]');
  const toast = page.locator(".floatingToast");

  try {
    // Nav + page
    await page.goto(`${DASH}/overview`);
    const sidebar = page.getByRole("navigation", { name: "Admin Navigation" });
    await sidebar.waitFor({ timeout: 15000 });
    const group = sidebar.getByRole("button", { name: /^Website/ });
    if ((await group.getAttribute("aria-expanded")) !== "true") await group.click();
    const nav = sidebar.getByText("Home banners", { exact: true });
    await nav.waitFor({ timeout: 5000 });
    check(true, "Home banners is in the Website & platform nav group");
    await nav.click();
    await page.getByRole("heading", { name: "Home banners", level: 1 }).waitFor({ timeout: 10000 });
    check(new URL(page.url()).pathname === "/home-banners", "sidebar link opens /home-banners");
    check(await page.getByText(/shown on the home page in the order below/).isVisible(), "order help text shown");
    check(await page.getByText(/standard banner/).first().isVisible(), "standard banner fallback explained");
    await page.locator(".tableLoadingState").waitFor({ state: "detached", timeout: 10000 }).catch(() => undefined);

    // Add slide
    await page.getByRole("button", { name: "Add slide" }).click();
    await form.waitFor();
    check(await form.getByText("Save the slide first").isVisible(), "new slide: photos wait until first save");
    await page.fill("#hb-title", titleOne);
    check((await form.locator(".hbCount").first().textContent()).trim() === `${titleOne.length}/120`, "title counter shown");
    await form.getByRole("button", { name: "Save slide" }).click();
    await card(titleOne).waitFor({ timeout: 10000 });
    check(await card(titleOne).getByText("Hidden", { exact: true }).isVisible(), "new slide card is Hidden");
    check(await card(titleOne).getByText("No photo yet").isVisible(), "card shows No photo yet");
    await form.getByRole("heading", { name: "Edit slide" }).waitFor();
    check(true, "form switches to Edit slide after adding");

    // Edit text + link validation
    await page.fill("#hb-body", "ZZ test description for the banner.");
    await page.fill("#hb-primary-label", "Find jobs");
    await page.fill("#hb-primary-href", "jobs");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    const linkErr = page.locator("#hb-primary-href-err");
    await linkErr.waitFor({ timeout: 5000 }).catch(() => undefined);
    check(/must start with \//.test((await linkErr.textContent().catch(() => "")) || ""), "bad link shows error next to the field");
    await page.fill("#hb-primary-href", "");
    await page.fill("#hb-secondary-label", "Contact");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    const pairErr = page.locator("#hb-primary-href-err");
    check(/needs both its text and its link/.test((await pairErr.textContent().catch(() => "")) || ""), "button text without link shows error");
    await page.fill("#hb-primary-href", "/jobs");
    await page.fill("#hb-secondary-href", "https://example.com/contact");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await toast.filter({ hasText: "Slide saved." }).waitFor({ timeout: 10000 });
    let one = (await apiGet(s.adminToken)).find((x) => x.title === titleOne);
    check(one && one.body === "ZZ test description for the banner." && one.primaryHref === "/jobs" && one.secondaryHref === "https://example.com/contact", "text and links saved");

    // Server-side check: publish without photo is blocked in the UI
    await card(titleOne).getByRole("button", { name: "Show on website" }).click();
    check(await page.getByText(/needs a desktop photo before it can be shown/).isVisible(), "publish without desktop photo explained");

    // Upload desktop photo
    await page.setInputFiles("#hb-desktop-file", PHOTO);
    await form.locator('[data-testid="photo-desktop"] .hbPhotoPreview img').waitFor({ timeout: 20000 });
    await card(titleOne).locator(".hbThumb img").waitFor({ timeout: 10000 });
    const loaded = await card(titleOne).locator(".hbThumb img").evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false);
    check(loaded, "desktop photo preview and card thumbnail load");
    one = (await apiGet(s.adminToken)).find((x) => x.title === titleOne);
    if (one?.desktopImage) fileIds.add(one.desktopImage.id);
    check(!!one?.desktopImage, "desktop photo saved");

    // Width checks with the form open
    for (const w of [1440, 768, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(250);
      await noHorizontalScroll(page, `form open @${w}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Close form, publish
    await form.getByRole("button", { name: "Close" }).click();
    await form.waitFor({ state: "detached" });
    await card(titleOne).getByRole("button", { name: "Show on website" }).click();
    await card(titleOne).getByText("Published", { exact: true }).waitFor({ timeout: 10000 });
    one = (await apiGet(s.adminToken)).find((x) => x.title === titleOne);
    check(one?.isPublished === true, "slide published");

    // Remove desktop photo while published is refused
    await card(titleOne).getByRole("button", { name: /Edit slide/ }).click();
    await form.locator('[data-testid="photo-desktop"]').getByRole("button", { name: "Remove" }).click();
    check(await form.getByText(/needs a desktop photo. Hide the slide first/).isVisible(), "removing desktop photo of a published slide explained");

    // Unsaved-changes guard
    await page.fill("#hb-title", `${titleOne} changed`);
    await form.getByRole("button", { name: "Close" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.waitFor({ timeout: 5000 });
    check(await dialog.getByText("Leave without saving?").isVisible(), "unsaved guard asks before closing");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    check(await form.isVisible(), "Keep editing keeps the form");
    await form.getByRole("button", { name: "Close" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Leave without saving" }).click();
    await form.waitFor({ state: "detached" });
    one = (await apiGet(s.adminToken)).find((x) => x.id === one.id);
    check(one.title === titleOne, "discarded change was not saved");

    // Second slide + reorder
    await page.getByRole("button", { name: "Add slide" }).click();
    await page.fill("#hb-title", titleTwo);
    await form.getByRole("button", { name: "Save slide" }).click();
    await card(titleTwo).waitFor({ timeout: 10000 });
    await form.getByRole("button", { name: "Close" }).click();
    const idx = async () => {
      const titles = await page.locator('[data-testid="slide-card"] .hbCardTitle').allTextContents();
      return [titles.indexOf(titleOne), titles.indexOf(titleTwo)];
    };
    const [i1, i2] = await idx();
    check(i2 === i1 + 1, "new slide added at the end");
    const reorderDone = page.waitForResponse((r) => r.url().endsWith("/hero-slides/reorder") && r.request().method() === "POST", { timeout: 10000 });
    await card(titleTwo).getByRole("button", { name: /Move slide \d+ up/ }).click();
    check((await reorderDone).status() === 200, "reorder request succeeds");
    await page.waitForFunction(([a, b]) => {
      const t = [...document.querySelectorAll('[data-testid="slide-card"] .hbCardTitle')].map((e) => e.textContent);
      return t.indexOf(b) < t.indexOf(a);
    }, [titleOne, titleTwo], { timeout: 10000 });
    const ordered = (await apiGet(s.adminToken)).map((x) => x.title);
    check(ordered.indexOf(titleTwo) < ordered.indexOf(titleOne), "reorder saved (Two before One)");

    // List width checks
    for (const w of [1440, 768, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(250);
      await noHorizontalScroll(page, `list @${w}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Hide
    await card(titleOne).getByRole("button", { name: "Hide" }).click();
    await card(titleOne).getByText("Hidden", { exact: true }).waitFor({ timeout: 10000 });
    one = (await apiGet(s.adminToken)).find((x) => x.title === titleOne);
    check(one?.isPublished === false, "slide hidden");

    // Delete both with confirm
    for (const t of [titleOne, titleTwo]) {
      await card(t).getByRole("button", { name: "Delete" }).click();
      const d = page.getByRole("alertdialog");
      await d.waitFor();
      check(await d.getByText(/The photos are kept/).isVisible(), `delete confirm says photos are kept (${t.slice(0, 9)})`);
      await d.getByRole("button", { name: "Delete slide" }).click();
      await card(t).waitFor({ state: "detached", timeout: 10000 });
    }
    const after = await apiGet(s.adminToken);
    check(!after.some((x) => x.title.startsWith("ZZ HB")), "test slides deleted");
    const draftAfter = after.find((x) => x.id === DRAFT_ID);
    check(!draftBefore || (draftAfter && draftAfter.isPublished === draftBefore.isPublished && draftAfter.title === draftBefore.title), "existing draft slide untouched");
  } catch (e) {
    failed += 1;
    console.log(`FAIL: ${e.message.split("\n")[0]}`);
    await page.screenshot({ path: path.join(ROOT, "scripts/e2e/hero-banners-admin-fail.png") }).catch(() => undefined);
  } finally {
    await browser.close();
    cleanup({ adminToken: s.adminToken, order: s.order, fileIds: [...fileIds] });
    console.log(failed ? `\n${failed} FAILED` : "\nALL HOME BANNER ADMIN CHECKS PASSED");
    process.exitCode = failed ? 1 : 0;
  }
})();
