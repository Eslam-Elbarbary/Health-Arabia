# Claude handoff (2026-11-04, candidate pipeline)

Branch `feature/candidate-pipeline` (not merged, not pushed). `576cf0d` = baseline commit of all earlier uncommitted work; candidate pipeline commits follow up to `2f260a4`. `main` is unchanged at `43afb58`. `apps/web/public/images/countries/gallery/` (~15MB) is still untracked on purpose.

Detail: `docs/client-requirements-progress.md` section "Candidate pipeline". Spec and plan in `docs/superpowers/`.

## Done (verified)
- Hospital sees only candidates the platform forwards (screened applicants) or recommends (from the database), anonymously; picks some; hire request; existing consent/identity/chat flow; HIRED.
- Admin: Candidates tab per job, screening queue, suggestions, recommend from profile, close job.
- Professional: simple statuses; recommendation hidden until selected; consent card with job details and a Closed state.
- Preloader shows on every load (`?preloader=0` skips), bigger logo, logo centred (PNG art fills only left 157px of 272).
- Tests: `apps/api/test-candidate-pipeline.ts` 225 PASS, `test-e2e-workflow.ts` 11/11, `src/lib/candidates.test.ts`, `scripts/e2e/p9-admin.cjs`, `scripts/e2e/p9-web.cjs` (Playwright uses `channel: "chrome"`; bundled browser not installed). Typechecks api/dashboard/web clean.
- Dev DB migrated (backup: session scratchpad `healtharabia-before-job-candidates.dump`). 38 "ZZ P9" test jobs closed.

## Open
- Decision needed: admin-rejected recommendation + the professional applies → sees "Not selected" at once. Proposed fix: reset that candidacy to PLATFORM_REVIEW when it has no hire items.
- Client questions: real hospital name on the consent card (now "Confidential Client Institution"); plan prices/specialties/Arabic text (from earlier rounds).
- `prisma migrate dev` broken on shadow DB (hospital_plans migration needs SAR currency). Use `migrate diff` + `migrate deploy`, or add SAR in that migration.
- Admin release approve/reject/revoke have no state guards (can 500 on closed items). Apply does not lock the job row (rare race with close).
- ZZ P8/P9 fixtures still exist (audit log is append-only; close, never delete).
- Not run: production builds (dev servers on 3000/4000/5173 share `.next`).

## Single next task
Get the user's decision on the open "rejected recommendation then applies" case, fix it with a test, then run production builds of web, api and dashboard with dev servers stopped.
