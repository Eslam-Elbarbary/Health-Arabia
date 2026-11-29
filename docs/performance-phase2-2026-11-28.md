# Website performance, phase 2: final optimizations and layout stabilization (2026-11-28)

Follows `docs/performance-audit-2026-11-28.md`. All phase 1 fixes are kept. Nothing committed, no dependency changes, no migrations, seeds or real-data changes.

## 1. Entrance animation changes
Root cause of late LCP (0.6–1.0 s) was above-the-fold content starting at opacity 0 and fading in.

| What | Before | After |
|---|---|---|
| Page entrance (`main`, `globals.css`) | fade from opacity 0, 0.55 s, delayed 0.45 s on first visit | 8 px settle only (0.4 s), visible from the first frame |
| `--enter-delay` (waited for the preloader) | 0.45 s on first visit | 0 s |
| Page-hero copy (`pages.module.css`) | `rise-in` from opacity 0 | `enter-settle` (transform only) |
| Home search card (`home.module.css`) | `rise-in` from opacity 0 | `enter-settle` |
| Hero slide copy (`hero-slider.module.css` `hs-rise`) | opacity 0 → 1 with stagger | transform only (slides still cross-fade) |
| Country hero chips and fact icons (`countries.module.css`) | pop from opacity 0 | transform only |
| Scroll-reveal blocks already on screen (`ScrollReveal.tsx`) | hidden, then replayed a 0.75 s rise (+ stagger) | shown as they are (`.reveal-instant`); blocks below the fold still rise in on scroll |
| On-screen headlines (`MotionLayer.tsx`, `[data-split]`) | split into words, each faded in (0.9 s + 70 ms per word) | left as text; headlines further down still get the word reveal |

Kept: hover, button, card, tilt and shine effects; Ken Burns and floating decor; below-the-fold reveals and word reveals; count-ups; reduced-motion rules (unchanged).

## 2. Shared layout
Nested route groups; URLs unchanged (same 33 routes in the build output):

- `app/(public)/layout.tsx`: one `SiteHeader` for the public site and the sign-in pages.
- `app/(public)/(site)/layout.tsx`: one `SiteFooter` for content pages: home, about, contact, countries, countries/[slug], FAQs, hospitals, hospitals/[slug], jobs, jobs/[id], plans.
- Sign-in pages (`join`, `start-now`, `login/*`, `register/*`) sit in `(public)` and keep their own slim `SimpleAuthFooter`, as before.
- Unchanged and outside the groups: signed-in portal pages (doctor dashboard, profile, settings, job apply, request staff, hospital job edit), which keep their fixed portal header, and the hospital dashboard shell.
- Header and footer data: `lib/site-chrome.ts` (`getSiteChrome`, `react.cache`) reads the same CMS `header`/`footer` settings every public endpoint returns, via the existing about endpoint. No API change.
- The active nav link is derived from the URL when no `activeHref` is passed (`SiteHeader.tsx`), so it stays right while the header stays mounted.
- Removed the per-page `<SiteHeader>`/`<SiteFooter>` from the 16 moved pages, and two now-unused variables.

## 3. Header and footer persistence (verified, production copy)
The same header DOM node is kept on:
- home → jobs → hospitals → about;
- back and forward;
- join → login.

The same footer node is kept between content pages. There is exactly one header and one footer on every page (no duplicates). The session is checked once per page load instead of on every navigation, because the header no longer remounts.

## 4. Preloader and navigation
- **Preloader:**
  - Shows only on the first load of a tab session and now lifts as soon as the page is hydrated and its fonts are ready (no 700 ms minimum; hard cap unchanged).
  - `?preloader=1` still shows it with the old 700 ms minimum, as a design preview.
  - Verified that it doesn't reappear on internal navigation, back/forward, a same-tab refresh, after the logout redirect or on a dashboard after load.
  - Login redirects are full loads in the same tab, so they take the same "refresh" path.
- **Navigation:**
  - The full-screen veil (dim and logo) is removed. What's left is a thin, non-blocking progress bar that appears only if a navigation takes over 150 ms and goes as soon as the page renders.
  - No minimum duration, no reloads or `router.refresh()` added, prefetching unchanged.

## 5. Session request caching review (`lib/session-client.ts`)
- **Display only:** it decides what the header shows and lets pages share one `/auth/me` call. Every protected API still authorizes server-side; nothing reads permissions, profiles, documents or recruitment data from it.
- **Only successful (200) answers are reused (15 s).** 401/403 are never cached (changed in this phase), so a sign-in can never be hidden by an old "signed out" answer.
- **Cleared:**
  - on logout (header and hospital shell);
  - on login (doctor and hospital forms, before their full-page redirect);
  - whenever the tab regains focus or becomes visible (another tab may have switched accounts).
- **Per tab and in memory only.** Login and logout reload the page, which also resets it.
- **Verified with synthetic accounts:**
  - after logout, the header shows a visitor and the server returns 401;
  - switching the same browser to the hospital account shows only the hospital, both in its dashboard and in the public header.

