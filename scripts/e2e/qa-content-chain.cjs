/**
 * Admin content CRUD -> real API -> website (browser). ISOLATED stack only (refuses :4000/:3000/:5173).
 *   API=http://localhost:4100/api WEB=http://localhost:3200 TOKEN=<admin session token> NODE_PATH=<root>/node_modules \
 *     node scripts/e2e/qa-content-chain.cjs [screenshotDir]
 * Writes go through the admin API; every change is then looked for in the rendered website. The public site may cache
 * for up to ~60 s, so each check polls. Test rows are named "ZZ QA ...". Original values are restored where possible.
 */
const { chromium } = require("playwright");
const API = process.env.API || "http://localhost:4100/api";
const WEB = process.env.WEB || "http://localhost:3200";
const TOKEN = process.env.TOKEN;
if (!TOKEN || /:4000|:3000|:5173/.test(API + WEB)) { console.error("Needs TOKEN and an isolated stack."); process.exit(1); }
const tag = String(Date.now()).slice(-6);
let pass = 0, fail = 0;
const check = (n, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + extra}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, path, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Poll a website path until the (visible) text appears or disappears
  async function siteHas(path, text, want = true, tries = 16) {
    for (let i = 0; i < tries; i++) {
      await page.goto(WEB + path, { waitUntil: "domcontentloaded" });
      const html = await page.content();
      if (html.includes(text) === want) return true;
      await sleep(5000);
    }
    return false;
  }

  // ---- 1. Content block (page text) ----
  const blocks = (await call("GET", "/admin/content/blocks?locale=EN")).json?.blocks ?? [];
  const block = blocks.find((b) => ["ABOUT"].includes(b.page) && b.title && b.isPublished) || blocks.find((b) => b.page === "HOME" && b.title && b.isPublished);
  check("admin lists content blocks", blocks.length > 0);
  if (block) {
    const path = block.page === "ABOUT" ? "/about" : "/";
    const newTitle = `ZZ QA block ${tag}`;
    check("admin edits a content block", (await call("PATCH", `/admin/content/blocks/${block.id}`, { title: newTitle })).status === 200);
    check(`block edit appears on ${path}`, await siteHas(path, newTitle));
    await call("PATCH", `/admin/content/blocks/${block.id}`, { title: block.title });
    check("block restored and old text returns", await siteHas(path, newTitle, false));
  }

  // ---- 2. Footer / general settings ----
  const gen = (await call("GET", "/admin/settings/general")).json?.general;
  const tagline = `ZZ QA footer ${tag}`;
  check("admin edits the footer description (settings)", (await call("PATCH", "/admin/settings/general", { tagline })).status === 200);
  check("footer description appears on the website", await siteHas("/about", tagline));
  await call("PATCH", "/admin/settings/general", { tagline: gen?.tagline ?? "" });

  // ---- 3. FAQ ----
  const q = `ZZ QA faq ${tag}?`;
  const faq = await call("POST", "/admin/content/faqs", { locale: "EN", question: q, answer: "ZZ QA answer", isPublished: true });
  const faqId = faq.json?.faq?.id ?? faq.json?.id;
  check("admin creates a published FAQ", faq.status === 201 || faq.status === 200);
  check("FAQ appears on /faqs", await siteHas("/faqs", q));
  await call("PATCH", `/admin/content/faqs/${faqId}`, { isPublished: false });
  check("unpublished FAQ disappears from /faqs", await siteHas("/faqs", q, false));

  // ---- 4. Country: edit, create, guide section, directory visibility ----
  const countries = (await call("GET", "/admin/content/countries")).json?.countries ?? [];
  const qatar = countries.find((c) => c.slug === "qatar") || countries.find((c) => c.showInDirectory);
  const summary = `ZZ QA summary ${tag}`;
  check("admin edits a country summary", (await call("PATCH", `/admin/content/countries/${qatar.id}`, { summaryEn: summary })).status === 200);
  check("country summary appears on /countries", await siteHas("/countries", summary));
  await call("PATCH", `/admin/content/countries/${qatar.id}`, { summaryEn: qatar.summaryEn ?? "" });

  const cname = `ZZ QA Land ${tag}`;
  const iso = ["NZ", "IS", "FJ", "LU", "MT"].find((c) => !countries.some((x) => x.isoCode === c));
  const nc = await call("POST", "/admin/content/countries", { isoCode: iso, slug: `zz-qa-land-${tag}`, nameEn: cname, nameAr: "أرض تجريبية", summaryEn: "ZZ QA new country" });
  check("admin creates a country (starts hidden)", nc.status === 201 || nc.status === 200, JSON.stringify(nc.json)?.slice(0, 160));
  const ncId = nc.json?.country?.id ?? nc.json?.id;
  check("hidden country is not on /countries", await siteHas("/countries", cname, false, 2));
  check("hidden country is not offered for doctor registration", !JSON.stringify((await (await fetch(API + "/public/countries")).json()).countries).includes(cname));
  check("admin shows the country in the directory", (await call("PATCH", `/admin/content/countries/${ncId}`, { isActive: true, showInDirectory: true, isGuidePublished: true })).status === 200);
  check("new country appears on /countries", await siteHas("/countries", cname));
  check("new country is offered in the doctor registration list (API)", JSON.stringify((await (await fetch(API + "/public/countries")).json()).countries).includes(cname));
  const sec = await call("POST", `/admin/content/countries/${ncId}/sections`, { locale: "EN", title: `ZZ QA section ${tag}`, body: "ZZ QA guide body", isPublished: true });
  check("admin adds a guide section", sec.status === 201 || sec.status === 200, JSON.stringify(sec.json)?.slice(0, 160));
  const slug = (await call("GET", "/admin/content/countries")).json.countries.find((c) => c.id === ncId)?.slug;
  check("guide section appears on the country page", await siteHas(`/countries/${slug}`, `ZZ QA section ${tag}`));
  check("admin hides the country again", (await call("PATCH", `/admin/content/countries/${ncId}`, { showInDirectory: false, isGuidePublished: false, isActive: false })).status === 200);
  check("hidden country leaves /countries", await siteHas("/countries", cname, false));

  // ---- 5. Media ----
  const media = await call("POST", "/admin/content/media", { filename: `zz-qa-${tag}.png`, mimeType: "image/png", base64Data: PNG });
  check("admin uploads a media image", media.status === 201, JSON.stringify(media.json)?.slice(0, 160));
  const mUrl = media.json?.image?.url;
  const served = mUrl ? await fetch((mUrl.startsWith("http") ? "" : WEB) + mUrl) : { status: 0, headers: new Headers() };
  check("media image is served publicly through the website", served.status === 200 && /image\//.test(served.headers.get("content-type") || ""), String(served.status));
  check("fake image bytes rejected", (await call("POST", "/admin/content/media", { filename: "x.png", mimeType: "image/png", base64Data: Buffer.from("nope").toString("base64") })).status === 400);
  check("media list includes the upload", JSON.stringify((await call("GET", "/admin/content/media")).json).includes(`zz-qa-${tag}`));

  // ---- 6. Lists (specialties via lists API, plans) ----
  const plans = (await call("GET", "/admin/plans")).json;
  const plan = (plans.plans ?? plans.data)[0];
  const ptag = `ZZ QA plan ${tag}`;
  check("admin edits a plan tagline", (await call("PATCH", `/admin/plans/${plan.id}`, { taglineEn: ptag })).status === 200);
  check("plan tagline appears on /plans", await siteHas("/plans", ptag));
  await call("PATCH", `/admin/plans/${plan.id}`, { taglineEn: plan.taglineEn ?? "" });

  const spName = `ZZ QA Specialty ${tag}`;
  const sp = await call("POST", "/admin/specialties", { nameEn: spName, nameAr: "تخصص تجريبي", healthcareTypes: ["doctors"] });
  check("admin creates a specialty", sp.status === 201 || sp.status === 200);
  await page.goto(WEB + "/register/doctor", { waitUntil: "networkidle" });
  check("specialty is available to the registration form (options API)", JSON.stringify((await (await fetch(API + "/public/healthcare/options")).json()).specialties).includes(spName));
  await call("PATCH", `/admin/specialties/${sp.json?.specialty?.id ?? sp.json?.id}`, { isActive: false });

  check("no uncaught page errors on the website", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
