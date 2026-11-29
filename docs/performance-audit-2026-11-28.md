# Website performance audit and fixes (2026-11-28)

Scope: the public Next.js website (`apps/web`). Hospital Dashboard phase paused until this is reviewed. Nothing committed.

## 1. Executive summary

The website felt slow mainly because of four front-end problems, not the backend:

1. **The full-screen preloader ran on every page load**, not once per session as designed. Its gate script never read the "seen" flag, so every refresh, typed URL or login redirect covered the page for about 0.75 s, plus a 0.8 s exit animation.
2. **Every navigation showed a blurred full-screen veil for at least about 0.32 s**, even when the new page was ready in about 0.1 s.
3. **Multi-megabyte PNG images.** The homepage downloaded about 11–16 MB of images (hero slides of about 2 MB each, six partner cards of about 1.5 MB each, all eager).
4. **Duplicate API requests.** Countries was requested 2–4 times and the session 2 times on every page, and the dashboards loaded the session and their data one after the other.

The backend answers public endpoints in 2–64 ms, so it is not the cause. In development, on-demand compilation (up to 15 s the first time a route is opened) and unminified JavaScript (about 850–900 KB per page against 160–180 KB in production) add a lot of slowness that production does not have.

All four problems are fixed. On the production build, homepage transfer went from 11.3 MB to 0.39 MB, same-session reloads no longer show the preloader (0 ms instead of about 0.75 s), navigation finishes in about 0.1 s instead of about 0.32 s, API calls per page dropped and duplicates went to zero, and the doctor dashboard CLS went from 0.395 to 0.003.

## 2. Root causes (with evidence)

| # | Priority | Root cause | Evidence |
|---|---|---|---|
| 1 | P0 | `PRELOADER_GATE_SCRIPT` skipped the preloader only for `?preloader=0`; it never read `ha-preloader-seen` from sessionStorage. | Production copy: preloader lifted at 745–766 ms on same-tab reloads ("forced" column = old behaviour). |
| 2 | P0 | `RouteTransitions` held a full-screen blurred veil for a minimum of 250 ms on every internal link. | Content shown at 101–129 ms, veil gone at 319–326 ms. |
| 3 | P0 | Raw `<img>` tags loaded PNG originals (1.0–2.0 MB each) at full resolution, partner and solution cards eagerly below the fold. | Home: 10,967 KB of images on the production copy and 15,912 KB on dev (including CMS hero slides). |
| 4 | P1 | Countries menu rendered twice (desktop and mobile) with no shared request; `/auth/me` fetched separately by the header and the page; dashboards ran session → data in sequence. | Dev: 4× countries and 2× `/auth/me` per page; production: 1 duplicate per page, 2 on the doctor dashboard. |
| 5 | P1 | Doctor dashboard loading box was short, so the footer was painted at y=454 and then pushed off-screen when data arrived. | CLS 0.395 (layout-shift source: `FOOTER`). |
| 6 | P2 | Chat modal code shipped with both dashboards although it only opens on demand. | Small; doctor dashboard JS 183 → 179 KB. |

## 3. Development vs production

- The site runs with `next dev` (Turbopack, React strict mode, unminified) on :3000.
- First request of a route compiles it on demand: `/` 1.9 s, `/hospitals` 3.5 s, `/jobs/[id]` 15.5 s, `/login/doctor` 1.5 s (measured, dev server already running).
- Dev JS per page about 850–900 KB against 160–180 KB in production (measured transfer).
- Production comparison: an isolated copy at `D:\eslam\ha-perf` (outside the repo, `node_modules` via junctions, own `.next`), built with `next build` and served with `next start` on :3100 against the isolated API :4100 (synthetic data). The real website directory was never built. The copy's `next.config.ts` adds only `turbopack.root` so Turbopack can follow the junctions; it does not change the output.
- In production, TTFB is 6–40 ms. The perceived slowness there was the preloader, the veil and the image weight, which are all fixed.

## 4. Before / after measurements

Conditions for every run: Chrome (Playwright), desktop 1440×900, no throttling, local servers, median of 3 runs. "Cold" = new browser profile. "Same-tab reload" = refresh in the same tab (sessionStorage kept). "Before" for same-tab reloads is measured with `?preloader=1`, which forces the preloader and is the exact code path every reload used to take. TBT stayed 0 everywhere. INP: NOT MEASURED (needs real interactions or field data).

### Production copy (:3100 → API :4100)

