/**
 * UAT round 2 browser check (read-only on the main dev stack):
 *   ADMIN_TOKEN=<token> NODE_PATH=<root>/node_modules node scripts/e2e/uat-round2.cjs
 * Covers: exclusive Jobs & Matching tiles, admin Messages page (search, unread filter, sidebar badge, open chat),
 * no copyright-holder control in Settings, fixed footer credit on the website. Unread counts are mocked in the
 * browser so no message is written to the database.
 */
const { chromium } = require("playwright");
const TOKEN = process.env.ADMIN_TOKEN;
const DASH = process.env.DASH || "http://localhost:5173";
const WEB = process.env.WEB || "http://localhost:3000";
const out = [];
const log = (ok, label, extra = "") => out.push(`${ok ? "OK " : "BAD"} ${label}${extra ? `  [${extra}]` : ""}`);

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "ha_admin_session", value: TOKEN, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem("ha_admin_lang", "en"); } catch {} });

  // ---- 1. exclusive tiles
  await page.goto(`${DASH}/recruitment?view=jobs`);
  await page.locator(".rjStat").first().waitFor({ timeout: 15000 });
  const q = () => new URLSearchParams(new URL(page.url()).search);
  const tile = (name) => page.locator(".rjStat", { hasText: name });
  await tile("Forwarded candidates").click();
  await page.waitForTimeout(400);
  log(q().get("jfwd") === "1", "Forwarded tile sets jfwd");
  await tile("Hires").click();
  await page.waitForTimeout(400);
  log(q().get("jhired") === "1" && !q().has("jfwd"), "Hires replaces Forwarded", page.url().split("?")[1]);
  log((await tile("Hires").getAttribute("aria-pressed")) === "true" && (await tile("Forwarded candidates").getAttribute("aria-pressed")) === "false", "only one tile highlighted");
  await tile("Published jobs").click();
  await page.waitForTimeout(400);
  log(q().get("jstatus") === "PUBLISHED" && !q().has("jhired"), "Published replaces Hires");
  await tile("Active cases").click();
  await page.waitForTimeout(400);
  log(q().get("jactive") === "1" && !q().has("jstatus"), "Active cases replaces Published (status cleared)");
  await tile("Active cases").click();
  await page.waitForTimeout(400);
  log(!q().has("jactive"), "active tile clears itself");

  // ---- 2. Messages page with mocked unread counts
  const listRes = await (await ctx.request.get("http://localhost:4000/api/conversations")).json();
  const ids = (listRes.conversations ?? []).map((c) => c.id);
  const mock = { status: "success", total: 2, byConversation: ids[0] ? { [ids[0]]: 2 } : {} };
  await page.route("**/api/conversations/unread", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mock) }));
  await page.goto(`${DASH}/messages`);
  await page.locator("[data-testid=admin-conversation-list]").waitFor({ timeout: 15000 }).catch(() => {});
  const nav = page.locator("button.navItem").filter({ has: page.locator(".navItemLabel", { hasText: /^Messages$/ }) });
  log(await nav.first().isVisible(), "Messages item in sidebar");
  log(/2/.test((await nav.first().innerText()) || ""), "sidebar shows unread count", (await nav.first().innerText()).replace(/\n/g, " "));
  const items = page.locator(".msgItem");
  const total = await items.count();
  log(total === ids.length && total > 0, "conversation list matches API", `${total}/${ids.length}`);
  const first = await items.first().innerText();
  log(/·|\(/.test(first) && /(Doctor|Hospital|Admin)/.test(first), "participants with roles + job shown", first.split("\n").slice(0, 3).join(" | "));
  await page.getByRole("button", { name: /^Unread/ }).click();
  log((await items.count()) === (ids[0] ? 1 : 0), "Unread filter narrows to unread chats", String(await items.count()));
  await page.getByRole("button", { name: /^All$/ }).click();
  await page.getByLabel("Search messages").fill("zzzz-no-match-zzzz");
  log((await items.count()) === 0, "search with no match → empty state");
  await page.getByRole("button", { name: "Reset filters" }).click();
  log((await items.count()) === total, "Reset filters restores the list");
  const term = (first.split("\n")[0] || "").split(" ")[0].trim();
  await page.getByLabel("Search messages").fill(term);
  log((await items.count()) >= 1, "search by job title finds chat", term);
  await page.getByLabel("Search messages").fill("");
  await page.getByRole("button", { name: "Open chat" }).first().click();
  const dialog = page.getByRole("dialog");
  log(await dialog.waitFor({ timeout: 10000 }).then(() => true, () => false), "Open chat opens the chat window");
  await page.waitForTimeout(1500);
  const labels = await dialog.locator("span", { hasText: /^(Admin|Hospital|Doctor)$/ }).count();
  log(labels >= 1, "chat window rendered with role labels", `${labels} labelled messages`);
  await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/messages-chat.png` : undefined }).catch(() => {});
  await page.keyboard.press("Escape");

  // ---- 3. Settings: no copyright holder control
  await page.goto(`${DASH}/settings`);
  await page.getByText("Footer text").first().waitFor({ timeout: 15000 }).catch(() => {});
  log((await page.getByText("Copyright holder").count()) === 0, "Settings has no copyright holder field");
  log((await page.getByText("Footer description").count()) > 0, "Settings still has footer description");

  // ---- 4. website footer
  const web = await ctx.newPage();
  await web.goto(`${WEB}/`);
  await web.locator("footer").first().waitFor({ timeout: 20000 });
  const footer = await web.locator("footer").last().innerText();
  const link = web.locator("footer a", { hasText: "QeemaTech" });
  log(/Developed by/.test(footer) && (await link.count()) > 0, "footer shows Developed by QeemaTech", footer.replace(/\s+/g, " ").slice(-80));
  log(((await link.first().getAttribute("href")) || "").includes("qeematech"), "QeemaTech link target");

  log(errors.length === 0, "no page errors", errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(out.join("\n"));
  process.exit(out.some((l) => l.startsWith("BAD")) ? 1 : 0);
})().catch((e) => { console.log(out.join("\n")); console.error(e); process.exit(2); });