## 6. Image optimizer security review
- Allow-list (`next.config.ts` `localPatterns`): `/images/**`, `/brand/**`, `/api/files/*/download`, all with no query string.
- **Refused (verified):**

  | Request | Status |
  |---|---|
  | private CV | 401 |
  | private certificate | 401 |
  | extra query string | 400 |
  | dot segments, plain and encoded | 400 |
  | extra path segment | 400 |
  | other API path | 400 |
  | protocol-relative URL | 400 |
  | absolute API URL | 400 |
  | recursive optimizer URL | 400 |
- The optimizer fetches `/api/files` internally with no cookies, so only files the API serves publicly can be optimized or cached.
- **Allowed:** public bundled image served as WebP (partner card 1.5 MB → 32 KB at 640 px).
- Only above-the-fold images are eager/high priority (page heroes, login visual, first hero slide). Everything else is lazy.
- Hero slides download resized WebP, not originals; non-active slides are lazy.
- Originals and CMS uploads are untouched, and the CSS classes (cropping, layout) are unchanged.

## 7. Next.js security advisory
- **Installed:** `next@16.4.3` (`react@19.3.1`).
- **Source:** npm advisory database (the endpoint `next build` checks) and the GitHub Advisory Database.
- **Affected range:** all 7 cover 16.4.3. **First patched:** 16.4.5. **Current latest:** 16.4.6. Both 16.4.5 and 16.4.6 report 0 advisories.

| Advisory | CVE | Severity | Affected | Applies to this app? |
|---|---|---|---|---|
| GHSA-mfr8-8qww-v76h: data across root params via `'use cache'` + `unstable_cache()` | CVE-2026-119790 | moderate | 16.3.0–16.4.4 | No (no `use cache`, `unstable_cache` or root params) |
| GHSA-vc7v-qv4w-wrv8: cache leak in nested `'use cache'` | CVE-2026-119351 | moderate | 16.2.0–16.4.4 | No (no Cache Components) |
| GHSA-7qx7-33qx-rqx2: SVG rejection bypass in the image optimizer | CVE-2026-119347 | moderate | 16.0.0–16.4.4 | **Yes** (see below) |
| GHSA-f3mh-rxg3-f5g2: HttpOnly cookie exposure on Edge-runtime routes | CVE-2026-119346 | moderate | 16.0.0–16.4.4 | No (no Edge routes, route handlers or middleware) |
| GHSA-pc58-hwjq-p385: response injection when forwarding fetched responses behind an HTTP/1.1 proxy | CVE-2026-119348 | moderate | 16.0.0–16.4.4 | Not as described (no route handlers or fetch cache forwarding). Recheck against the production proxy. |
| GHSA-rhh4-g77r-r9qj: `use cache` with binary arguments | CVE-2026-119349 | moderate | 16.0.0–16.4.4 | No |
| GHSA-vvgp-ww4w-46vf: fallback-shell cache poisoning (`cacheComponents`) | CVE-2026-119350 | moderate | 16.4.0–16.4.4 | No |

**GHSA-7qx7 applies.**
- How: the self-hosted image optimizer is used (it was before this work too; the default config allowed every local path). The API accepts uploads by declared MIME type only ("bytes are stored as sent"), so a registered hospital could upload SVG content labeled as a PNG logo; logos are public and reachable through `/_next/image`.
- Impact: denial of service and exposure to SVG decoder bugs. No data disclosure.
- Classification: **release blocker for production deployment** (moderate severity, but confirmed reachable by an authenticated account). It is not a blocker for continued local development.

**Remediation plan (separate, needs approval):**
1. Upgrade (patch release, same minor):
   `pnpm --filter @health-arabia/web add next@16.4.5`
   or `@16.4.6` (latest; also 0 advisories). Note: `apps/web` also contains a stray `package-lock.json`. pnpm is the repo's package manager, so remove or ignore that file deliberately.
2. Verify:
   - `npx tsc --noEmit` in `apps/web`;
   - isolated production build of the copy;
   - re-run the measurement and compatibility scripts;
   - check the image optimizer on SVG/PNG.
3. Defense in depth (API, separate change): verify image magic bytes on upload (PNG/JPEG/WebP) instead of trusting the declared MIME type.
4. Rollback: restore `apps/web/package.json` and `pnpm-lock.yaml` from git, then `pnpm install`.

## 8. Measurements (production copy :3100 → isolated API :4100; Chrome 1440×900, no throttling, median of 3)
"Baseline" = accepted phase 1 result. "Same-tab reload" = refresh in the same tab. TBT 0 everywhere. INP: NOT MEASURED.