| Page | Transfer KB (cold) | Image KB (cold) | Preloader on same-tab reload (ms) | LCP same-tab reload (ms) | CLS | API calls | Duplicate API calls |
|---|---|---|---|---|---|---|---|
| Home | 11,333 → **391** | 10,967 → **23** | 766 → **0** | 124 → 104 | 0.001 → 0.001 | 7 → **3** | 1 → **0** |
| Jobs | 1,742 → **411** | 1,408 → **75** | 753 → **0** | 780 → 632 | 0.001 → 0.001 | 3 → 2 | 1 → 0 |
| Job details | 338 → 339 | 16 → 16 | 758 → **0** | 868 → 832 | 0.001 → 0.001 | 3 → 2 | 1 → 0 |
| Hospitals | 1,859 → **448** | 1,537 → **125** | 751 → **0** | 896 → 904 | 0.001 → 0.001 | 3 → 2 | 1 → 0 |
| Hospital details | 2,934 → **471** | 2,615 → **150** | 746 → **0** | 784 → 628 | 0.001 → 0.001 | 3 → 2 | 1 → 0 |
| Login (doctor) | 4,263 → **392** | 3,936 → **63** | 745 → **0** | 776 → 596 | 0.001 → 0.001 | 3 → 2 | 1 → 0 |
| Doctor dashboard | 364 → 361 | 16 → 16 | 745 → **0** | 80 → 52 | **0.395 → 0.003** | 5 → **3** | 2 → **0** |
| Hospital dashboard | 339 → 339 | 10 → 10 | 744 → **0** | 80 → 44 | 0.006 → 0.006 | 3 → 3 | 0 → 0 |

The first visit of a session still shows the branded preloader once (lifted at about 750–790 ms, as designed). TTFB is 6–40 ms before and after.

Note: CMS uploads (hero slides, country photos) return 404 in the isolated environment because its storage does not contain the original files. They are missing on both sides of this table, so the production image savings shown are for bundled images only. The dev table below includes the real CMS uploads.

| Navigation (click → done) | Before | After |
|---|---|---|
| Home → Jobs: veil gone | 319 ms | **118 ms** |
| Jobs → Hospitals: veil gone | 326 ms | **106 ms** |
| Jobs → Job details: veil gone | 319 ms | **106 ms** |
| New content painted | 101–129 ms | 103–116 ms (unchanged: the page was always ready this fast) |

### Development server (:3000 → main API :4000, read-only)

| Page | Transfer KB (cold) | Image KB | JS KB | API calls | Duplicate API calls |
|---|---|---|---|---|---|
| Home | 16,985 → **1,314** | 15,912 → **236** | 892 → 895 | 10 → **3** | 2 → **0** |
| Jobs | 2,436 → **1,104** | 1,408 → **75** | 857 → 858 | 6 → 2 | 2 → 0 |
| Job details | 1,021 → 1,022 | 16 → 16 | 848 → 849 | 6 → 2 | 2 → 0 |
| Hospitals | 2,540 → **1,129** | 1,537 → **125** | 848 → 849 | 6 → 2 | 2 → 0 |
| Login (doctor) | 4,947 → **1,075** | 3,936 → **63** | 857 → 858 | 6 → 2 | 2 → 0 |

Dev navigation, veil gone: 321–332 ms → **184–253 ms**. The remaining time is dev rendering.

Example single image (dev, real API): hero slide `01a1ac35…` 2,006 KB original → 282 KB at 1080 px wide (PNG for curl; browsers that accept WebP get WebP, which is smaller).

## 5. Initial loading improvements
- The preloader shows once per browser tab session, as the code comments always described. `?preloader=1` still forces it and `?preloader=0` still skips it.
- With the preloader skipped, the CSS entrance delay is already 0 (`html[data-preloader] { --enter-delay: 0s }`).
- The doctor dashboard reserves its content height while loading (no footer jump).

## 6. Navigation improvements
- The veil has no minimum time. It appears only if a navigation takes over 150 ms (thin progress bar), and dims the page with the logo only past 600 ms. Removing `data-route` before that cancels it, so nothing flashes.
- Internal links already use `next/link`. `window.location.href` is used only after login/logout (a full reload is intended there to reset session state) and in error "try again" buttons. Left as is.

## 7. RouteTransitions findings
- No artificial delay in rendering: pages render as soon as the App Router commits.
- The artificial delays were the 250 ms veil minimum (removed) and the preloader gate bug (fixed in `Preloader.tsx`).
- It does not remount layouts and makes no requests. Scroll handling is unchanged.

