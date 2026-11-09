/**
 * Home hero slider check (apps/web/src/components/home/HeroSlider.tsx).
 *  1. No published slides: the static hero from Site content renders (one slide, no controls).
 *  2. Two published slides (the hidden draft is published for the test and a temporary second slide is created):
 *     autoplay advances, pauses on hover, arrows / dots / keyboard arrows work, carousel semantics, reduced motion
 *     has no transform animation and no autoplay, no horizontal overflow and the right <picture> source at
 *     2560/1440/1024/768/430/375, no new console errors.
 * Restores the data at the end, even on failure: the draft is hidden again, the temporary slide, its uploaded
 * file and the test admin session are deleted.
 * Needs: API on :4000, web dev server on :3000. Run: node scripts/e2e/hero-slider.cjs
 * Screenshots: set SHOTS_DIR (defaults to the OS temp folder).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const WEB = "http://localhost:3000";
const API = "http://localhost:4000/api";
const HOME = `${WEB}/?preloader=0`;
const DRAFT_ID = "01a1ac35-d926-76fe-ac1d-c05a7a61d254";
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const WIDTHS = [2560, 1440, 1024, 768, 430, 375];

let failed = 0;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
  if (!ok) failed += 1;
}

// Runs a TypeScript snippet inside apps/api (Prisma + helpers) and returns the line that starts with "OUT ".
// The snippet is written to a temp file; "@api/" in imports points at apps/api.
function apiTsx(code) {
  const apiDir = path.join(ROOT, "apps/api").split(path.sep).join("/");
  const file = path.join(os.tmpdir(), `hero-slider-e2e-${process.pid}-${Date.now()}.ts`);
  fs.writeFileSync(file, code.split('"@api/').join(`"${apiDir}/`));
  const r = spawnSync("npx", ["tsx", JSON.stringify(file)], {
    cwd: path.join(ROOT, "apps/api"),
    shell: true,
    encoding: "utf8",
  });
  fs.rmSync(file, { force: true });
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith("OUT "));
  if (!line) throw new Error(`tsx failed: ${r.stdout}\n${r.stderr}`);
  return line.slice(4);
}

function createAdminSession() {
  return apiTsx(`
    import { prisma } from "@api/src/lib/prisma";
    import { createTestSession } from "@api/test-candidate-pipeline";
    (async () => {
      const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
      console.log("OUT " + (await createTestSession(admin.id)));
      await prisma.$disconnect();
    })();
  `);
}

function cleanupDb(token, fileIds) {
  return apiTsx(`
    import fs from "fs";
    import path from "path";
    import { prisma } from "@api/src/lib/prisma";
    import { env } from "@api/src/config/env";
    import { hashSessionToken } from "@api/src/lib/security";
    (async () => {
      const ids = ${JSON.stringify(fileIds)};
      const files = await prisma.fileAsset.findMany({ where: { id: { in: ids } }, select: { id: true, storageKey: true } });
      for (const f of files) {
        const disk = path.join(env.privateStoragePath, f.storageKey.replace(/^private\\//, ""));
        if (fs.existsSync(disk)) fs.unlinkSync(disk);
      }
      await prisma.fileAsset.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
      ${token ? `await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(${JSON.stringify(token)}) } });` : ""}
      console.log("OUT " + files.length);
      await prisma.$disconnect();
    })();
  `);
}

async function api(token, method, url, body) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function publicSlides() {
  const res = await fetch(`${API}/public/home?locale=en`);
  return (await res.json()).heroSlides ?? [];
}

// Console errors and failed responses, minus the known signed-out /api/auth/me 401
function watchErrors(page, bucket) {
  page.on("pageerror", (e) => bucket.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().includes("/api/auth/me")) bucket.push(`${r.status()} ${r.url()}`);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    if (/status of 401/.test(text)) return;
    if (/status of 4\d\d|status of 5\d\d/.test(text)) return; // reported with its URL by the response listener
    bucket.push(`console: ${text}`);
  });
}

const activeIndex = (page) =>
  page.evaluate(() => [...document.querySelectorAll("[data-hero-slider] [data-state]")].findIndex((s) => s.getAttribute("data-state") === "active"));

async function waitActive(page, index, timeout) {
  try {
    await page.waitForFunction(
      (i) => [...document.querySelectorAll("[data-hero-slider] [data-state]")][i]?.getAttribute("data-state") === "active",
      index,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}

async function noOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

async function fallbackChecks(browser) {
  console.log("\n-- Static hero (no published slides)");
  const errors = [];
  for (const width of [1440, 375]) {
    const context = await browser.newContext({ viewport: { width, height: width < 700 ? 900 : 1000 } });
    const page = await context.newPage();
    watchErrors(page, errors);
    await page.goto(HOME, { waitUntil: "networkidle" });
    const hero = page.locator("[data-hero-slider]");
    check((await hero.getAttribute("data-count")) === "1", `${width}: one static slide`);
    if (width === 1440) {
      check((await page.locator("[data-hero-slider] h1").count()) === 1, "static hero has the page h1");
      check((await page.locator("[data-hero-next], [data-hero-prev], [data-hero-dot]").count()) === 0, "no controls for one slide");
      check((await hero.getAttribute("role")) === null, "no carousel role for one slide");
      check(
        (await page.locator("[data-hero-slider] a", { hasText: "Apply For Free" }).getAttribute("href")) === "/join",
        'primary "Apply For Free" -> /join',
      );
      check(await page.locator("[data-hero-slider]", { hasText: "Trusted healthcare careers" }).isVisible(), "trust line shown");
      const form = page.locator("form[action='/jobs']");
      check((await form.locator("select[name=specialty], select[name=country], select[name=type]").count()) === 3, "search form keeps specialty/country/type");
      check((await form.locator("button[type=submit] svg").count()) === 1, "search button has an icon");
      check(
        (await page.locator("[data-hero-slider] img").first().evaluate((img) => img.getAttribute("fetchpriority"))) === "high",
        "static photo fetchpriority=high",
      );
    }
    const src = await page.locator("[data-hero-slider] img").first().evaluate((img) => img.currentSrc);
    check(src.includes(width <= 640 ? "healthcare-team-mobile" : "healthcare-team-desktop"), `${width}: static picture source (${src.split("/").pop()})`);
    check(await noOverflow(page), `${width}: no horizontal overflow (static)`);
    await page.waitForTimeout(1800);
    await page.screenshot({ path: path.join(SHOTS, `hero3d-${width}.png`) });
    await context.close();
  }
  check(errors.length === 0, `no new console errors (static)${errors.length ? `: ${errors.join(" | ")}` : ""}`);
}

async function sliderChecks(browser, slides) {
  console.log("\n-- Two slides");
  const errors = [];
  const [first] = slides;

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  watchErrors(page, errors);
  await page.goto(HOME, { waitUntil: "networkidle" });
  const hero = page.locator("[data-hero-slider]");
  check((await hero.getAttribute("data-count")) === "2", "two slides rendered");
  check((await hero.getAttribute("aria-roledescription")) === "carousel", 'aria-roledescription="carousel"');
  const groups = await page.$$eval("[data-hero-slider] [data-state]", (els) =>
    els.map((el) => ({ role: el.getAttribute("role"), label: el.getAttribute("aria-label"), inert: el.hasAttribute("inert"), hidden: el.getAttribute("aria-hidden") })),
  );
  check(groups[0].role === "group" && groups[0].label === "1 of 2" && groups[1].label === "2 of 2", 'slides role="group" with "n of m" labels');
  check(!groups[0].inert && groups[1].inert && groups[1].hidden === "true", "inactive slide is inert and aria-hidden");
  check((await page.locator("[data-hero-slider] h1").count()) === 1, "one h1 (first slide)");
  const imgs = await page.$$eval("[data-hero-slider] img", (els) => els.map((el) => ({ fp: el.getAttribute("fetchpriority"), loading: el.getAttribute("loading") })));
  check(imgs[0].fp === "high" && imgs[1].loading === "lazy", "first image fetchpriority=high, others lazy");

  // Parallax: a mouse move over the hero sets --px/--py
  await page.mouse.move(1100, 300);
  await page.mouse.move(1200, 350, { steps: 4 });
  await page.waitForTimeout(100);
  const px = await hero.evaluate((el) => Number(el.style.getPropertyValue("--px")));
  check(px > 0.2, `pointer parallax sets --px (${px})`);

  // Hover pauses autoplay
  check(await hero.evaluate((el) => !el.hasAttribute("data-playing")), "hover pauses autoplay");
  await page.waitForTimeout(7200);
  check((await activeIndex(page)) === 0, "still on slide 1 after 7.2s of hover");

  // Autoplay resumes and advances after 6.5s
  await page.mouse.move(700, 960); // over the stats band, outside the hero
  check(await waitActive(page, 1, 8500), "autoplay advances to slide 2");

  // Arrows
  await page.locator("[data-hero-prev]").click();
  check(await waitActive(page, 0, 2000), "previous arrow -> slide 1");
  await page.locator("[data-hero-next]").click();
  check(await waitActive(page, 1, 2000), "next arrow -> slide 2");
  await page.locator("[data-hero-next]").click();
  check(await waitActive(page, 0, 2000), "next arrow wraps -> slide 1");

  // Dots
  await page.locator("[data-hero-dot='1']").click();
  check(await waitActive(page, 1, 2000), "dot 2 -> slide 2");
  check((await page.locator("[data-hero-dot='1']").getAttribute("aria-current")) === "true", "active dot has aria-current");

  // Keyboard (focus is inside the slider)
  await page.locator("[data-hero-next]").focus();
  await page.keyboard.press("ArrowLeft");
  check(await waitActive(page, 0, 2000), "ArrowLeft -> slide 1");
  await page.keyboard.press("ArrowRight");
  check(await waitActive(page, 1, 2000), "ArrowRight -> slide 2");

  // Pause button stops autoplay
  await page.locator("[data-hero-toggle]").click();
  await page.locator("body").click({ position: { x: 5, y: 980 } });
  await page.mouse.move(700, 960);
  check(await hero.evaluate((el) => !el.hasAttribute("data-playing")), "pause button stops autoplay");
  await page.locator("[data-hero-toggle]").click();

  await page.waitForTimeout(1600);
  await page.screenshot({ path: path.join(SHOTS, "hero3d-slides-1440.png") });
  await context.close();

  // Picture source + overflow at each width
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 900 : 1000 } });
    const p = await ctx.newPage();
    watchErrors(p, errors);
    await p.goto(HOME, { waitUntil: "networkidle" });
    const src = await p.locator("[data-hero-slider] img").first().evaluate((img) => img.currentSrc);
    const expected = width <= 640 && first.mobileImageUrl ? first.mobileImageUrl : first.desktopImageUrl;
    check(src.endsWith(expected), `${width}: first slide picture source is the ${expected === first.desktopImageUrl ? "desktop" : "mobile"} image`);
    check(await noOverflow(p), `${width}: no horizontal overflow`);
    if (width === 375) await p.screenshot({ path: path.join(SHOTS, "hero3d-slides-375.png") });
    await ctx.close();
  }

  // Reduced motion: no transforms on slides, no transform animations, no autoplay
  const rctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  const rp = await rctx.newPage();
  watchErrors(rp, errors);
  await rp.goto(HOME, { waitUntil: "networkidle" });
  const rhero = rp.locator("[data-hero-slider]");
  check(await rhero.evaluate((el) => !el.hasAttribute("data-playing")), "reduced motion: no autoplay");
  await rp.locator("[data-hero-next]").click();
  await rp.waitForTimeout(60);
  const motion = await rp.evaluate(() => {
    const slides = [...document.querySelectorAll("[data-hero-slider] [data-state]")];
    const transforms = slides.map((s) => getComputedStyle(s).transform);
    const anims = document.getAnimations().filter((a) => {
      const target = a.effect && a.effect.target;
      if (!target || !target.closest || !target.closest("[data-hero-slider]")) return false;
      const frames = a.effect.getKeyframes ? a.effect.getKeyframes() : [];
      const props = frames.flatMap((f) => Object.keys(f));
      const isTransition = a.constructor.name === "CSSTransition" ? ["transform", "translate", "scale"].includes(a.transitionProperty) : false;
      return isTransition || props.some((k) => ["transform", "translate", "scale"].includes(k));
    });
    return { transforms, anims: anims.length };
  });
  check(motion.transforms.every((t) => t === "none"), `reduced motion: slides have no transform (${motion.transforms.join(", ")})`);
  check(motion.anims === 0, `reduced motion: no transform animations (${motion.anims})`);
  await rp.mouse.move(700, 960);
  await rp.locator("body").click({ position: { x: 5, y: 980 } });
  const before = await activeIndex(rp);
  await rp.waitForTimeout(7000);
  check((await activeIndex(rp)) === before, "reduced motion: slide does not advance by itself");
  await rctx.close();

  check(errors.length === 0, `no new console errors (slides)${errors.length ? `: ${errors.join(" | ")}` : ""}`);
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  let token = null;
  let tempSlide = null;
  const uploaded = [];
  let draftWasPublished = null;
  try {
    const initial = await publicSlides();
    if (initial.length === 0) await fallbackChecks(browser);
    else console.log(`SKIP: static hero checks (${initial.length} slides already published)`);

    token = createAdminSession();
    const list = await api(token, "GET", "/admin/content/hero-slides");
    const draft = (list.json?.data ?? []).find((s) => s.id === DRAFT_ID);
    if (!draft) throw new Error("draft slide not found");
    draftWasPublished = draft.isPublished;

    const created = await api(token, "POST", "/admin/content/hero-slides", {
      title: "ZZ HERO E2E second slide with a longer title to test wrapping",
      body: "Temporary slide created by scripts/e2e/hero-slider.cjs.",
      trustLine: "Temporary trust line",
      primaryLabel: "Apply For Free",
      primaryHref: "/join",
      secondaryLabel: "Explore Jobs",
      secondaryHref: "/jobs",
    });
    if (created.status !== 201) throw new Error(`create slide failed ${created.status}`);
    tempSlide = created.json.slide.id;
    const png = fs.readFileSync(path.join(ROOT, "apps/web/public/images/home/healthcare-team-mobile.png")).toString("base64");
    const up = await api(token, "POST", `/admin/content/hero-slides/${tempSlide}/image`, {
      kind: "desktop",
      filename: "zz-hero-e2e.png",
      mimeType: "image/png",
      base64Data: png,
    });
    if (up.status !== 201) throw new Error(`upload failed ${up.status} ${JSON.stringify(up.json)}`);
    uploaded.push(up.json.slide.desktopImage.id);
    const pubDraft = await api(token, "PATCH", `/admin/content/hero-slides/${DRAFT_ID}`, { isPublished: true });
    const pubTemp = await api(token, "PATCH", `/admin/content/hero-slides/${tempSlide}`, { isPublished: true });
    if (pubDraft.status !== 200 || pubTemp.status !== 200) throw new Error("publish failed");
    const slides = await publicSlides();
    check(slides.length === 2, `two published slides (${slides.length})`);
    await sliderChecks(browser, slides);
  } catch (error) {
    failed += 1;
    console.log(`FAIL: ${error.message}`);
  } finally {
    // Restore: hide the draft again, delete the temporary slide, its file and the session
    try {
      if (token) {
        if (draftWasPublished === false) await api(token, "PATCH", `/admin/content/hero-slides/${DRAFT_ID}`, { isPublished: false });
        if (tempSlide) await api(token, "DELETE", `/admin/content/hero-slides/${tempSlide}`);
      }
      cleanupDb(token, uploaded);
      const after = await publicSlides();
      check(after.length === 0 || draftWasPublished, `restored: published slides back to ${after.length}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL: cleanup ${error.message}`);
    }
    await browser.close();
  }
  console.log(`\nScreenshots in ${SHOTS}`);
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nALL HERO SLIDER CHECKS PASSED");
  process.exitCode = failed ? 1 : 0;
}

main();
