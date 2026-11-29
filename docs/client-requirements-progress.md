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
- Header "Countries" dropdown (Figma 441:3788): done in the Phase 3 follow-up, see the Phase 3 section.
- Footer social icons appear only when social links are configured in Site settings.
- Figma has no mobile, tablet or Arabic designs; responsive behaviour follows the existing breakpoints.

### Known issues found (not changed in this phase)

- FAQ page hero shows the Hospitals title and text. This comes from Admin content (`/api/public/faqs` hero); fix it in Dashboard → site content.
- `/favicon.ico` returns 404: there is no favicon file and none is set in Site settings.
- `GET /api/auth/me` logs a 401 in the console for signed-out visitors (expected session check).
- Untracked `package-lock.json` files at the repo root and in `apps/web` in a pnpm repository (pre-existing).
- The preloader lives in the root layout, so it also shows on the initial load of portal pages (`/dashboard/*`, `/profile/*`, `/settings`).
- New interface text for the client to confirm: "All countries", "On this page", "Available Jobs in {country}", "Explore other countries", "Ready to practise in {country}?", "Browse the open positions our consultants are recruiting for."

## Phase 2: Healthcare Professional and Hospital/Clinic portal UI/UX (`apps/web` only)

- [x] **Phase 2 complete** (verified 2026-11-03; see "Verification" below)

Figma frames inspected (confirmed present in the current file): Doctor Dashboard 430:3164, Doctor Profile 430:2811, Hospital Dashboard 440:2294, Hospital Profile 430:4258, Hospital Settings 564:9584, Doctor Settings 652:3296, Request Medical Staff 440:3528; detail nodes 430:3016 (profile hero button) and 430:3541 (status pill).

### Scope delivered

Shared
- [x] One shared portal header (`portalHeaderContent` in `lib/home-content.ts`) instead of seven local copies. The portal frames show no "Nursing Services for Homes" item; the Request Medical Staff page previously passed an unused `userMenu` object hidden by `as any`.
- [x] Full site footer on the doctor dashboard, doctor profile, settings and job edit, as in the Figma portal frames. Request Medical Staff keeps the slim footer shown in 440:3528.
- [x] Shared portal layer in `portal.module.css`:
  - Components: notices (info, success, warning, danger), status badges with a dot instead of emoji, a consistent button set (teal, navy, quiet, danger), consent cards.
  - States: loading, error and empty states, a new `PortalStates` component.
  - Dialogs: the missing `modalHeader` and `modalCloseBtn` classes, every dialog capped at the viewport height, and responsive detail grids.
  - Facility map card: classes it referenced but never defined.
  - Values: profile hero buttons at the Figma values (12px radius, 12×24px padding, 15px), status pills at 6×12px, 40px between profile cards.
- [x] Icons: 16 iconsax icons in settings and the doctor edit dialog were invisible, because React 19 ignores iconsax's `defaultProps`. They now pass `color="currentColor"`. Affected: the password show/hide toggles, the Add/Remove row buttons, the Delete icon and the Next Step arrow.
- [x] Motion: the Phase 1 page entrance, plus one staggered reveal per list (stats, consent requests, applications, job cards, notifications, applicant groups, profile cards). Reduced motion is respected by the global rule.

Doctor
- [x] Dashboard (430:3164):
  - Consent requests restyled as cards, with emoji-free badges and the shared buttons. The explanatory copy is carried over verbatim.
  - Application statuses in readable case ("Hire Requested", "Not Selected"; previously lowercase), each with its own colour.
  - "Profile under review" and consent confirmations shown as notices.
  - Empty states for applications, recommendations and notifications.
- [x] Profile (430:2811): container-aligned review notices (they previously ran edge to edge on phones), 80px above the content and 40px between cards as in Figma, shared states.
- [x] Profile edit dialog: the six-step wizard stays centred inside the viewport at 1440, 768 and 390px. All 53 fields across the steps are reachable, and Escape closes it.
- [x] Settings (652:3296 / 564:9584): the show/hide password toggles render again, the language select uses the Figma chevron, and the deletion request dialog has dialog semantics, a named close button and Escape to close.

Hospital/Clinic
- [x] Dashboard (440:2294):
  - Job status badges without emoji; platform review feedback shown as notices.
  - Empty states for jobs, notifications and applicants; chart panel classes.
  - Revealed-candidate dialog rebuilt with dialog semantics, Escape to close, a named close button and a contact grid that stacks on phones.
  - Applicants stay anonymous (code, specialty and years only) until release, unchanged.
- [x] Profile (430:4258): the Figma map illustration replaces the abstract drawing; 80px above the content and 40px between cards; the edit dialog has dialog semantics, a close icon with a name and Escape to close; confirmation notice.
- [x] Settings, Request Medical Staff and job edit: shared header, states and dialogs. Job edit has no Figma frame and follows the same tokens.

Messages
- [x] Three-party chat:
  - Platform messages were labelled "Candidate Doctor": the API sends the sender's account role `PLATFORM_ADMIN`, and the chat only recognised `PLATFORM`. Fixed in the chat UI only.
  - The chat no longer jumps to the newest message on every 4-second poll; it scrolls only when a new message arrives.
  - Dialog semantics, Escape to close and a named close button; height capped with `dvh` on phones.

### Verification (2026-11-03, dev server at http://localhost:3000, Microsoft Edge via Playwright)

- [x] `pnpm --filter @health-arabia/web typecheck`: passed. `pnpm --filter @health-arabia/web build`: passed.
- [x] Signed-in screens were checked by mocking every `/api` response in the test browser only. Every write (POST/PATCH/DELETE) was intercepted and answered in the browser: no login, no session row, no database write. Fixtures follow the API response shapes.
- [x] 11 screens or states at 1440, 768 and 390px, with no horizontal overflow and no console errors:
  - Doctor: dashboard (full, pending review, empty), profile, settings.
  - Facility: dashboard (full, empty), profile, settings, Request Medical Staff, job edit.
