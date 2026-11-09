# Admin dashboard redesign, Phase 2: Jobs + recommending

Date: 2026-11-08. Builds on Phase 1 (`2026-11-08-dashboard-redesign-phase1.md`): Inter, tokens, `src/status.ts`, ui components (PageHeader, Card, StatusPill, Tabs, DataTable, DetailLayout, Timeline, Stepper, ActionBar).

## Goal
The Admin manages a job and its candidates from one clear page: approve the job, see who applied, forward/reject, recommend people from suggestions or from a saved Healthcare list, see where each candidate is with the hospital.

## 1. Jobs list (`/jobs`)
Tabs with counts: To approve (PENDING_REVIEW) · Live (PUBLISHED) · Changes requested · Rejected · Closed · Drafts · All. Table: Job (title + ref), Hospital, Specialty · location, Candidates (count waiting for review / with hospital), Status pill, Submitted/published date, chevron. Row click → `/jobs/:id`. A small "Hospital asked for more" marker on rows whose `moreCandidatesRequestedAt` is within 7 days (if the list API lacks it, add it additively). Search and tab live in the URL. No per-row buttons.

## 2. Job page (`/jobs/:id`)
- PageHeader: back to list, job title, ref, StatusPill, hospital (link to the hospital account page if one exists), primary actions by status in the header/side: To approve → Approve, Request changes (note), Reject (note); Live → Close job (confirm); others → explanation. "View on website" for live jobs.
- Banner when the hospital asked for more candidates (date).
- Tabs: **Candidates** (default when live) · **Job details** (default when to approve) · **History**.
- **Candidates tab**:
  - Pipeline summary chips: To review n · With hospital n · Selected n · Hired n · Not selected n.
  - "To review" table (selectable; ActionBar: Forward selected, Reject selected with note) — row click opens `/applications/:applicationId` when the candidate has an application, otherwise a side detail of the recommended professional.
  - "With the hospital" table: candidate, how they came (Applied / Recommended), status pill, date.
  - **Recommend** card with three ways, all ending in the same confirm step ("Send n professionals to <hospital>? They appear anonymously."):
    1. **Suggestions** — ranked matches (existing endpoint) with match chips, select → recommend.
    2. **From a list** — pick a Healthcare list; shows its members with eligibility (Eligible / Already a candidate / Not approved / Not available / No experience recorded); recommend all eligible or selected.
    3. **Search** — search approved professionals by name/specialty (reuse the Healthcare database search API) and recommend.
  - Results message: "5 sent, 2 skipped (1 already a candidate, 1 not available)".
- **Job details tab**: the job's fields in readable sections (role, location, contract & salary, requirements, description) — no raw enums.
- **History tab**: Timeline of job events (submitted, approved, changes requested, closed, candidates forwarded/recommended) from the audit log the job detail API already returns or can return additively.

## 3. API (additive only)
- `POST /admin/jobs/:jobId/candidates/recommend-list { listId, doctorIds? }` → `{ created, skipped: [{ doctorId, name, reason }] }`: recommends every eligible member (or the given subset), skips ineligible ones instead of failing the whole batch; same rules, notification, audit and transaction as the existing recommend endpoint (reuse its code).
- `GET /admin/jobs/:jobId/candidates/list-preview?listId=` → members with eligibility reason.
- Any missing list/detail fields the pages need (candidate counts per job, moreCandidatesRequestedAt, job audit timeline).
- Existing endpoints and their behaviour unchanged; `test-candidate-pipeline.ts` must still pass; add API tests for the two new endpoints in `apps/api/test-recommend-list.ts`.

## Tests
Dashboard `tsc --noEmit` + `vite build`; API typecheck + tests above; Playwright `scripts/e2e/dashboard-p2.cjs` (admin cookie via `scripts/e2e/admin-token.ts`): jobs tabs + row click, approve a pending fixture job, candidates tab sections, recommend from suggestions, recommend from a list with one ineligible member (skipped message), forward one applicant, close job; no raw enum text; no horizontal overflow at 1440/1024/768. Fixtures "ZZ DP2 …", cleaned up (close jobs, deactivate accounts, delete the test list; never delete audit rows).
