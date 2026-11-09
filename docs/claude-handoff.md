# Claude handoff (2026-11-08, dashboard redesign)

On `main` (the client merged `feature/candidate-pipeline` and committed up to `18c1a1d`). Everything below is uncommitted on `main`. History: `docs/client-requirements-progress.md`.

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

## Single next task
Ask the client for feedback on the redesigned dashboard; then commit the dashboard + homepage work (nothing committed since `18c1a1d`) when they approve.
