# Candidate Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hospitals see only candidates the platform sends them (screened applicants or platform recommendations), pick some, and send a hire request.

**Architecture:** New `JobCandidate` table is the only thing hospitals read. `Application` stays the professional's submission. `HireRequestItem` points at `JobCandidate`. All status rules live in one service file (`apps/api/src/lib/candidates.ts`); routes call it.

**Tech Stack:** Express 5 + Prisma 7 (Postgres) in `apps/api`, React dashboard in `apps/dashboard`, Next.js in `apps/web`. API tests: tsx scripts hitting `http://localhost:4000/api` (pattern of `apps/api/test-e2e-workflow.ts`). Browser checks: Playwright from root `node_modules`.

**Spec:** `docs/superpowers/specs/2026-11-04-candidate-pipeline-design.md`

## Global Constraints

- Hospital endpoints: only candidates with `status IN (FORWARDED, SELECTED, HIRED)` and `facilityId` = session facility; anything else `404`.
- No hospital response contains `source`, `applicationId`, `doctorId`, names, contact data or files before an APPROVED identity release with GRANTED consent.
- Error codes: `409 ALREADY_CANDIDATE`, `409 INVALID_TRANSITION`, `409 NOT_ELIGIBLE` (unapproved/unavailable professional or non-PUBLISHED job), `429 MORE_CANDIDATES_COOLDOWN` (24 h per job).
- `decisionNote` is admin-only.
- Every admin action writes an `AuditLog` row.
- Admin "more candidates" banner shows for 7 days after `moreCandidatesRequestedAt`.
- Suggestions: 20 per page; exclude professionals with no specialty match.
- Do not run production builds while dev servers run. Typecheck output: failures only.

## Review Focus

1. **Recommended professional applies later to the same job** → unique `(jobId, doctorId)` hit. Expected: apply returns `409 ALREADY_CANDIDATE` with a friendly message, not 500. Test in Task 4.
2. **Two admins forward/reject the same candidate at once** → second gets `409 INVALID_TRANSITION`, not a double notification. Use conditional `updateMany` on current status. Test in Task 5.
3. **Hospital sends candidateIds mixing its own FORWARDED ones with another job's or a PLATFORM_REVIEW one** → whole request `404`, nothing created. Test in Task 6.
4. **Old hire requests after migration** still open, readable by hospital, consent still works. Test in Task 2 (counts) and Task 6 (revealed profile by candidate id on a migrated row).
5. **Job closed while a candidate is SELECTED** → SELECTED stays (hire in progress); only PLATFORM_REVIEW/FORWARDED swept. Test in Task 7.

---

### Task 1: Schema

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (enums near line 93; `Application` ~728; `HireRequestItem` ~835; `Job` ~657; `NotificationType` ~188; relations on `DoctorProfile`, `Facility`, `User`, `Specialty`)

**Interfaces:**
- Produces: enums `CandidateSource { APPLIED RECOMMENDED }`, `CandidateStatus { PLATFORM_REVIEW FORWARDED SELECTED HIRED NOT_SELECTED WITHDRAWN }`; `NotificationType` + `CANDIDATES_FORWARDED`, `MORE_CANDIDATES_REQUESTED`; model `JobCandidate` with exactly the fields in the spec table; `HireRequestItem.jobCandidateId` (replaces `applicationId`), relation `jobCandidate`; `Job.moreCandidatesRequestedAt DateTime?`.

- [ ] **Step 1:** Add the enums and `JobCandidate` model per spec ("New model JobCandidate"), with `@@unique([jobId, doctorId])`, `@@unique([id, jobId])`, `@@index([jobId, status])`, `@@index([facilityId, status])`, `@@index([doctorId])`; FK `(jobId, facilityId)` → `Job(id, facilityId)`; `applicationId String? @unique`.
- [ ] **Step 2:** In `HireRequestItem` replace `applicationId` + `application` relation with `jobCandidateId` + `jobCandidate JobCandidate @relation(fields: [jobCandidateId, jobId], references: [id, jobId], onDelete: Restrict)`; `@@unique([hireRequestId, jobCandidateId])`, `@@index([jobCandidateId])`. Remove `hireRequestItems` from `Application`.
- [ ] **Step 3:** Run `cd apps/api && npx prisma validate`. Expected: "The schema ... is valid".
- [ ] No commit yet (Task 2 ships schema + migration together).

