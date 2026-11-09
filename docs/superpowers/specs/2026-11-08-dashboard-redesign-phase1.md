# Admin dashboard redesign, Phase 1: foundation + applications

Date: 2026-11-08. Status: approved in chat.

## Problems (client)
Everything is crowded and tiring to read; much is unclear; the Doctor applications list puts a column of action buttons beside every row; fonts and spacing are inconsistent. Later phases: Jobs + recommending (2), one "Talent pool" page merging the Healthcare database and lists (3), all remaining pages on the new design (4).

## Decisions
- Font: **Inter**, self-hosted (npm `@fontsource-variable/inter`, imported once in the dashboard entry). Weights 400/500/600 only (no 700-900 in new or restyled UI).
- Keep every existing route URL; no backend behaviour change unless an endpoint is missing a field the new pages need (additive only).

## 1. Foundation
- Tokens in `dashboard.css` `:root`: type scale (page title 24/32 600, section 16/24 600, body 14/20 400, small 13/18, micro 12), spacing 4/8/12/16/24/32, radius 8/12, one card shadow, neutrals (gray-50..900), brand navy `#0a2647`, teal `#1b8a8a`, status colours (info, success, warning, danger, neutral) each with a soft background.
- Global: body font Inter 14px, headings 600, tabular numbers in tables.
- `src/status.ts`: one map from every status/enum value shown in the dashboard (account, job, application/candidate, hire request/item, identity release, consent, audit action codes as a fallback humanizer) to `{ label, tone }`. Components never render raw enum strings.
- `src/components/ui.tsx` (extend, keep existing exports working): `PageHeader` (title, subtitle, actions, optional back link), `Card` (title, actions, children), `StatusPill` (value → label/tone via status.ts), `Tabs` (items with counts, active, onChange), `DataTable` pattern (header, comfortable 56px rows, hover, whole-row click via `onRowClick`, row chevron, keyboard Enter), `DetailLayout` (main + 320px side column, stacks under 1024px), `Timeline`, `Stepper`, `ActionBar` (sticky bottom bar for bulk actions).
- Sidebar (`AdminShell.tsx`) regrouped: Overview · Hiring (Jobs, Applications, Hire requests) · Professionals (New registrations, Healthcare database, Healthcare lists, Profile edits) · Hospitals (New registrations, Profile changes, Plans, Plan requests) · Website (Home banners, Countries, Hospitals directory, Site content & lists, Site settings & SEO) · System (Contact messages, Deletion requests, Specialties, Activity history). Badges kept. Groups collapsible (remember state in localStorage, try/catch). Calm visual: 14px labels, 500 weight, subtle active state.

## 2. Applications list (`/applications`)
Tabs: To review · With hospital · Selected · Hired · Not selected · Withdrawn · All (counts from the existing API). Table columns: Doctor (name + candidate code), Job (title + ref), Hospital, Status pill, Submitted date, chevron. Row click → `/applications/:id`. Checkbox column only on "To review"; selecting shows the ActionBar "Forward selected (n)" using the existing forward endpoint. Search kept. No per-row action buttons.

## 3. Application page (`/applications/:id`)
- PageHeader: back to list, doctor name, candidate code, StatusPill, job link.
- Stepper: Applied → Platform review → With hospital → Selected → Doctor consent → Hired (Not selected / Withdrawn shown as an end state).
- Side column "Actions" by state: PLATFORM_REVIEW → Forward to hospital (primary), Reject (danger, optional internal note, confirm); later states → explanation of who acts next; "Complete placement" when `canCompletePlacement`. Errors shown inline.
- Main: Doctor (summary + link to full profile `/healthcare-database/:id`), Application answers + CV, Job & hospital, Hire request & identity release, History timeline (human labels).
- "Next application" (and "Previous"): next item in the To-review queue after an action or on demand; after Forward/Reject, offer "Open next application".

## Tests
`cd apps/dashboard && npx tsc --noEmit` clean. Playwright `scripts/e2e/dashboard-p1.cjs` (channel chrome, admin cookie `ha_admin_session` from `scripts/e2e/admin-token.ts`): sidebar groups + badges, applications tabs, row click opens page, forward and reject from the page on dedicated test fixtures created and cleaned up by the script, next-application navigation, no raw enum text (regex for `[A-Z]+_[A-Z_]+` in visible text) on the two pages, no horizontal overflow at 1440/1024/768.