## 8. Loading states
- There are no `loading.tsx` files and no global data provider blocking render. Public pages are Server Components that arrive fully rendered.
- Remaining client loading states are the signed-in pages (spinner while their data loads). They now load the session and data in parallel (doctor and hospital dashboards).
- Error states are unchanged.

## 9. API request reductions
- `lib/session-client.ts`: one shared `/api/auth/me` request per page view; concurrent callers share it, and the result is reused for 15 s. UI-only: every protected API still authorizes server-side. Cleared on logout; login and logout reload the page.
- Header countries menu: the desktop and mobile instances share one request (on top of the existing 60 s module cache).
- Doctor dashboard: session + dashboard data in parallel (was sequential). Hospital dashboard: session + dashboard + jobs in parallel (was session first). Redirect rules unchanged.
- Signed-in pages (apply, profile, settings, request staff, hospital profile, job edit) share the same session request through `fetchSessionResponse()`; their checks are unchanged.

## 10. JavaScript bundle
- Production JS is 160–183 KB per page (transfer), with no single large outlier. Each route is already split.
- Chat modal loaded on demand (`next/dynamic`) in both dashboards.
- `iconsax-react` is tree-shaken per icon; no change needed. Not done: large refactors (moving the header into a shared layout, see Remaining).

## 11. Image optimization
- New `components/site/OptimizedImg.tsx`. It keeps the same `<img>` element and classes but uses `getImageProps` from `next/image`, so the browser gets a resized WebP `srcSet` close to the displayed size. It only applies to `/images/**`, `/brand/**` and public CMS uploads (`/api/files/<id>/download`); everything else renders exactly as before.
- Applied to:
  - Home: hero slides, partner cards, solution cards, testimonials.
  - Page hero backgrounds (about, contact, countries, FAQs, hospitals, jobs, hospital details), marked eager and high priority as LCP candidates.
  - Hospital cards, login visuals and avatars, map illustrations.
  - Country cards, country hero slideshow, gallery tiles, lightbox and thumbnails.
- Below-the-fold images are lazy. Original files and CMS uploads are untouched.
- `next.config.ts`: `images.formats = ["image/webp"]` and a `localPatterns` allow-list. The optimizer refuses any other path (verified: 400 for `/api/auth/me`).
- Not changed: CSS background images (none heavy found), dashboard and private images (profile photo, hospital logo inside the dashboard).

## 12. Fonts
- `next/font` self-hosts Carlito (400/700, normal and italic) and Alexandria 400: about 89 KB per cold load, preloaded, `display: swap`, no external font requests.
- Italic is used (testimonial quotes, header badge), so no variant was removed. No change.

## 13. Caching policy (no server caching changed)

| Data | Policy | Reason |
|---|---|---|
| Public content (site settings, home, about, FAQs, contact, countries, hospitals, public jobs, cities, plans) | Unchanged: fetched per request (`no-store`) | API answers in 2–64 ms; caching would make admin edits appear late for little gain. A safe future step is `next: { revalidate: 60 }` on these public fetches, but `force-dynamic` pages must be reviewed first. |
| Optimized public images | Next image cache, default TTL | Only public, unauthenticated files reach it (the optimizer sends no cookies). |
| Session (`/auth/me`) | In-memory per tab, 15 s, UI only | Never shared between users; cleared on logout; not used for authorization. |
| Header countries | In-memory per tab, 60 s (existing) | Public list. |
| Doctor/hospital dashboards, candidates, recruitment cases, permissions, documents, offers, conversations, notifications | Never cached (unchanged) | Private; must respect revocation immediately. |

## 14. Backend
- Measured: `/public/site` 2 ms, `/public/home` 14–64 ms, `/public/jobs` 7–13 ms, `/public/countries` 5–9 ms, `/public/hospitals` 3–7 ms, `/public/about` 2 ms, `/public/faqs` 3–6 ms, `/auth/me` 1 ms.
- No backend change was needed and none was made. No index recommendation from this audit.

## 15. Privacy
- No caching of authenticated responses was added.
- Image optimization covers public paths only. Verified: a private CV through `/_next/image` returns 401 and is never stored; paths outside the allow-list return 400.
- The session reuse is display-only and per tab. Recruitment V2 rules (anonymity, source hiding, saved-list privacy, document access tied to current disclosure, conversation permissions) are server-side and untouched.