### Task 2: Migration with backfill

**Files:**
- Create: `apps/api/prisma/migrations/20261109100000_job_candidates/migration.sql`

**Interfaces:**
- Consumes: Task 1 schema.
- Produces: migrated DB; every `Application` has one `JobCandidate` with the same `candidateCode`.

- [ ] **Step 1:** Generate the DDL: `cd apps/api && npx prisma migrate dev --create-only --name job_candidates`, rename folder to `20261109100000_job_candidates`.
- [ ] **Step 2:** Edit the SQL so the order is: create enums/table/column → `INSERT INTO "JobCandidate" ... SELECT` from `"Application"` joined to `"Job"` (for `facilityId`) with `source='APPLIED'`, same `candidateCode`, anonymous fields copied, `forwardedAt = "submittedAt"`, status map `SUBMITTED|UNDER_REVIEW→FORWARDED, HIRE_REQUESTED→SELECTED, HIRED→HIRED, NOT_SELECTED→NOT_SELECTED, WITHDRAWN→WITHDRAWN`, `closedAt` for terminal ones → add nullable `"jobCandidateId"` to `"HireRequestItem"`, `UPDATE` it from `"JobCandidate"."applicationId"` → `SET NOT NULL` → drop old FK/partial unique index on `applicationId`, create the same partial unique index on `"jobCandidateId" WHERE "closedAt" IS NULL` → drop `"applicationId"`. End with a `DO $$ ... RAISE EXCEPTION` block if `count(JobCandidate) <> count(Application)` or any item has null `jobCandidateId`.
- [ ] **Step 3:** Back up first: `pg_dump` of the dev DB to the session scratchpad. Then `npx prisma migrate dev`. Expected: applied, no drift.
- [ ] **Step 4:** Verify: `npx prisma migrate status` → "Database schema is up to date"; a tsx one-liner prints equal counts of `application` and `jobCandidate`, and `hireRequestItem.count({ where: { jobCandidateId: undefined } })`-style check shows every item resolves its candidate.
- [ ] **Step 5:** `npx prisma generate`. Typecheck will now fail in routes; that is expected and fixed in Tasks 4-7.
- [ ] **Step 6: Commit** `git add apps/api/prisma/schema.prisma apps/api/prisma/migrations/20261109100000_job_candidates && git commit -m "feat(api): JobCandidate table and migration"`

### Task 3: Candidate service

**Files:**
- Create: `apps/api/src/lib/candidates.ts`
- Create: `apps/api/src/lib/candidates.test.ts` (run with `npx tsx --test`)