- [x] 79 interaction checks passed at all three widths:
  - Dialogs (doctor edit, facility edit, deletion, revealed candidate, chat): centred inside the viewport, close on Escape.
  - Doctor edit wizard: all six steps walked. The only fields not on screen are the two hidden file inputs, opened by visible Upload buttons.
  - Settings: password toggles visible and working.
  - Facility dashboard: no candidate identity shown.
  - Existing actions send the same requests as before: Request to hire (`/api/facility/hire-requests`), Grant Consent (`/api/doctor/consent/:id/grant`), chat send (`/api/conversations/:id/messages`).
  - Chat labels platform messages "Platform Coordination".
- [x] Signed out: doctor and facility dashboards and the doctor profile redirect to their login page with `returnTo`. `/settings` redirects to `/join`, the existing role chooser.
- [x] Public pages re-checked after the shared changes (12 routes at 1440 and 390px): no overflow, no new errors.

### Open items

- **Application workflow, deferred:** the Apply Job form (Figma 421:6725) still differs from Figma in its fields and consent controls. It was not changed in this visual phase. Reconcile it in the application-workflow phase, together with healthcare categories, certificates and DataFlow, Admin review before hospitals see candidates, and anonymous hospital recommendations.
- Public pages (Phase 1 follow-up): 5 iconsax icons have the same invisible-icon defect: the registration password show/hide toggles (`DoctorRegistrationWizard.tsx`) and the About step arrows. Each needs `color="currentColor"`. They are outside this phase's portal scope, so they were not changed.
- Figma inconsistency: the portal frames place "Available Jobs" next to the account menu, while the Header variants (Home 2 / Home 3) keep it in the nav. The shared header keeps the nav placement.
- No Figma frame exists for: job edit and resubmit, consent requests, the revealed-candidate dialog, the three-party chat, the deletion dialog, or loading/error/empty states. These follow the shared tokens.
- Request Medical Staff and job edit keep their native select arrows; their inline padding would need a markup refactor to take the Figma chevron.
- Not run: Lighthouse; Arabic/RTL (not designed).

## Phase 3: Country management (Admin dashboard, API, database, public website)

- [x] **Phase 3 complete** (verified 2026-11-03; see "Verification" below)

Figma frames inspected (confirmed in the current file): Countries 351:953, Country Details 358:1339, and its hero 358:1360 (population and currency layout).

### Carry-over fix
- [x] The five invisible public icons now render: the registration password show/hide toggles (`DoctorRegistrationWizard.tsx`) and the About step arrows. Each passes an explicit `color="currentColor"`, as verified in Phase 2. Checked in the browser: both toggles paint `#8E9BAA` and all four arrows paint teal. No uncoloured iconsax icons remain in `apps/web`.

### Delivered
- [x] **Database** (migration `20261103120000_country_management`, additive only):
  - `Country`:
    - Optional `populationEn`, `populationAr`, `currencyEn` and `currencyAr`.
    - `showInDirectory`, backfilled from the previous rule (available and GCC), so the public Countries page was unchanged after migrating.
  - `CountryGuideSection.isPublished`, defaulting to true (existing sections stay visible).
  - Applied with `prisma migrate deploy`. No reset, and no applied migration edited.
- [x] **API** (Admin endpoints require the platform-admin session; every change is audited):
  - **Country fields:** edit population and currency (English and Arabic), Countries page listing, guide visibility, availability, GCC destination and position. New countries start hidden, as before.
  - **Country image:** upload, replace and remove through the existing private file storage, as a `CONTENT_IMAGE` served publicly by the file route. No new storage provider.
    - Accepts only JPEG, PNG or WebP whose bytes match the declared type, up to 5MB. SVG and HTML are rejected.
    - Replacing or removing keeps earlier files.
  - **Guide sections:** can be hidden and shown again (never deleted). Cities keep their existing add, edit and deactivate controls.
  - **Public URLs:** images resolve to `/images/...` for seeded files or `/api/files/:id/download` for uploads. Storage keys are no longer sent to the website.
  - **Countries page and detail:**
    - The page lists countries with `showInDirectory`; equal positions are ordered by name.
    - A country's page is reachable whenever it is listed. Its guide sections appear only when the guide is published and the section isn't hidden.
    - Population and currency are returned only when entered, with Arabic falling back to English.
  - **Job search unchanged:** job search, homepage search and Request Medical Staff keep their existing rule (available and GCC destination).
- [x] **Admin dashboard:**
  - Country page: key facts fields, separate "Display on the website" and "Registration, job forms and job search" groups, and confirmations before removing a country from the Countries page or hiding it.
  - Country image manager: preview, upload or replace, and remove with confirmation, with type and size checks.
  - Guide sections: a "Show this section" switch and a Hidden badge.
  - Countries list: shows the Countries page listing and the forms/job search availability separately, including image status.
- [x] **Website:**
  - The Countries listing and country pages use Admin-managed images.
  - Population and currency appear in the country hero (Figma 358:1360 layout) only when real values exist.
  - Facts, cities and guide content come only from the database.
  - Branded gradient fallbacks are used when there is no image.

### Verification (2026-11-03)
- [x] `prisma migrate status`: 11 migrations, up to date. `prisma migrate diff` between the database and the schema: empty, before and after.
- [x] Typecheck and production build passed for api, dashboard and web.
- [x] Backfill preserved the Countries page: the same six countries in the same order before and after migrating. Job filter countries unchanged.
- [x] Live checks against the running API, using an Admin session: 37 checks. One first failed because the test set Kuwait to a position tied with Saudi Arabia, which had no defined tie order. After ties were ordered by name it was re-tested and passed; all others passed first time.
  - **Access and validation:** every Admin country endpoint returns 401 without a session. SVG, mislabelled and oversized uploads are rejected and store nothing.
  - **Image and facts:** a real PNG uploads and is served publicly without a session. The public page shows the facts and the uploaded image URL; other countries show no facts.
  - **Hiding and visibility:** a hidden section disappears but is kept. With the guide off, the page stays reachable without sections. A deactivated city leaves the page.
  - **Directory vs job search:** a de-listed country leaves the Countries page and its address returns 404, while job search and homepage search still offer it.
  - **Order and image removal:** position changes the order (ties by name). A removed image falls back while its file record is kept.
