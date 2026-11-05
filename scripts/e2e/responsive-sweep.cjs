// Responsive sweep: every public page plus the professional/hospital portals at five widths.
// Reports horizontal page overflow and elements that spill past the viewport (ignoring content inside
// intentionally scrollable/clipped containers), and saves a full-page screenshot per page and width.
// Usage (from apps/api so the context script finds DATABASE_URL):
//   node ../../scripts/e2e/responsive-sweep.cjs <outDir> [routeFilter]
const path = require("path");
const fs = require("fs");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "../..");
const { chromium } = require(path.join(ROOT, "node_modules/playwright"));

const BASE = "http://localhost:3000";
const WIDTHS = [1440, 1280, 768, 430, 375];

function context() {
  const r = spawnSync("npx", ["tsx", path.join(ROOT, "scripts/e2e/responsive-ctx.ts")], { cwd: path.join(ROOT, "apps/api"), shell: true, encoding: "utf8" });
  const line = (r.stdout || "").split(/\r?\n/).reverse().find((l) => l.startsWith("{"));
  if (!line) throw new Error("context failed: " + r.stderr);
  return JSON.parse(line);
}

async function main() {
  const out = process.argv[2] || "responsive-out";
  const filter = process.argv[3] ? new RegExp(process.argv[3]) : null;
  fs.mkdirSync(out, { recursive: true });
  const c = context();
  const routes = [
    ["home", "/", null], ["about", "/about", null], ["contact", "/contact", null], ["countries", "/countries", null],
    ["country", `/countries/${c.countrySlug}`, null], ["faqs", "/faqs", null], ["hospitals", "/hospitals", null],
    ["hospital", `/hospitals/${c.hospitalSlug}`, null], ["jobs", "/jobs", null], ["job", `/jobs/${c.jobId}`, null],
    ["join", "/join", null], ["login-doctor", "/login/doctor", null], ["login-facility", "/login/facility", null],
    ["plans", "/plans", null], ["register-doctor", "/register/doctor", null], ["register-facility", "/register/facility", null],
    ["request-staff", "/request-medical-staff", null], ["start-now", "/start-now", null],
    ["apply", `/jobs/${c.jobId}/apply`, "doctor"], ["dash-doctor", "/dashboard/doctor", "doctor"], ["profile-doctor", "/profile/doctor", "doctor"],
    ["settings-doctor", "/settings", "doctor"],
    ["dash-facility", "/dashboard/facility", "facility"], ["profile-facility", "/profile/facility", "facility"],
    ["job-edit", `/dashboard/facility/jobs/${c.ownJobId}/edit`, "facility"],
  ].filter(([name]) => !filter || filter.test(name));

  const browser = await chromium.launch({ channel: "chrome" });
  const report = [];
  for (const [name, url, role] of routes) {
    for (const w of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, reducedMotion: "reduce" });
      const token = role === "doctor" ? c.doctorToken : role === "facility" ? c.facilityToken : null;
      if (token) await ctx.addCookies([{ name: "ha_session", value: token, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
      const page = await ctx.newPage();
      try {
        await page.goto(BASE + url + (url.includes("?") ? "&" : "?") + "preloader=0", { waitUntil: "networkidle", timeout: 45000 });
      } catch {
        /* keep going with what loaded */
      }
      await page.waitForTimeout(600);
      const res = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const clipped = (el) => {
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && p.getBoundingClientRect().right <= vw + 1) return true;
          }
          return false;
        };
        const offenders = [];
        for (const el of document.body.querySelectorAll("*")) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const s = getComputedStyle(el);
          if (s.position === "fixed" || s.visibility === "hidden") continue;
          if ((r.right > vw + 1 || r.left < -1) && !clipped(el)) {
            const cls = typeof el.className === "string" ? el.className.split(" ")[0] : "";
            offenders.push(`${el.tagName.toLowerCase()}${cls ? "." + cls : ""} [${Math.round(r.left)}..${Math.round(r.right)}]`);
          }
        }
        return { overflow: document.documentElement.scrollWidth - vw, offenders: [...new Set(offenders)].slice(0, 8), url: location.pathname };
      });
      const file = path.join(out, `${name}-${w}.png`);
      await page.screenshot({ path: file, fullPage: true });
      const bad = res.overflow > 0 || res.offenders.length > 0;
      report.push({ name, w, ...res, bad });
      console.log(`${bad ? "FAIL" : "ok  "} ${name.padEnd(17)} ${String(w).padEnd(5)} overflow=${res.overflow}${res.url !== url.split("?")[0] ? " (at " + res.url + ")" : ""}${res.offenders.length ? "  " + res.offenders.join(" | ") : ""}`);
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
  const fails = report.filter((r) => r.bad).length;
  console.log(fails ? `${fails} FAIL` : "ALL RESPONSIVE CHECKS PASSED");
  process.exit(fails ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
