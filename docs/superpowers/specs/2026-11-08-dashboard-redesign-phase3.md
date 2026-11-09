# Admin dashboard redesign, Phase 3: Talent pool

Date: 2026-11-08. Builds on Phases 1-2 (Inter, tokens, `src/status.ts`, ui components; Applications and Jobs pages are the reference look).

## Goal
One page to find professionals, organise them in lists, and send them to jobs: merge "Healthcare database" and "Healthcare lists".

## Navigation and routes
- Sidebar "Professionals": New registrations · **Talent pool** · Profile edits (the separate "Healthcare lists" item goes away).
- `/healthcare-database` = Talent pool. `?list=<id>` filters to a list. `/healthcare-lists` and `/healthcare-lists/:id` keep working by redirecting to `/healthcare-database` and `/healthcare-database?list=<id>`.
- `/healthcare-database/:id` = professional profile (restyled).

## Talent pool page
- **Left panel "Lists"**: "All professionals" (count) and every list (name + member count), active one highlighted; "New list"; per list: rename, delete (confirm: "Professionals are not deleted"). Under 1024px the panel becomes a list picker above the results.
- **Top bar**: search (name, job title, email, phone), quick filters as dropdown chips (Healthcare type, Specialty, Destination, Availability, Registration status) and "More filters" drawer for the rest (country of residence, nationality, experience range, qualification, certification, certificates, DataFlow). Active filters shown as removable chips; "Clear all".
- **Saved searches**: a "Saved searches" dropdown (run, rename, delete) and "Save this search" — same backend as today.
- **Results** (DataTable): Professional (name + job title), Type · specialty, Experience, Residence, Availability pill, Registration pill, Lists (small tags), chevron. Sort control (existing sorts). Pagination. Row click → profile.
- **Selection ActionBar** (approved professionals selectable): "Add to list" (pick existing or create new inline), "Remove from list" (only when a list is open), "Recommend to a job" (pick a Live job, then confirm; shows "n sent, m skipped (reasons)").

## Profile page (`/healthcare-database/:id`)
Restyle on the new components: header (name, job title, status pills, availability), side Actions: Add to list, Recommend to a job, open registration review if pending; main cards: Professional details, Experience & education, Licences & languages, Documents, Lists, Applications & candidacies (job, status pill, link to the application/job), Activity timeline. Keep every existing data point; human labels only.

## API (additive only)
- `POST /admin/candidates/recommend-to-job { jobId, doctorIds }` → `{ created, skipped: [{doctorId, name, reason}] }` using the shared `recommendProfessionals()` in skip mode (same rules, notifications, audit as `recommend-list`).
- Any missing fields (e.g. list names per result row, a profile's candidacies) added to existing responses.
- `apps/api/test-recommend-list.ts` extended (or a new `test-talent-pool.ts`) for the new endpoint; `test-candidate-pipeline.ts` still passes.

## Tests
Dashboard `tsc --noEmit` + `vite build`; API typecheck + tests; Playwright `scripts/e2e/dashboard-p3.cjs`: nav item, redirects from old list URLs, list panel (create, rename, delete), filter + chip removal, save/run a search, add to list from selection, remove from list, recommend to a job with a skipped member, profile page actions; no raw enum text; no horizontal overflow at 1440/1024/768. Fixtures "ZZ DP3 …" cleaned up (lists deleted, jobs closed, accounts deactivated with `deactivatedAt`; never delete audit rows). Phase 1 and 2 e2e scripts still pass.