- [x] Every test edit was restored. After restoring, countries, guide sections and cities matched the pre-test snapshot field for field (checked twice). Both test Admin sessions were signed out.
- [x] Visual checks at 1440, 768 and 390px:
  - Countries listing, Kuwait (with test facts and image), Saudi Arabia and Bahrain.
  - The Admin countries list and country page.
  - The no-image fallback (listing and detail).
  - The carry-over pages (About, registration, Jobs).
  - No horizontal overflow, broken images or console errors.

### Test residue (left on purpose, identified)
- One test image is left: `FileAsset` `01a1a165-f5ed-706a-b380-77ccd4ef0692`, 27,821 bytes, at `private/content_image/aa215949-2b90-45d8-8aaf-da3cb0561ca2-phase3-test-image.png` under the API's private storage. No country references it. The file is not tracked by Git, and its `FileAsset` row is an unreferenced record.
- 12 append-only audit entries from the test edits and restore, plus one from the ordering re-test.

### Client and data requirements
- Approved country images for the six GCC countries, if the current seeded images are to be replaced. Admins can now upload them.
- Approved population and currency wording (English and Arabic) for each country. These are empty until entered; nothing was invented.
- Guide sections and cities for Bahrain, Qatar, the UAE, Oman and Kuwait. Only Saudi Arabia has guide sections; Saudi Arabia and the UAE have cities.
- Arabic summaries and guide sections, if the Arabic site is to be launched. Arabic fields exist but are mostly empty.

### Phase 3 follow-up: header Countries dropdown (Figma 441:3788)
- [x] Figma `441:3788` re-checked: still the Countries dropdown (200px panel, "All Countries" first, 10/16px rows, 14px text, current row bold on `#F0F5FA`, 1px `#E0E5EB` border, two-layer shadow).
- [x] Built in `SiteHeader.tsx` and `site.module.css`. Uses the existing public Countries API (`/api/public/countries`, loaded once per minute); no new endpoint, field, migration or data change. Only countries listed on the Countries page appear; job-search country options are a separate list and untouched. If the list cannot load, the plain Countries link remains.
- [x] Desktop: opens on mouse hover and from a chevron button (keyboard and touch). Arrow keys, Home, End and Escape work; tabbing out closes it.
- [x] Tablet and mobile (up to 1240px) use the existing drawer: Countries row plus a 44px disclosure button that expands the same list inline, with 44px rows.
- [x] Active states: Countries stays active on any country page; "All Countries" is current on `/countries`; the open country is current on its own page.
- [x] Checks (Edge, real API, read-only): 50 checks at 1440, 1280 touch, 768 and 390 passed. One failed only because the test read the panel before its 160ms fade-out finished; re-tested with a wait and passed. Typecheck passes.

## Phase 4: Healthcare professional categories, registration data, secure documents and Admin registration review

Delivered under the requested "Phase 4" name. In the older list below this covers the item called "Phase 5: Healthcare categories and registration" plus the healthcare registrations part of "Admin information architecture". Healthcare search, saved lists, matching, recommendations, hospital plans and the new job-application approval workflow were not touched.

### Delivered
- [x] Eight Healthcare Types as managed reference data (`HealthcareType`): Doctors, Nurses, Physiotherapy, Dentistry, Laboratories, Radiology Technicians, Pharmacy Technicians, Pharmacists. Separate from the medical Specialty list; that list and its Admin management are unchanged. Arabic names are empty because the client has not supplied them.
- [x] Migration `20261104100000_healthcare_registration` (additions only): `HealthcareType` table with the eight rows, `DoctorProfile.healthcareTypeId` and `dataflowStatus` (NOT_STARTED, IN_PROGRESS, COMPLETED), and `DoctorDocument` (private certificate and DataFlow documents, one file per row). Profiles that existed before were created by the doctor-only flow, so they were set to Doctors. Nothing was reset or edited. Seeds (`seed-reference.ts`, `seed.ts`) add the eight types create-only; the reference seed was run and reported 0 created, 8 already present.
- [x] Existing fields reused, not duplicated: name, date of birth, gender, nationality, residence, photo, job title, specialties, experience, qualifications (`DoctorEducation`), licences (`DoctorLicense`), work history, CV. The account role stays `DOCTOR` internally; the UI says "Healthcare professional".
- [x] `POST /api/auth/register/doctor` now validates and stores all of it: Healthcare Type (required), specialty (required for Doctors only, as in the original flow), additional specialties, at least one qualification, strict dates, certificates, DataFlow status and documents. Uploaded files can only be claimed if they are unowned and of the right kind; before, a wrong or already-owned file id was silently ignored. The account starts in the existing `PENDING_REVIEW` state and the submission is written to the audit history. New public list: `GET /api/public/healthcare/options`.
- [x] Registration wizard rewritten for all eight types: no more prefilled demo values (Figma sample text is now placeholders), Healthcare Type and Admin-managed specialties, gender and nationality, new Certificates and DataFlow step, per-step validation, private uploads. Seven steps; step 6 is not in Figma and reuses the existing styling.
- [x] Separate Admin queues: "Healthcare registrations" (`/healthcare-registrations`, with a Healthcare Type filter, DataFlow column and its own badge count) and "Hospital registrations" (`/accounts`, facilities only). Opening a professional through the old `/accounts/:id` link redirects to the healthcare page.
- [x] Admin detail view: Healthcare Type, specialties, DataFlow status, and a Private documents card (CV, photo, certificates, DataFlow documents). Existing approve, reject and suspend actions, mandatory reasons, reviewer, timestamp and audit trail are reused. Registration status is labelled as the account status, separate from job application status.
- [x] Privacy: every Admin read of someone else's private document writes an `ADMIN_VIEWED_PRIVATE_DOCUMENT` audit entry. The owner sees their own type, DataFlow status and documents on `GET /api/doctor/profile`. No hospital-facing response includes the new fields.

