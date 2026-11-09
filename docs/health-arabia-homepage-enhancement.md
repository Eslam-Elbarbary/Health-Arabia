# Health Arabia — Homepage & Platform Enhancement Brief

## Goal

Improve the public homepage and make healthcare recruitment and facility plans easier to understand and manage. Keep the current Health Arabia visual identity (navy, teal, white), existing authentication/privacy rules, and current user flows unless this brief explicitly changes them. Use real backend data; do not invent public facts or show private hospital/candidate identities.

## Work in small phases

Complete one phase at a time, update the checklist, and report changed files plus focused verification. Do not scan the whole repository or repeat unrelated audits. Inspect only the relevant components, styles, API contracts, Prisma models and existing project instructions. Preserve all unrelated working-tree changes and never reset, delete, or overwrite user data.

### Phase 1 — Homepage experience

- [x] Redesign the home hero using the supplied desktop and mobile photos. Keep text and controls as real HTML, never baked into the images.
- [x] Keep the current message and make the primary action clear: **Apply For Free**. Preserve the existing signed-out/signed-in routes and role-specific behavior.
- [x] Make the hero job search compact, readable and responsive. Preserve its current backend search behavior and filters.
- [x] Improve the home job-opportunities section with clean, scannable cards using published backend jobs only. Keep facility identity hidden on public job cards and links.
- [x] Improve the destination ticker using the current public country API. Avoid duplicated-looking rows, support keyboard users, pause on hover/focus, and respect `prefers-reduced-motion`.
- [x] Refine the logo preloader and page transitions. Use the existing brand logo; keep content usable if JavaScript fails. Do not deliberately block navigation for a fixed 3 seconds: use a brief minimum display only to prevent flashing and a hard maximum of about 3 seconds. Respect reduced motion.
- [x] Check desktop, tablet and mobile layouts; no horizontal overflow, broken images or new console errors.

Phase 1 verified 2026-11-05 at 1440/1024/768/430/375 (Playwright, Chrome): correct photo per width, no horizontal overflow, no broken images, Apply For Free -> /join, search submits GET /jobs with the same specialty/country/type filters, 9 published job cards with facility hidden, one ticker row with pause button (pauses on hover/keyboard focus/button; static for reduced motion), preloader lifts on page ready (min 0.7 s, hard cap 3 s; gone by 3 s without JavaScript). Only console messages: the existing signed-out `/api/auth/me` 401 from the header session check (not new). Web typecheck clean; production build not re-run in this phase.

### Phase 2 — Facility plans

- [ ] Confirm how the existing facility registration and job-posting rules work before changing them. Healthcare-professional registration remains free.
- [ ] Add Admin-managed facility plans with ordinary fields: plan name, short description, price, currency, billing interval, active-job limit, included features, display order and active/draft state. Provide human-friendly forms; no raw JSON editor.
- [ ] Build a public plans view from backend data and show the relevant plan choice in the facility registration/onboarding flow.
- [ ] Keep billing integration out of scope unless a payment provider and credentials are already configured. Never collect or store card data directly.
- [ ] Business-rule conflict to preserve as an explicit decision: the request says facilities must subscribe to work, but also asks for three plans including one Free plan. Build plan management without enforcing access or activating checkout until this is resolved. Do not invent prices. Seed no production plans. If local draft examples are useful, label them clearly as drafts and make them editable.
- [ ] A plan change, expiry, job limit and downgrade must not silently delete or unpublish existing jobs; define and test safe behavior before enforcement.

### Phase 3 — Country content is backend-managed

- [ ] Trace the existing country API, Prisma model, public country pages and Admin country editor. Reuse existing fields and avoid duplicate sources of truth.
- [ ] Ensure every country detail field shown publicly (summary, population/currency where available, guide sections, cities and image) comes from persisted backend data and is editable in the Admin.
- [ ] For Egypt and any other country with missing details, do not fabricate population, currency wording, guide content or city facts. Leave missing values empty and identify exactly what approved content is needed.
- [ ] Verify an Admin edit appears on the public page and that hidden countries/sections remain hidden. Use only local test data and restore any test edits.

## Plans UX direction (editable examples, not approved prices)

Use three clear tiers as editable draft examples: **Starter**, **Growth**, and **Enterprise**. Make the price, billing period, job limit and features data-driven. One tier may be marked Free only after the business-rule conflict above is resolved; do not imply a free facility account can publish jobs before then. Avoid hard-coded feature claims on the public site.

## Image assets

Copy the supplied files into the web app at:

- `apps/web/public/images/home/healthcare-team-desktop.png`
- `apps/web/public/images/home/healthcare-team-mobile.png`

Use a responsive `<picture>`/equivalent so mobile can use its portrait crop. Apply the navy/teal overlay in CSS, not in the source image. Add descriptive alt text if the image is content; use empty alt text if it is purely decorative. Optimize to WebP/AVIF only if the existing project pipeline supports it and preserve the PNG originals.

## Engineering constraints

- Preserve existing role authorization, candidate privacy, admin approval gates, and the rule that public jobs do not reveal facility identity.
- Use existing design tokens, components, routes and API patterns where possible. Avoid adding dependencies unless clearly necessary.
- Use additive Prisma migrations only when required. Never run database reset commands or destructive seed scripts. Do not modify old migrations.
- Keep errors, loading, empty and unsaved states understandable to a non-technical Admin.
- Test only the changed flows, then run the relevant typecheck/build. Do not claim a test passed unless it actually ran.
- Update the project's existing progress checklist only for verified completed items.

## Acceptance checklist

- [x] Hero, CTA, search, job section, ticker and preloader work at desktop/tablet/mobile.
- [ ] Public jobs and country pages use backend data and keep privacy rules.
- [ ] Admin can manage facility plans with plain-language controls and no JSON.
- [ ] Facility pricing/free-tier ambiguity is documented and no unapproved billing rule is enforced.
- [ ] Missing country information is surfaced as missing, never invented.
- [ ] Focused tests, typecheck/build results and any remaining decisions are reported concisely.

## Claude Code prompt

Read `docs/health-arabia-homepage-enhancement.md` and follow it. Start with Phase 1 only. Inspect the smallest relevant set of files, implement the homepage changes using the supplied image assets, and verify the changed pages at desktop/tablet/mobile. Do not start plan billing or database changes in this phase. Preserve unrelated work and data; do not reset, delete, seed, commit, push, or merge. Update the checklist only for verified work, then report what changed, checks run, and the next phase's unresolved decisions in a short summary.