| Page | LCP cold (ms) | LCP same-tab reload (ms) | Preloader lifted, first visit (ms) | Title fully visible, cold (ms) | Transfer cold (KB) | CLS | Duplicate API calls |
|---|---|---|---|---|---|---|---|
| Home | 176 → 180 | 104 → 132 | 773 → **281** | 121 | 391 → 401 | 0.001 | 0 |
| Jobs | 796 → **136** | 632 → **80** | 770 → **196** | 80 | 411 → 424 | 0.001 | 0 |
| Job details | 920 → **128** | 832 → **68** | 763 → **150** | 84 | 339 → 350 | 0.001 | 0 |
| Hospitals | 988 → **104** | 904 → **68** | 757 → **156** | 65 | 448 → 459 | 0.001 | 0 |
| Hospital details | 780 → **120** | 628 → **64** | 756 → **148** | 83 | 471 → 482 | 0.001 | 0 |
| Login (doctor) | 776 → **120** | 596 → **56** | 757 → **182** | 65 | 392 → 402 | 0.001 | 0 |
| Doctor dashboard | 76 → 92 | 52 → 52 | 751 → **139** | 179 | 361 → 344 | 0.003 | 0 |
| Hospital dashboard | 112 → 100 | 44 → 56 | 754 → **131** | 76 | 339 → 342 | 0.006 | 0 |

- TTFB 7–38 ms.
- "Title fully visible" is new in this phase; the baseline value was NOT MEASURED.
- `?preloader=1` design preview: 746–777 ms (intended).
- Transfer +10–13 KB on public pages: the header/footer stylesheet (14 KB compressed) is now a separate layout chunk. No CSS is duplicated (checked chunk by chunk). It is cached and not reloaded while navigating, because the layout stays mounted.

| Navigation (click → done) | Baseline | Phase 2 | Header kept | Footer kept |
|---|---|---|---|---|
| Home → Jobs | 118 ms | 118 ms | yes | yes |
| Jobs → Hospitals | 106 ms | **87 ms** | yes | yes |
| Jobs → Job details | 106 ms | **81 ms** | yes | yes |
| Join → Login | not measured | 100 ms | yes | n/a (no site footer) |

## 9. Manual compatibility verification (production copy, synthetic data)
68 checks passed. Two first-run failures were test mistakes, re-checked and passed: sign-in pages do have their own slim footer, and hidden hero text belongs to inactive `aria-hidden` slides.
- All 20 tested URLs answer, including the moved pages, `/start-now` and the portal pages.
- Header and footer persistence and active link, back/forward, refresh.
- Above-the-fold text visible 150 ms after load on home, jobs, hospitals and login; below-the-fold reveals still animate.
- Image optimizer allow-list (section 6).
- Mobile: header menu opens; no horizontal overflow on home, jobs, hospitals and login.
- Signed-in doctor shows in the header; logout clears it and the server returns 401; switching to the hospital account shows nothing of the doctor; dashboards redirect to login without a session.
- No console or page errors.
- The dev server (:3000) serves every moved route with exactly one header.

Not applicable: Arabic/RTL. The public website UI is English only; nothing in this phase changes text or direction.

## 10. Modified files (this phase)
- Moved, content otherwise unchanged except header/footer removal:
  - `apps/web/src/app/{page.tsx, about, contact, countries, faqs, hospitals, plans}` → `apps/web/src/app/(public)/(site)/…`
  - `apps/web/src/app/jobs/page.tsx` and `jobs/[id]/page.tsx` → `(public)/(site)/jobs/…`
  - `apps/web/src/app/{join, login, register, start-now}` → `apps/web/src/app/(public)/…`
  - `jobs/[id]/apply` stays in place.
- New: `apps/web/src/app/(public)/layout.tsx`, `apps/web/src/app/(public)/(site)/layout.tsx`, `apps/web/src/lib/site-chrome.ts`
- Edited:
  - Header and session: `components/site/SiteHeader.tsx` (URL-derived active link), `lib/session-client.ts` (ok-only cache, focus clearing).
  - Motion: `components/site/ScrollReveal.tsx`, `components/motion/MotionLayer.tsx`, `components/site/RouteTransitions.tsx` (no preloader minimum, preview keeps it).
  - Preloader and veil: `components/site/Preloader.tsx` (veil without logo), `app/globals.css`.
  - Entrance CSS: `components/pages/pages.module.css`, `components/home/home.module.css`, `components/home/hero-slider.module.css`, `components/countries/countries.module.css`.
  - Session clearing: `components/pages/DoctorLoginForm.tsx`, `components/pages/FacilityLoginForm.tsx`, `components/facility/FacilityShell.tsx`.

## 11. Remaining bottlenecks
- First-visit preloader: about 130–280 ms (hydration plus font readiness), then its 0.8 s curtain exit (design).
- Portal pages (doctor dashboard, profile, settings, apply) still render their own portal header. They are signed-in screens with their own layout; a shared portal layout is a separate refactor.
- All routes are dynamic (root metadata fetch is `no-store`). Fine at the measured TTFB.
- Development mode remains slower: on-demand compilation and unminified bundles.

## 12. Unresolved security or compatibility issues
- Next.js 16.4.3: GHSA-7qx7-33qx-rqx2 applies. Upgrade to 16.4.5+ before any production deployment (section 7), plus API upload magic-byte validation.
- No compatibility issues found.

## 13. Readiness
The performance work is complete and verified. Hospital Dashboard development can resume after this report is reviewed. The Next.js patch upgrade should be scheduled (with approval) before production release.