## 16. Modified files (website only)
- `apps/web/next.config.ts`: image formats and allow-list.
- `apps/web/src/components/site/OptimizedImg.tsx` (new)
- `apps/web/src/lib/session-client.ts` (new)
- `apps/web/src/components/site/Preloader.tsx`: gate reads the session flag.
- `apps/web/src/components/site/RouteTransitions.tsx`: no veil minimum.
- `apps/web/src/app/globals.css`: delayed, progressive veil.
- `apps/web/src/components/site/SiteHeader.tsx`: shared countries and session requests.
- `apps/web/src/components/portal/portal.module.css`: loading height.
- `apps/web/src/app/dashboard/doctor/page.tsx`, `apps/web/src/components/facility/FacilityData.tsx`: parallel loads, lazy chat.
- `apps/web/src/app/jobs/[id]/apply/page.tsx`, `apps/web/src/app/profile/doctor/page.tsx`, `apps/web/src/app/settings/page.tsx`, `apps/web/src/app/request-medical-staff/page.tsx`, `apps/web/src/components/facility/FacilityProfileView.tsx`, `apps/web/src/app/dashboard/facility/jobs/[id]/edit/page.tsx`: shared session request.
- Images:
  - Home components: `apps/web/src/components/home/HeroSlider.tsx`, `HomeSections.tsx`, `Testimonials.tsx`.
  - Country components: `apps/web/src/components/countries/CardMedia.tsx`, `CountryHeroSlideshow.tsx`, `CountryGallery.tsx`.
  - Pages: `apps/web/src/app/about/page.tsx`, `contact/page.tsx`, `countries/page.tsx`, `countries/[slug]/page.tsx`, `faqs/page.tsx`, `hospitals/page.tsx`, `hospitals/[slug]/page.tsx`, `jobs/page.tsx`, `login/doctor/page.tsx`, `login/facility/page.tsx`.

No API, schema, migration or data changes.

## 17. Remaining bottlenecks
- **Entrance animations hold LCP at about 0.6–0.9 s** on jobs, hospitals, job details and login, even when the page paints at about 60 ms. Above-the-fold content uses the scroll-reveal rise-in (0.75 s plus stagger) and the headline word split. This is a design choice; skipping entrance animation for content already on screen would bring LCP near FCP. Needs design approval.
- **Each page renders its own header and footer** (no shared public layout), so they remount on every navigation and re-check the session (now one shared, cached request). Moving them into a layout keeps them mounted but is a larger refactor across all pages.
- First visit per session still shows the branded preloader for its 0.7 s minimum (design).
- **Dev mode:** on-demand compilation and unminified bundles will always feel slower. Judge speed on a production build.
- All routes are dynamic because the root layout's metadata fetch is `no-store`. This is fine at the measured TTFB, but static or revalidated rendering would remove server work if traffic grows.

## 18. Compatibility
- No API contract change; works with the main API (:4000) and the isolated API (:4100).
- The `/api` rewrite must keep pointing at the API (it already does via `API_ORIGIN`), because the optimizer reads CMS images through it.

## 19. Manual verification (isolated production copy unless noted)
Passed:
- Public pages render with no broken images.
- Dev (real API): home, countries, hospitals and jobs, 0 broken images, 0 optimizer or file errors, 37/43 home images optimized.
- Private CV through the optimizer: 401. Disallowed path: 400.
- Quick navigation shows no veil; header and footer present after navigation.
- Same-session reload skips the preloader; `?preloader=1` still shows it.
- Doctor and hospital dashboards load with a session and redirect to login without one.
- Phone width (390 px): no horizontal overflow on home, jobs and hospitals.
- No page errors.

Not passed in the isolated environment only: CMS uploads, because its storage lacks the files (404 straight from the API too). Verified working on dev instead.

Not checked: Arabic/RTL on the website (the public website UI is English; the changes don't touch text or direction).

## 20. Recommended future infrastructure
- Serve the API and website behind a CDN with compression and long cache headers for `/_next/static` (hashed) and optimized images.
- Real-user monitoring (Core Web Vitals including INP) after deployment.
- Consider `revalidate` for public content once the freshness window is agreed with the content team.
- A shared public layout for header and footer (see Remaining).
- Separately: the build printed a Next.js security advisory recommending an upgrade of Next.js 16.4.3. It was not acted on here (no dependency upgrades in this phase); worth a separate, reviewed upgrade.
