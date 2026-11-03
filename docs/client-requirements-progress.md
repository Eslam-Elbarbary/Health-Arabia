# Client requirements progress

Phases come from the Phase 0 assessment (2026-11-02). A box is ticked only after its completion gate was verified.

## Phase 1: Public website UI/UX (`apps/web` only)

- [x] **Phase 1 complete** (verified 2026-11-02; see "Verification" below; known deviations listed at the end of this phase)

### Scope delivered

Foundation and shared UI
- [x] Brand fonts load on every device: Carlito (all UI text) and Alexandria (copyright), as specified in Figma, self-hosted with `next/font`. Inputs and textareas now use the brand font too (the apply notes field rendered in a monospace font).
- [x] Shared interaction tokens (easing, durations, hover shadow, focus ring) in `globals.css`.
- [x] Header: sticky with scroll shadow; animated underline and bold current page; Join menu fades in with a hover bridge; mobile menu has 44px targets and closes on link tap, Escape and outside click.
- [x] Signed-in header aligned to Figma: account trigger `428:2648` / `430:3873` (32px avatar, 14px regular navy name); dropdown `428:2715` (doctor) / `430:4233` (hospital): 202px list, square corners, 20px icons, 14px items, current page bold on `#F0F5FA`, Log out grey, Delete Account red (doctor only). The name/role/status block is not in Figma; it is kept only for accounts that are not approved, so they still see "Pending Review".
- [x] Footer link hover states and visible focus on dark backgrounds.

Pages
- [x] Home: staggered hero entrance, hover/press states on all CTAs, card lift, arrow nudges, select focus rings, carousel arrows disabled at either end.
- [x] Page heroes (About, Countries, Hospitals, FAQs, Contact, Jobs) align with the page container as in Figma 351:974.
- [x] Countries listing (Figma 351:953): white section, 16px cards, whole card clickable, hover and press states, keyboard outline, branded fallback with the ISO code for a country without an image.
- [x] Country details (Figma 358:1339): removed the hard-coded Saudi population/currency shown on every country; managed summary and cities in the hero; "All countries" link; sticky "On this page" chips; Figma column order; jobs CTA; actionable "Guide In Preparation" state.
- [x] Job Details aligned to Figma 421:6082: "Available Jobs > Job Details" breadcrumb; header card with REF and actions on one row, Apply Now 140×48, Save Job as a text button with the archive-add icon; 24px title, 14px subtext and meta; 24px-padded 16px-radius cards; 24px tinted circle check markers.
- [x] Apply Job aligned to Figma 421:6725 where it is presentational: page heading block, each section as its own card with the 4×20px teal bar title, two-column fields (one column ≤768px), 48px fields with 16px radius, 120px notes box, full-width 48px submit. Shared header now includes "Nursing Services for Homes" as in Figma. Fields, copy, consent checkbox and submission are unchanged.
- [x] Hospitals: whole card clickable, hover and press states.
- [x] FAQs: answer height animates, open state styling, `aria-controls`; closed answers hidden from assistive technology.
- [x] Jobs, Contact, Join, Start Now, login and registration: shared button hover/press states and field focus rings.

Page position, preloader and motion
- [x] New pages start at the top: Next.js 16 `data-scroll-behavior="smooth"` plus `RouteTransitions`, which scrolls to the top on every page change except back/forward (browser-restored position kept) and `#section` links (scrolled to the section).
- [x] Branded logo preloader (`app/layout.tsx`, `RouteTransitions`, `globals.css`):
  - Initial load: visible from the first paint, hidden after hydration and fonts (500ms minimum, 1.2s font cap).
  - Navigations: shown only when a navigation takes longer than 350ms, as a soft veil over the current page.
  - Never stuck: cleared when the page arrives; a 10s failsafe for a failed or stalled navigation; a CSS-only fade-out after 3s when scripts never run. It never blocks clicks once hidden.