### Verification (2026-11-04)
- [x] `prisma validate`, migration status (12 applied, up to date, no drift), typecheck and production builds for api, dashboard and web.
- [x] API checks with synthetic accounts (90 checks; one failed only because my test reused an email, re-tested with a unique email and passed):
  - Required-field and validation errors; registration for each of the eight types with a photo, CV, certificate and DataFlow document; accounts start in PENDING_REVIEW.
  - Pending accounts can sign in but cannot apply or save jobs (`ACCOUNT_NOT_APPROVED`); an approved account passes that gate.
  - Owner can open own documents; another professional gets 403; signed-out gets 401; an unclaimed or foreign file cannot be claimed.
  - Admin list, type filter, detail, approval, rejection (reason required), reviewer and timestamp, and audit history; rejected accounts lose their session.
  - The two existing professional accounts, applications, jobs, facilities and countries were unchanged.
- [x] Browser checks (Edge, 1440, 768, 390): wizard (empty state, validation, full submission of a Dentistry profile, step layouts) and Admin screens (healthcare queue, type filter, hospital queue, detail with documents, reject through the screen). No page errors. One 10px overflow on the 390 detail page and a clipped Action column on the 1440 queue were found and fixed.
- Not tested live: a hospital (facility) session opening a professional's document. The code path only allows it with an approved identity release that references the file, and no release, application or hire request references the new documents (checked in the database).

### Test fixtures left behind (identified)
- 9 synthetic accounts named "ZZ P4 TEST ..." / "ZZ P4 UI TEST ...", emails `@example.invalid`. All are closed (8 REJECTED, 1 SUSPENDED), no open sessions. They cannot be deleted because the audit log is append-only.
- 33 private files named `ZZ-P4-TEST-*` plus the UI test uploads, linked to those accounts, in private storage (Git-ignored).
- Audit entries for the registrations, approvals, rejections and Admin document opens.

### Open items and unresolved category-specific data
- The client has not said whether specialty, licences, a CV, certificates or a DataFlow document are required per Healthcare Type. Only Doctors require a specialty (existing behaviour); everything else is optional apart from one qualification.
- The exact DataFlow statuses are my assumption (Not started, In progress, Completed); a DataFlow reference number is not collected. Confirm with the client.
- Qualification, licence and certificate wording is free text; category-specific lists (for example nursing or pharmacy licensing bodies) are not defined.
- Arabic names for the eight types.
- Residence and nationality now use the complete country list (fixed in Phase 5).
- Changing Healthcare Type or documents after approval has no flow yet (the existing profile-edit review does not cover them).
- Registration uploads are anonymous until the account is created; the file id acts as the claim token.
- Admin "Approved" and "Rejected" KPI cards were removed from the two scoped queues because the API counts them across both account types.
- Date of birth and some dates in the Admin detail still show raw date-time text (existing).

## Phase 5: Admin Healthcare Database, filters, saved searches and lists

Admin-only. Matching, recommendations, the revised job-application approval and hospital plans were not started. Hospitals and professionals cannot reach any of this (every route is behind the platform-admin guard).

### Delivered
- [x] Healthcare Database (`/healthcare-database`, API `GET /api/admin/healthcare/profiles`): server-side search and filters for Healthcare Type, medical Specialty (primary or additional), country of residence, nationality, job destination (GCC), experience range, qualification text, certification text, certificates yes/no, DataFlow status, registration status, availability and free text (name, job title, email, phone). Filters combine; several values per filter; sort by registered, name, experience, Healthcare Type or updated; pagination; Clear filters; active-filter chips; the view is kept in the URL. Healthcare Type and Specialty stay separate filters.
- [x] Profile detail (`/healthcare-database/:id`): profile, qualifications, licences, history, private documents (opens are audited), list membership, link to the registration review.
- [x] Saved searches, private to the Admin who saved them: save, rename, update, run, delete. Another Admin's search is invisible and cannot be run, renamed or deleted (404).
- [x] Healthcare lists (`/healthcare-lists`): create, rename, delete, add and remove professionals. Only APPROVED professionals can be added. One professional can be in many lists and never twice in one list (database unique constraint, tested with simultaneous requests). Lists are shared between Admins (decision below).
- [x] Audit: every saved-search and list action is written to the audit history, and each search or list read is recorded as an Admin identity view (record ids only).
- [x] Nationality and residence data loss fixed. New `WorldCountry` list (249 ISO 3166-1 countries and territories, English names only) used for nationality and residence in registration, the profile edit dialog and the profile change review. Job destinations still come from the Country table and are unchanged (6; job and home search checked). Unknown countries are now rejected instead of silently dropped. Existing nationality/residence values were copied across by the migration, and the old destination link is kept in sync when the country is also a destination, so older readers keep working. The hospital reveal view and Admin screens show the full names.
- [x] Migration `20261105100000_healthcare_database` (additions only): `WorldCountry`, `DoctorProfile.nationalityIso/residenceIso`, `HealthcareSavedSearch`, `HealthcareList`, `HealthcareListMember`. Seeds add the country list create-only (reference seed run: 0 created, 249 already present).

### Verification (2026-11-05)
- [x] Schema validation, migration status (13 applied, up to date, no drift), typecheck and production builds for api, dashboard and web.
- [x] API: 89 checks with synthetic professionals, all passed first time. Covers 401/403 on every route group, each filter alone and combined (type, specialty, residence, nationality, destination, experience, qualification, certification, certificates, DataFlow, status, availability), invalid filters, sort, pagination, clearing filters, saved-search ownership, list membership (no duplicates, multiple lists, concurrent adds, approved-only), audit entries, unapproved professionals still blocked from applying, documents still private, no change to applications, identity releases, facilities or registration status, and the country fix end to end (register, change request, Admin approval).
- [x] Browser (Edge): Admin database, filters, saved searches, add to list, profile, lists (42 checks, 1440/768/390, no horizontal scroll, no page errors); registration form and edit dialog show the full country lists while job destinations stay six.
- Not tested live: a hospital session against the new routes (the guard is the same role check that already refuses professionals with 403).

