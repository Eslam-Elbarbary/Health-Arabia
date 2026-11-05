# Claude handoff (2026-11-04, candidate pipeline)

Branch `feature/candidate-pipeline` (not merged, not pushed). `576cf0d` = baseline commit of all earlier uncommitted work; candidate pipeline commits follow up to `60b60e1`. `main` is unchanged at `43afb58`. `apps/web/public/images/countries/gallery/` (~15MB) is still untracked on purpose.

Detail: `docs/client-requirements-progress.md` section "Candidate pipeline". Spec and plan in `docs/superpowers/`.

## Done (verified)
- Hospital sees only candidates the platform forwards (screened applicants) or recommends (from the database), anonymously; picks some; hire request; existing consent/identity/chat flow; HIRED.
- Admin: Candidates tab per job, screening queue, suggestions, recommend from profile, close job.
- Professional: simple statuses; recommendation hidden until selected; consent card with job details and a Closed state.
- Privacy rule (`60b60e1`): if an Admin rejected a nomination and the professional later applies, the same candidacy restarts in PLATFORM_REVIEW with a new code and snapshot; old status/code/note kept in audit action `REJECTED_RECOMMENDATION_REOPENED_BY_APPLICATION`. Approved-account and open-job checks run first. Test: section `sectionRejectedRecommendationThenApply` (failed on the old code, passes now).
- Preloader shows on every load (`?preloader=0` skips), bigger logo, logo centred (PNG art fills only left 157px of 272).
- Tests (2026-11-05): `apps/api/test-candidate-pipeline.ts` all PASS (incl. new section), `test-e2e-workflow.ts` 11/11, `src/lib/candidates.test.ts`, `scripts/e2e/p9-admin.cjs`, `scripts/e2e/p9-web.cjs` (Playwright uses `channel: "chrome"`; bundled browser not installed). Typechecks api/dashboard/web clean.
- Dev DB migrated (backup: session scratchpad `healtharabia-before-job-candidates.dump`). 38 "ZZ P9" test jobs closed.

## Open
- Client questions: real hospital name on the consent card (now "Confidential Client Institution"); plan prices/specialties/Arabic text (from earlier rounds).
- `prisma migrate dev` broken on shadow DB (hospital_plans migration needs SAR currency). Use `migrate diff` + `migrate deploy`, or add SAR in that migration.
- Admin release approve/reject/revoke have no state guards (can 500 on closed items). Apply does not lock the job row (rare race with close).
- ZZ P8/P9 fixtures still exist (audit log is append-only; close, never delete).
- Production builds pass (2026-11-05, from a temporary worktree so the dev servers were not touched): api `tsc`, dashboard `tsc + vite build` (chunk-size warning only), web `next build --webpack`. The default Turbopack build was not run: in the worktree it cannot follow linked node_modules; run `npm run build` in apps/web once the dev server is stopped.

## Single next task
User decides how to integrate `feature/candidate-pipeline` (merge to main or PR); before that, run the Turbopack web build with the dev server stopped.