**Interfaces:**
- Produces:
  - `CANDIDATE_TRANSITIONS: Record<CandidateStatus, CandidateStatus[]>` (spec "Status transitions").
  - `canTransition(from: CandidateStatus, to: CandidateStatus): boolean`
  - `transitionCandidates(tx, ids: string[], from: CandidateStatus[], to: CandidateStatus, data?: Prisma.JobCandidateUpdateManyMutationInput): Promise<number>` — conditional `updateMany` where `status in from`; throws `HttpError(409, "INVALID_TRANSITION")` if count ≠ ids.length (use the project's existing error helper; grep `errorHandler`).
  - `syncCandidateFromItem(tx, itemId: string): Promise<void>` — item HIRED→HIRED; REJECTED→NOT_SELECTED; WITHDRAWN→WITHDRAWN; CANCELLED→FORWARDED if job PUBLISHED else NOT_SELECTED; sets `closedAt` on terminal.
  - `sweepClosedJob(tx, jobId: string): Promise<string[]>` — PLATFORM_REVIEW/FORWARDED → NOT_SELECTED; returns affected doctorIds.
  - `doctorFacingStatus(c: { status; source }, consentPending: boolean): "UNDER_REVIEW" | "CONSENT_NEEDED" | "HIRED" | "NOT_SELECTED" | "WITHDRAWN" | null` — `null` means hide (RECOMMENDED before SELECTED).
  - `FACILITY_VISIBLE: CandidateStatus[] = ["FORWARDED","SELECTED","HIRED"]`
  - `facilityCandidateView(c): { candidateId, candidateCode, title, specialty, yearsOfExperience, status }` — the only shape hospital routes may return.

- [ ] **Step 1: Failing tests** for the pure functions:
  - `canTransition("PLATFORM_REVIEW","FORWARDED") === true`; `canTransition("HIRED","FORWARDED") === false`; `canTransition("SELECTED","FORWARDED") === true`.
  - `doctorFacingStatus({status:"FORWARDED",source:"RECOMMENDED"}, false) === null`; `({status:"FORWARDED",source:"APPLIED"}, false) === "UNDER_REVIEW"`; `({status:"SELECTED",source:"RECOMMENDED"}, true) === "CONSENT_NEEDED"`; `({status:"SELECTED",source:"APPLIED"}, false) === "UNDER_REVIEW"`.
  - `Object.keys(facilityCandidateView(row))` deep-equals `["candidateId","candidateCode","title","specialty","yearsOfExperience","status"]` for a row that has `source`, `doctorId`, `applicationId`, `decisionNote` set.
- [ ] **Step 2:** `npx tsx --test src/lib/candidates.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement the file.
- [ ] **Step 4:** Re-run → PASS.
- [ ] **Step 5: Commit** `feat(api): candidate status service`

### Task 4: Professional side (apply, consent, dashboard)

**Files:**
- Modify: `apps/api/src/routes/doctor.ts` (apply ~382; consent grant ~634, decline ~731, revoke ~816; dashboard ~34)
- Create: `apps/api/test-candidate-pipeline.ts` (grows in Tasks 4-8; same helpers as `test-e2e-workflow.ts`: `createTestSession`, `assert`, fixtures named `ZZ P9 ...`)

**Interfaces:**
- Consumes: Task 3 `transitionCandidates`, `syncCandidateFromItem`, `doctorFacingStatus`.
- Produces: apply creates `JobCandidate(APPLIED, PLATFORM_REVIEW)` in the same transaction; dashboard items carry `displayStatus` (the `doctorFacingStatus` value) instead of raw status; consent requests include `job { title, facilityName, country, city }`.

- [ ] **Step 1: Failing tests** in the script: apply → candidate row exists with `PLATFORM_REVIEW`; doctor dashboard shows it as `UNDER_REVIEW`; applying again to a job where the admin already recommended them → `409 ALREADY_CANDIDATE` (seed the recommended row directly with prisma).
- [ ] **Step 2:** Run `npx tsx test-candidate-pipeline.ts` with the API dev server up → FAIL.
- [ ] **Step 3:** Apply route: create candidate in the transaction; check existing candidate first → `409 ALREADY_CANDIDATE`; notify admins (`APPLICATION_UPDATE`). Consent decline/revoke: replace the `application.update` calls with `syncCandidateFromItem` (item now has `jobCandidateId`). Dashboard: list from `jobCandidate` where `doctorId`, map with `doctorFacingStatus`, drop `null`.
- [ ] **Step 4:** Re-run → PASS.
- [ ] **Step 5: Commit** `feat(api): applications enter platform review`

### Task 5: Admin screening, recommending, suggestions

**Files:**
- Create: `apps/api/src/routes/admin-candidates.ts` exporting `adminJobCandidatesRouter` (`Router({ mergeParams: true })`, mounted at `/admin/jobs/:jobId`) and `adminCandidatesRouter` (mounted at `/admin/candidates`); both `use(requirePlatformAdmin)`.
- Create: `apps/api/src/lib/candidate-suggestions.ts`
- Modify: `apps/api/src/app.ts` (mount both before `/admin/jobs`)
- Modify: `apps/api/src/routes/admin-applications.ts` (list = candidates in PLATFORM_REVIEW across jobs; `complete-placement` ~366 calls `syncCandidateFromItem` instead of `application.update`)
- Modify: `apps/api/src/routes/admin-hire-requests.ts` (release reject ~613, revoke ~681: call `syncCandidateFromItem` after the item update; replace `applicationId` reads with `jobCandidate`)

**Interfaces:**
- Consumes: Task 3.
- Produces endpoints (bodies/returns JSON `{ status: "success", ... }` like existing routes):
  - `GET /admin/jobs/:jobId/candidates?status=` → `{ items: AdminCandidate[] }` where `AdminCandidate = { id, candidateCode, source, status, doctor: { id, fullName, specialty, yearsOfExperience }, forwardedAt, decisionNote, createdAt }`; plus `moreCandidatesRequestedAt`.
  - `GET /admin/jobs/:jobId/candidate-suggestions?page=` → `{ items: { doctorId, fullName, specialty, yearsOfExperience, matchedOn: ("primary"|"additional"|"experience"|"country")[] }[], page, hasMore }`
  - `POST /admin/jobs/:jobId/candidates/recommend` `{ doctorIds: string[] }` → `{ created: number }`
  - `POST /admin/candidates/forward` `{ candidateIds: string[] }` → `{ forwarded: number }`
  - `POST /admin/candidates/:id/reject` `{ note?: string }`
  - `getCandidateSuggestions(jobId: string, page: number): Promise<SuggestionPage>` in `candidate-suggestions.ts` (ranking in spec "Suggestions ranking"; fetch eligible with Prisma, sort in memory, slice 20).

- [ ] **Step 1: Failing tests** (script): forward → hospital dashboard now shows the candidate; reject → hidden from hospital and doctor sees `NOT_SELECTED`; forwarding the same id twice in parallel (`Promise.all`) → one `success`, one `409 INVALID_TRANSITION`, exactly one `CANDIDATES_FORWARDED` notification; recommend → candidate `FORWARDED` + `RECOMMENDED`, doctor dashboard does not list it; recommend an unapproved professional → `409 NOT_ELIGIBLE`; recommend to a DRAFT job → `409 NOT_ELIGIBLE`; recommend someone already on the job → `409 ALREADY_CANDIDATE`; suggestions: a seeded professional with the job's primary specialty ranks above one matching only an additional specialty, and one with no specialty match is absent; each admin action created an `AuditLog` row.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement routes + suggestions; one `CANDIDATES_FORWARDED` notification to the facility's users per request (forward and recommend).
- [ ] **Step 4:** Re-run → PASS.
- [ ] **Step 5: Commit** `feat(api): admin candidate screening and recommendations`

### Task 6: Hospital side

**Files:**
- Modify: `apps/api/src/routes/facility.ts` (dashboard ~35-140; hire-requests ~486; revealed-profile ~660; jobs list ~1145 `_count`)

**Interfaces:**
- Consumes: Task 3 `FACILITY_VISIBLE`, `facilityCandidateView`, `transitionCandidates`.
- Produces:
  - Dashboard/job candidates use `facilityCandidateView` only.
  - `POST /facility/hire-requests` body `{ jobId, candidateIds: string[], note? }`; all ids must be `FORWARDED` on that job of this facility, else `404 CANDIDATE_NOT_FOUND` and nothing written; moves them to `SELECTED`; notifies admins.
  - `GET /facility/candidates/:candidateId/revealed-profile` (replaces `:applicationId`).
  - `POST /facility/jobs/:id/request-more-candidates` → sets `moreCandidatesRequestedAt`, notifies admins `MORE_CANDIDATES_REQUESTED`; within 24 h → `429 MORE_CANDIDATES_COOLDOWN` with `retryAt`.
  - Job list count: `_count.candidates` filtered to `FACILITY_VISIBLE`.

- [ ] **Step 1: Failing tests:** PLATFORM_REVIEW candidate absent from hospital dashboard; recursive key scan of every hospital response finds none of `source`, `applicationId`, `doctorId`, `email`, `fullName` (before release); hire request with one own FORWARDED + one PLATFORM_REVIEW id → `404`, no HireRequest created; with another facility's candidate → `404`; valid → candidates `SELECTED`; request-more twice → `success` then `429`; revealed-profile on a migrated candidate with an APPROVED+GRANTED release returns the name.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run → PASS; `cd apps/api && npm run typecheck 2>&1 | grep error` → no output.
- [ ] **Step 5: Commit** `feat(api): hospitals see forwarded candidates only`

### Task 7: Closing a job

No code path sets `Job.status = CLOSED` today, so the sweep needs a close action.

**Files:**
- Modify: `apps/api/src/routes/facility.ts` (add `POST /facility/jobs/:id/close`)
- Modify: `apps/api/src/routes/admin-jobs.ts` (add `POST /:id/close`)

**Interfaces:**
- Consumes: Task 3 `sweepClosedJob`.
- Produces: both set `status CLOSED`, `closedAt`, run `sweepClosedJob` in the same transaction, notify swept professionals (`APPLICATION_UPDATE`), write `AuditLog`. Only from `PUBLISHED` → else `409 INVALID_TRANSITION`.

- [ ] **Step 1: Failing tests:** close a job with one PLATFORM_REVIEW, one FORWARDED, one SELECTED candidate → first two `NOT_SELECTED`, SELECTED unchanged; closing again → `409`; cancelled hire item on a closed job → candidate `NOT_SELECTED` (via `syncCandidateFromItem`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(api): close job and sweep candidates`

### Task 8: Dashboard screens

**Files:**
- Modify: `apps/dashboard/src/api.ts`, `apps/dashboard/src/types.ts` (types `AdminCandidate`, `CandidateSuggestion`; functions `getJobCandidates`, `getCandidateSuggestions`, `recommendCandidates`, `forwardCandidates`, `rejectCandidate`, `closeJob`)
- Create: `apps/dashboard/src/components/JobCandidatesTab.tsx` (sections Applicants / Suggestions / With hospital, bulk checkboxes, more-candidates banner)
- Modify: the job detail page rendered for `/jobs/:id` (grep `"/jobs/:id"` in `App.tsx`) to add the tab and a Close job button
- Modify: `apps/dashboard/src/pages/ApplicationsQueuePage.tsx` (PLATFORM_REVIEW queue with Forward / Reject)
- Modify: Healthcare Database profile page (grep `/healthcare-database/:id` in `App.tsx`): "Recommend for a job" button + picker of PUBLISHED jobs
- Create: `scripts/e2e/p9-admin.cjs`

- [ ] **Step 1:** Write `p9-admin.cjs` (Playwright, admin login like `p8-admin.cjs`): open a ZZ P9 job → Candidates tab shows 3 sections; forward one applicant → it moves to "With hospital"; recommend from Suggestions → appears in "With hospital"; banner visible after a request-more; `/applications` shows only PLATFORM_REVIEW; profile page "Recommend for a job" works; no horizontal scroll at 1440/768/390.
- [ ] **Step 2:** Run `node scripts/e2e/p9-admin.cjs` → FAIL.
- [ ] **Step 3:** Implement, following existing `dashboard.css` classes (`pageHeader`, `emptyState`, table styles from `ReviewQueueTable`).
- [ ] **Step 4:** Re-run → PASS; `cd apps/dashboard && npx tsc --noEmit 2>&1 | grep error` → nothing.
- [ ] **Step 5: Commit** `feat(dashboard): job candidates tab and screening queue`

### Task 9: Web screens

**Files:**
- Modify: `apps/web/src/app/dashboard/facility/page.tsx` (candidate ids, `candidateIds` in hire request, "Request more candidates" button showing the cooldown, Close job button)
- Modify: `apps/web/src/app/dashboard/doctor/page.tsx` (render `displayStatus` labels: Under review / Your consent is needed / Hired / Not selected / Withdrawn; consent card shows job title, hospital, city, country)
- Modify: `apps/web/src/app/jobs/[id]/apply/page.tsx` (show `409 ALREADY_CANDIDATE` message)
- Create: `scripts/e2e/p9-web.cjs`

- [ ] **Step 1:** Write `p9-web.cjs`: hospital sees only forwarded candidates and no names; select 2 of 3 and send → success; request-more → button disabled with retry time; professional sees "Under review", then "Your consent is needed" with job details after selection; recommended professional sees nothing until selected.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; `cd apps/web && npx tsc --noEmit 2>&1 | grep error` → nothing.
- [ ] **Step 5: Commit** `feat(web): hospital and professional candidate flow`

### Task 10: Wrap-up

- [ ] Full API script `npx tsx apps/api/test-candidate-pipeline.ts` → all PASS.
- [ ] Close ZZ P9 fixtures through the Admin API (audit log is append-only; do not delete rows).
- [ ] Update `docs/claude-handoff.md` (under 60 lines) and add a "Candidate pipeline" section to `docs/client-requirements-progress.md`.
- [ ] `graphify update apps` then `mv apps/graphify-out graphify-out`.
- [ ] Commit `docs: candidate pipeline handoff`.