### Test fixtures left behind (identified)
- 6 synthetic professionals "ZZ P5 TEST A-F" (@example.invalid): 4 SUSPENDED, 2 REJECTED, no open sessions. Not deletable (append-only audit log). One approved profile change request for fixture A (its values were put back).
- Test files `ZZ-P5-TEST-*` in private storage (Git-ignored); audit entries for all test actions. Test lists and saved searches were deleted (listed in the audit history).

### Pending client decisions / remaining gaps
- Category-specific requirements per Healthcare Type and the exact DataFlow status values are still pending (not invented). The filters use the three existing values.
- Whether lists should be shared between Admins (built) or private, and whether lists/searches need sharing or export.
- Whether "country" in filters should also cover other fields; built as residence, nationality and GCC job destination.
- Arabic names for countries and Healthcare Types.
- The job application form still limits nationality to the destination countries (out of scope: application workflow); it also falls back to the first country when none is saved.
- Specialty and qualification filters match existing free text (qualification/certification text), not a controlled list.

### Follow-up: specialties by Healthcare Type (requested by the client contact after Phase 5)
- [x] Each Healthcare Type has its own specialty list (many-to-many: one specialty can serve several types, e.g. Hospital Pharmacy for Pharmacists and Pharmacy Technicians). Migration `20261106100000_specialties_by_healthcare_type` (additive); the six earlier specialties were assigned to Doctors.
- [x] Starter specialties added for all eight types (98 new, English and Arabic names; create-only seed, idempotent, an Admin's edits and type assignments are never overwritten): Doctors 32 (6 earlier + 26), Nurses 17, Physiotherapy 8, Dentistry 10, Laboratories 11, Radiology Technicians 10, Pharmacy Technicians 6, Pharmacists 12. **These lists were written by me at the request of the client contact and the Arabic wording has not been reviewed by the client.**
- [x] Admin page "Specialties" (`/specialties`, API `/api/admin/specialties`): tabs per Healthcare Type and Unassigned, search (English and Arabic), add, edit names, assign types, order, activate/deactivate. Never deleted; the slug never changes on rename. A specialty must have at least one type; a duplicate name points at the existing one; removing a type that professionals still use asks for confirmation (they keep their specialty). Every change is in the audit history. Site content > Specialties now points to this page.
- [x] Registration form: only the chosen type's specialties are offered (select and additional pills); changing the type clears a specialty the new type does not offer; the API enforces the same rule (400 INVALID_SPECIALTY). Doctors still require a specialty; other types are optional. Profile edit dialog and profile change requests follow the same rule (saved specialties stay visible).
- [x] Healthcare Database: the specialty filter narrows to the selected Healthcare Types. Job forms, job search and home search keep the whole active list (job postings are not tied to a Healthcare Type yet).
- [x] Verification (2026-11-06): API 69 checks (all passed), registration form 32 checks, Admin Specialties page 32 checks at 1440/768/390 (no horizontal scroll, no page errors); typecheck and production builds for api, dashboard and web; migration status clean; seed re-run creates 0.
- Test residue: 11 synthetic professionals "ZZ P6 TEST ..." (all REJECTED, no open sessions; cannot be deleted because the audit log is append-only). The two test specialties created during verification were removed (my own rows) so they never appear in real forms; their audit entries remain.
- Pending client decisions: review of the English/Arabic specialty names; whether job postings should be tied to a Healthcare Type (job forms and filters now show ~100 specialties in one list, ordered by Healthcare Type); whether the specialty should be required for other types.

## Website motion, country photo gallery and country content (requested by the client contact after Phase 5)

### Delivered
- [x] **Country photo gallery.** New `CountryGalleryImage` (migration `20261107100000_country_gallery`, additive). Admin manager inside the country editor: upload several JPEG/PNG/WebP photos (5MB, bytes checked, same safe storage), captions in English and Arabic, credit / licence / source link, show or hide, reorder (buttons and drag and drop), remove from the gallery (the file is kept), up to 40 photos per country, every change audited. Public API: country page returns `gallery`, the listing returns `galleryCount` and previews.
- [x] **28 real photos seeded** (Saudi Arabia 4, Bahrain 5, Qatar 5, UAE 5, Oman 6, Kuwait 3), openly licensed photos from Wikimedia Commons (CC BY / CC BY-SA), 1600px, stored in `apps/web/public/images/countries/gallery/`, each with author, licence and source link shown in the lightbox and in a credits list. Create-only seed: a photo an Admin removes is not brought back. **The client should confirm they are happy with these photos and licences, or replace them with their own from the dashboard.** Some countries have fewer photos (Kuwait 3) because few suitable photos were available.
- [x] **Countries pages** (listing and detail): hero crossfade slideshow with slow zoom, bento photo gallery with hover zoom and captions, accessible lightbox (focus trap, Escape, arrow keys, swipe, thumbnails, counter, attribution), card hover crossfade and "N photos" badge, scroll-spy guide navigation with progress line, animated city chips and guide cards.
- [x] **Content for the five countries that had none** (Bahrain, Qatar, UAE, Oman, Kuwait; create-only seed): six English guide sections each (Location, Social climate, Population, General information, Currency, Healthcare & licensing), key facts (approximate population, currency in English and Arabic) and cities (5 each; the UAE gained five more next to Abu Dhabi and Dubai). Saudi Arabia was not touched (its guide text came from the client). **Written by me at the client contact's request; figures are approximate and the text should be reviewed by the client before launch.** Arabic guide text was not written (the Arabic site is not launched).
- [x] **Site-wide motion** (no new dependencies): scroll progress bar, header that tucks away on scroll down and returns on scroll up, word-by-word headline reveals, count-up numbers, destination ticker on the home page, richer reveal variants (fade, slide, scale, blur, mask), animated gradients and floating shapes in heroes, hero parallax, button light sweep, card tilt and hover lift, testimonial autoplay, footer and form micro-interactions. Tuning variables are at the top of `src/styles/motion.css`. Everything respects reduced motion, pauses when the tab is hidden, disables pointer effects on touch, and leaves content readable without JavaScript.

### Verification (2026-11-07)
- [x] Typecheck and production builds for api, dashboard and web; migration status clean; seeds re-run create nothing.
- [x] API: 41 checks (gallery counts and attribution for all six countries, all 28 photos served, content for the five countries, Saudi untouched, job destinations still 6, upload validation, hide, edit, reorder, remove, audit).
- [x] Admin gallery manager in the browser: 16 checks at 1440/768/390 (upload, details, hide/show, move, remove with confirmation, no horizontal scroll).
- [x] Public Countries pages: listing, six country pages, lightbox at desktop, mobile and reduced motion, hover crossfade, layout shift 0.000, no horizontal scroll at 1440/768/390.
- [x] Site-wide motion: 12 pages at 1440 and 390 (all content revealed, no errors, layout shift 0.000, no sideways scroll), reduced motion, no-JavaScript, header behaviour. One real bug found and fixed: the motion layer tagged buttons before React finished hydrating (hydration warning on the doctor login page); tagging now happens on first hover/focus.

### Test residue
- Two small test images uploaded to the Kuwait gallery during verification were removed from the gallery; their file records remain in private storage (Git-ignored). Audit entries remain.

### Open items
- Client review of the photos and licences, the new country text, and the approximate population figures.
- Arabic guide sections for the countries; Saudi Arabia has no key facts (its own text says a different population, so none was added).
- The home page statistics show "60 Employers" twice (the second reads "Waiting for Candidates"); this is existing content and can be edited in Site content.
- The home page shows "[Demo]" job posts (existing seed data).

## Candidate pipeline: platform-screened applications and recommendations (2026-11-04)

Spec `docs/superpowers/specs/2026-11-04-candidate-pipeline-design.md`, plan `docs/superpowers/plans/2026-11-04-candidate-pipeline.md`. Branch `feature/candidate-pipeline` (baseline commit `576cf0d` holds all earlier uncommitted work).

- [x] New `JobCandidate` table (migration `20261109100000_job_candidates`, backfills every application; PG13+). `HireRequestItem` now points at the candidate.
- [x] Applications go to the platform first (Under review); the hospital sees a candidate only after an Admin forwards it.
- [x] Admin recommends approved, available professionals from ranked suggestions or the Healthcare Database profile; they reach the hospital anonymously; the professional learns of it only when selected.
- [x] Hospital sees forwarded candidates only (no source, no names), selects some, sends a hire request, can ask for more candidates (once per 24 h), can close a job (open candidates become Not selected).
- [x] Professional sees simple statuses only: Under review / Your consent is needed / Hired / Not selected / Withdrawn.
- [x] Admin dashboard: Candidates tab on the job page, screening queue at `/applications`, "Recommend for a job" on profiles, overview counts from candidates.
- Evidence: `apps/api/test-candidate-pipeline.ts` 225 PASS, `test-e2e-workflow.ts` 11/11, `candidates.test.ts`, `scripts/e2e/p9-admin.cjs` and `p9-web.cjs` pass; api/dashboard/web typecheck clean; migration dry-run on a throwaway DB with hire items.

### Open items
- Admin rejects a recommended professional who then applies: they see "Not selected" at once. Proposed: reset to platform review in that case (needs approval).
- Consent card shows "Confidential Client Institution", not the hospital name: client to confirm.
- `prisma migrate dev` fails on the shadow DB because `20261108100000_hospital_plans` uses SAR, which only the seed creates; deploy works.
- Admin release approve/reject/revoke routes have no state guards (pre-existing).

## Homepage enhancement brief, Phase 1 (2026-11-05)

Brief: `docs/health-arabia-homepage-enhancement.md` (its checklist holds the verification details).

- [x] Hero uses the supplied team photos (`healthcare-team-desktop.png` / `-mobile.png` via `<picture>`), CSS overlay, real HTML text; primary action "Apply For Free" -> /join.
- [x] Compact responsive hero search (same GET /jobs filters).
- [x] Latest jobs carousel (3/2/1 per view, autoplay with pause), published jobs only, facility hidden.
- [x] Destination ticker: one row, pause button, keyboard focus pauses, reduced motion static.
- [x] Preloader: min 0.7 s, hard cap 3 s (also without JavaScript); page-change veil min 250 ms.

## Later phases (not started)

- [ ] Admin information architecture and permissions (the healthcare registrations queue was done in Phase 4 above)
- [x] Healthcare categories and registration (types, specializations, certificates, DataFlow): delivered as Phase 4 above
- [x] Admin search, saved searches and lists: delivered as Phase 5 above
- [ ] Phase 7: Candidate pipeline (Admin gate, nominations, matching)
- [ ] Phase 8: Hospital plans
- [ ] Phase 9: Hardening and release

## Work log 2026-11-08 → 2026-11-28 (moved from claude-handoff.md on 2026-11-28)

## Done, uncommitted (verified)
- Homepage Phase 1 (`docs/health-arabia-homepage-enhancement.md`, checklist ticked): hero photos, compact search, jobs carousel, one-row ticker with pause, preloader min 0.7 s / cap 3 s.
- Home hero slider (spec `docs/superpowers/specs/2026-11-05-home-hero-slider-design.md`): table `HomeHeroSlide` (migration `20261110100000_home_hero_slides`, applied; backup in session scratchpad), admin API `/admin/content/hero-slides`, dashboard page `/home-banners`, web `HeroSlider` with CSS 3D depth. 3 slides published (`apps/api/scripts/add-sample-hero-slides.ts`). Tests: `apps/api/test-hero-slides.ts` 71 PASS, `scripts/e2e/hero-banners-admin.cjs`, `scripts/e2e/hero-slider.cjs`.
- Dashboard redesign Phase 1 (spec `docs/superpowers/specs/2026-11-08-dashboard-redesign-phase1.md`): Inter font (`@fontsource-variable/inter`), tokens, `src/status.ts` (human labels), new ui components, regrouped sidebar, new Applications list (row opens page) and Application page (actions, stepper, prev/next). API: detail returns submission/documents/reviewQueue. Test `scripts/e2e/dashboard-p1.cjs` PASS; `test-candidate-pipeline.ts` PASS; dashboard tsc + vite build OK.
- Admin token helper for local tests: `scripts/e2e/admin-token.ts` (cookie `ha_admin_session`; `--revoke <t>`).

## Open
- Site content still shows duplicate "60 Employers" stats and "Location/Job Type" labels (client edits in Site content).
- Some applied candidates have no Application row (list shows id null; opens job page) — data check.
- `prisma migrate dev` broken on shadow DB (hospital_plans migration needs SAR); use `migrate diff` + `migrate deploy`.
- Plans code (Starter/Professional/Enterprise, job limit enforced) conflicts with the homepage brief Phase 2 — client decision pending.
- Two orphan API `tsx watch` processes (PIDs 1572, 8812) may still exist; API was restarted from a Claude session.

- Dashboard redesign Phase 2 (spec `docs/superpowers/specs/2026-11-08-dashboard-redesign-phase2.md`): Jobs list (tabs, row opens job), Job page (Candidates / Job details / History, header actions), Recommend from Suggestions / a Healthcare list / Search. API: `GET /admin/jobs/:jobId/candidates/list-preview`, `POST /admin/jobs/:jobId/candidates/recommend-list` (skips ineligible), shared `recommendProfessionals()`. Tests: `test-recommend-list.ts`, `test-candidate-pipeline.ts`, `scripts/e2e/dashboard-p2.cjs` (67) + p1 PASS.

- Dashboard redesign Phase 3 (spec `...-phase3.md`): Talent pool at `/healthcare-database` (lists panel, filter chips + More filters drawer, saved searches, selection: add/remove list, recommend to job), old `/healthcare-lists` URLs redirect; profile page restyled with candidacies + activity. API: `POST /admin/candidates/recommend-to-job`, `?listId=` on profile search. Tests: `test-recommend-list.ts`, `scripts/e2e/dashboard-p3.cjs` (74) + p1/p2 PASS. If the dashboard looks stale on Windows, restart Vite.

- Dashboard redesign Phase 4: every page full width on the shared components (CSS in `src/styles/phase4-a.css` + `phase4-b.css`; `.appsPage`/`.talentPage` caps removed; tabs never show a scrollbar). Plan requests rows open the hospital account (Plan card: Activate/Decline/Cancel). Registrations "All" tab bug fixed. Unused: `KpiStatsBar`, `FilterBar`, `ReviewQueueTable`, `AdminHeader` (not deleted). Checks: dashboard tsc + vite build OK; e2e p1/p2/p3/hero-banners-admin PASS.

- 2026-11-10 (uncommitted): Hiring rework: `/hiring` desk (API `GET /admin/hiring/desk`, one sidebar badge), job Candidates tab is a pipeline board (API adds `hire` stage per candidate), Hire requests 3 tabs (`attention=action|waiting`, `status=COMPLETED,CANCELLED`), Applications removed from sidebar (pages kept, alias to desk). Also: Media library `/media` + `ImageField` (API `/admin/content/media`), dashboard polish layer `styles/polish.css`, sidebar regrouped (Healthcare professionals / facilities), plan form + subscribers tab, facility page officer card, registration form required fields (`DoctorProfile.otherSpecialty`, migration `20261111100000`). e2e p1/p2 updated and PASS. Production needs `NEXT_PUBLIC_SITE_URL` for uploaded sharing images.

- 2026-11-10 (uncommitted): Dashboard bilingual EN/AR. `src/i18n.ts` (`t`/`tr`, lang in localStorage `ha_admin_lang`, switching reloads), Arabic in `src/i18n-ar.ts` keyed by English text (missing = English). Toggle in top bar and login. RTL: `styles/rtl.css` (manual) + `styles/rtl-auto.css` generated by `node scripts/gen-dashboard-rtl.cjs` (re-run after CSS changes). Arabic font IBM Plex Sans Arabic. Phone/email values isolated LTR (`ltrValue`). Still English: data from the DB (specialties, cities, healthcare types, employment types, content text) — needs API to return Arabic names. e2e p1/p2/p3/hero-banners-admin PASS (p3 updated for approved-only talent pool).

- 2026-11-11 (uncommitted): Hospital dashboard redesign (spec `docs/superpowers/specs/2026-11-11-facility-dashboard-design.md`). Sidebar app at `/dashboard/facility` (layout + `components/facility/*`: FacilityShell, FacilityData context, CandidatesTable, ui, facility.module.css): Overview, Jobs (+ job page), Candidates (select -> Request hire), Messages (`/api/conversations`), Hospital profile (moved from `/profile/facility`, old URL redirects), Plan, Post a job (reuses `request-medical-staff`). Site header/footer hidden in the shell (`HideInFacilityShell`); no route veil between dashboard pages. No API changes. Test `scripts/e2e/facility-dashboard.cjs` 22 PASS (read-only). Also: hospital registration all fields required (web + API).

- 2026-11-26 (uncommitted): Hiring workflow correction. Identity disclosure = admin decision only (no doctor consent): migration `20261126100000_admin_disclosure_and_offers` (applied to the real DB; backup `D:/eslam/backups/healtharabia-before-offers-2026-11-26.dump`) drops the consent CHECK, rewrites the chat/message triggers, adds `HireRequestItem.offer*` + `OfferStatus` + `EMPLOYMENT_OFFER`. Hospital makes/withdraws an offer (`POST /facility/hire-requests/items/:id/offer[/withdraw]`); only the candidate answers (`POST /doctor/offers/:id/accept|decline`); old consent routes return 410; placement needs offer ACCEPTED; admin `close-without-hire`. Shared stage filters in `api/src/lib/hiring.ts`. Admin job Candidates tab = workspace (pipeline strip, Applicants / Database matches / Find tabs, search + stage filter, table, `CandidatePanel` with disclosure + offer boxes, documents, timeline; API `GET /admin/candidates/:id`). Tests run on a copy DB `healtharabia_test` (API :4100, dashboard :5174): pipeline 279, e2e-workflow 11/11, recommend-list, unit 5/5, dashboard p1/p2/p3, `hiring-workspace.cjs` 31/31; `facility-dashboard.cjs` 24/0 on the real stack. `p9-web.cjs` is stale (old hospital UI).

- 2026-11-27 (uncommitted, NOT RUN): Recruitment V2 backend foundation. New `lib/recruitment.ts` (4-stage resolver), `lib/recruitment-privacy.ts` (permissions, allowlists, safe notifications, identifying-text check), `lib/recruitment-actions.ts` (permission changes, close case), `routes/admin-recruitment.ts`; endpoints `GET /admin/recruitment`, `POST /admin/hire-requests/releases/:id/permissions`, `POST /facility/candidates/:id/not-interested`, `GET /doctor/opportunities`. Migration `20261127100000_recruitment_v2_privacy` PREPARED, NOT APPLIED. Until it is applied + `prisma generate` + API restart, the :4000 dev API returns 500 on public jobs, doctor dashboard/offers, admin hiring lists. Typecheck only (scratch copy with generated client). Tests prepared: `test-recruitment-v2.ts`; old suites need updates (approve no longer opens chat, revoke keeps case open, offers need both identities, hospitals cannot download CVs).

- 2026-11-27 Phase 03: migration fixed (closed cases archived: all permissions false, no grants on any closed case; $ delimiter bug) and applied ONLY to `healtharabia_recruitment_v2_integration` (restored from `D:/eslam/backups/healtharabia-before-recruitment-v2-2026-11-27.dump`, counts verified). Isolated API :4100 runs from the scratch copy with its own client. Hospitals get profile CV + CERTIFICATE/DATAFLOW docs while doctor identity is visible on an open case; anonymous title is structured; offer notes reject contacts. Manual walkthrough 68/69 (+1 expected 404). :4000 still 500 on public jobs until the real migration is approved.

- 2026-11-27 Phase 04: migration `20261127100000_recruitment_v2_privacy` APPLIED to the main DB (backup `D:/eslam/backups/healtharabia-pre-v2-final-2026-11-27.dump`, restore verified in `healtharabia_restore_verify_20261127`); client generated; :4000 restarted from this session (`npm run dev`, log `apps/api/api-dev.log`); read-only smoke all 200. Admin workspace `/recruitment` (RecruitmentPage, RecruitmentTable, RecruitmentPanel, lib/recruitment.ts) + job Candidates tab reuses it; sidebar shows Recruitment, hides Hiring desk / Hire requests (routes kept). API: `GET /admin/recruitment/filters`, `source` filter, badge `recruitmentNeedsAction`. Isolated UI walkthrough 39/41 (2 = test selector). New e2e `scripts/e2e/recruitment-workspace.cjs` (not run). Next: hospital + doctor website dashboards on the V2 API.

- 2026-11-26 Phase 04 extension: `/recruitment` has two views, "Jobs & Matching" (default) and "Recruitment Tracking" (`?view=`). API: `GET /admin/recruitment/jobs` (per-job counts, filters, overview, hospital requests), `/jobs/filters`, `/jobs/:id`, `forwarded=1` on `/admin/recruitment`, suggestions add `total` + profile facts. New `RecruitmentJobsView.tsx` and job workspace `/recruitment/jobs/:id` (`RecruitmentJobPage.tsx`: Applicants / Recommendations / Database search / Forwarded). No schema change. Isolated walkthrough `scratchpad/jobs-walk.cjs` 58/58. Limits: hospital request stores only a date (no quantity/note); "answered" = a candidate forwarded after it.
- 2026-11-28 Saved lists in the job workspace: 5th tab "Saved lists" (`components/JobSavedLists.tsx`, shared helpers `components/jobMatching.tsx`). API: `GET /admin/jobs/:jobId/candidates/lists` (lists ranked for the job), `list-preview` gains matching/facts/filters/paging (old callers unchanged), `matchAgainstJob()` in `lib/candidate-suggestions.ts` shared with suggestions; recommend-list audit metadata records `listId` (admin only). Talent-pool tab can run a saved search. No schema change. `scratchpad/lists-walk.cjs` 40/40, `jobs-walk.cjs` 58/58.
- 2026-11-28 Website performance pass (report `docs/performance-audit-2026-11-28.md`): preloader now once per session (gate bug), nav veil has no minimum and appears only when slow, public images through `OptimizedImg` (getImageProps, WebP, `localPatterns` allow-list), shared `/auth/me` (`lib/session-client.ts`) and countries requests, parallel dashboard loads, CLS fix, lazy chat modal. Production comparison copy at `D:\eslam\ha-perf` (outside repo, port 3100). Hospital Dashboard phase paused until the report is reviewed.
- 2026-11-28 Performance phase 2 (report `docs/performance-phase2-2026-11-28.md`): public pages moved into route groups `app/(public)` (shared header) and `app/(public)/(site)` (shared footer), URLs unchanged; above-the-fold entrances transform-only (no opacity 0), on-screen reveals/headlines shown at once; preloader has no minimum (preview `?preloader=1` keeps 700 ms); veil is a thin bar only; session cache ok-only + cleared on focus/login/logout. Next.js 16.4.3: GHSA-7qx7 (image optimizer SVG bypass) applies, upgrade to 16.4.5+ before production (not done, needs approval).
- 2026-11-28 Security remediation done (`docs/security-remediation-2026-11-28.md`): next pinned 16.4.5 (0 advisories; restart :3000 dev server to load it; rollback copies in `D:\eslam\backups\next-upgrade-2026-11-28`), API image uploads validated from bytes (`validateRasterImage` in `lib/public-images.ts`: format, structure, max 10000 px/side, 50 MP) on upload-private + all admin CMS image uploads; existing files scanned read-only: none unsafe.