- [x] Motion:
  - Coordinated page entrance (each page's `<main>` rises in; heroes follow the preloader).
  - Staggered card reveals across home (stats, jobs, partners, testimonials, solutions), countries, hospitals, About, FAQs and the jobs feed; section reveals on country and job details.
  - Hover and press feedback on cards and buttons.
  - Reveals use backwards-fill animations, so they never override hover effects.
- [x] Motion safety:
  - Under `prefers-reduced-motion`, durations **and delays** are zeroed, nothing is hidden, and the preloader logo is static.
  - Without JavaScript all content is visible.
  - Printing shows everything and hides the preloader.

### Verification (2026-11-02, dev server at http://localhost:3000, Microsoft Edge via Playwright)

- [x] `pnpm --filter @health-arabia/web typecheck`: passed.
- [x] `pnpm --filter @health-arabia/web build`: passed (25 routes).
- [x] Figma frames inspected with the Figma MCP:
  - Pages: Home 351:571, Countries 351:953, Country Details 358:1339, Job Details 421:6082, Apply Job 421:6725, Start Now 375:1434 (access check).
  - Header variants: Home 2 551:6790, Home 3 551:8243.
  - Account dropdowns: 428:2715, 430:4233. Account triggers: 428:2648, 430:3873.
- [x] Visual inspection at 1440, 768 and 390px:
  - Pages: `/`, `/countries`, `/countries/saudi-arabia`, `/countries/bahrain`, `/jobs`, `/jobs/[id]`, `/jobs/[id]/apply` (approved doctor), `/hospitals`, `/hospitals/demo-zayed-military-hospital`, `/about`, `/faqs`, `/contact`, `/join`, `/start-now`, `/login/doctor`, `/login/facility`, `/register/doctor`, `/register/facility`.
  - Signed-in header and dropdown (doctor and hospital).
  - No horizontal overflow, no broken images, no new console errors.
- [x] Signed-in states were checked by mocking `/api/auth/me` and the apply-form response in the test browser only: no login, no session row, no database write. The apply POST was intercepted in the browser.
- [x] Apply Job behaviour after the refactor: submission is blocked until consent is ticked; then the same 22-field payload is sent with the typed values.
- [x] Interaction suite (27 checks) passed: mobile menu, sticky header, Join menu, login/registration/jobs/Join/Start Now routes, job link, country and hospital card clicks, keyboard focus, guide chips, FAQ open/close, reduced motion, web fonts.
- [x] Scroll, preloader and motion suite (56 checks) passed at 1440, 768 and 390px:
  - Navigation: footer link lands at top; back keeps the restored position; forward works; in-page anchor reaches its section.
  - Preloader: visible at first paint, hidden after load, never blocks clicks; no overlay on fast navigation; overlay on a navigation slowed to 1.5s, then cleared at the top of the new page; a failed navigation never leaves it up.
  - Motion: staggered cards start hidden, animate in and end fully visible; hover still lifts revealed cards.
  - Without JavaScript the preloader lifts by CSS and all content is visible; under reduced motion nothing is hidden, the entrance is neutralised and the logo is static.
- Console: only pre-existing errors remain (see "Known issues").
- Not run: Lighthouse; Arabic/RTL (not designed).

### Deviations from Figma kept on purpose (need a client decision to change)

- Apply Job (421:6725) field set and copy differ from the form the platform actually uses. Figma shows Specialization, a qualification-level select, a years select, Acceptable Locations, a drag-and-drop CV zone, Upload Certificates / Other Docs, a "How did you hear about us?" select and a toggle for private-sector availability, under the title "Apply for this Position". The live form keeps its existing fields, its title "Job Application Form", its anonymity explanation and its mandatory consent checkbox. Changing fields is form behaviour, outside Phase 1. Certificates belong to Phase 5.
- Apply Job keeps the job summary card above the form (not in Figma) so the doctor can see which job they are applying for.
- Header: the `Home 2` variant thumbnail shows the doctor name in teal bold, while the detailed trigger frame 428:2648 uses 14px regular navy. The detailed frame was followed.
- Account dropdown: Delete Account uses a trash icon; Figma reuses the log-out icon there, which reads as a placeholder.
- Job Details and Apply Job keep the employment type ("Permanent") in the meta row; it is real job data not shown in Figma.

### Unmet items from requirements 1–2 (data or assets, not code)

- Country images are static files for the six seeded GCC countries. Admins cannot upload or change them (no upload control; the public API returns `FileAsset.storageKey` as the image URL). The UI shows a branded fallback. Needs Phase 3.
- Figma's country-hero population and currency figures have no structured fields. Needs Phase 3 fields filled in by the client.
- Only Saudi Arabia has guide sections and cities. The other five countries show "Guide In Preparation".
- Header "Countries" dropdown (Figma 441:3788) is not implemented: the header content has no country list.
- Footer social icons appear only when social links are configured in Site settings.
- Figma has no mobile, tablet or Arabic designs; responsive behaviour follows the existing breakpoints.

### Known issues found (not changed in this phase)

- FAQ page hero shows the Hospitals title and text. This comes from Admin content (`/api/public/faqs` hero); fix it in Dashboard → site content.
- `/favicon.ico` returns 404: there is no favicon file and none is set in Site settings.
- `GET /api/auth/me` logs a 401 in the console for signed-out visitors (expected session check).
- Untracked `package-lock.json` files at the repo root and in `apps/web` in a pnpm repository (pre-existing).
- The preloader lives in the root layout, so it also shows on the initial load of portal pages (`/dashboard/*`, `/profile/*`, `/settings`).
- New interface text for the client to confirm: "All countries", "On this page", "Available Jobs in {country}", "Explore other countries", "Ready to practise in {country}?", "Browse the open positions our consultants are recruiting for."

## Later phases (not started)

- [ ] Phase 2: Healthcare and Hospital portal visual alignment
- [ ] Phase 3: Countries enhancement (Admin image upload, public URL resolver, structured key facts)
- [ ] Phase 4: Admin information architecture and permissions
- [ ] Phase 5: Healthcare categories and registration (types, specializations, certificates, DataFlow)
- [ ] Phase 6: Admin search, saved searches and lists
- [ ] Phase 7: Candidate pipeline (Admin gate, nominations, matching)
- [ ] Phase 8: Hospital plans
- [ ] Phase 9: Hardening and release
