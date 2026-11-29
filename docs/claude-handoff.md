# Claude handoff (2026-11-28, T-12 audit done)

Branch `main`. Nothing committed since `18c1a1d`; all work is uncommitted.
Rules: `docs/business-rules.md` · Tasks: `docs/tasks.md` · History: `docs/client-requirements-progress.md`.

## State
- Main dev DB: migrations up to `20261128100000_candidate_requests_quantity` (no schema change in T-06).
- Dev stack: API :4000 (`npm run dev`, log `apps/api/api-dev.log`), web :3000, dashboard :5173. Isolated stacks and scratch DBs removed.
- Isolated stack recipe: copy DB via pg_dump/restore, API :4200 with `DATABASE_URL` + `CORS_ORIGINS` (+3200, 5274), dashboard `VITE_API_URL=…:4200/api npx vite --port 5274`, web = temp copy of `apps/web` (junction node_modules/public, tsconfig extends `../tsconfig.base.json`) with `API_ORIGIN=…:4200 next dev --port 3200`.

## Done
- T-12 final integration & privacy audit: 53/55 on isolated stack (2 test errors re-checked clean). Only fix: hospital `FacilityData.tsx` refresh + close stale profile/chat after revocation. Services :3000/:4000/:5173 healthy. Isolated stacks removed.
- T-05 closed: admin request UI browser-checked (8/8).
- T-06: `apps/web/src/components/doctor/MyOpportunities.tsx` (+ `opportunities.module.css`) replaces "Hiring updates" and "My Applications" on `/dashboard/doctor`; stages, counts, needs-answer filter, hospital only when authorized, chat by permission, Accept/Decline dialogs, read-only Completed, refresh on focus/60 s clears revoked data.
- API `routes/doctor.ts`: opportunities add `displayStatus`, `completedAt`, own `responseNote`; offer note only while hospital identity is visible (also in `/doctor/offers`).
- Verified on isolated stack: 31/32 + debug (see tasks).

- Phase 08 production review: env, CORS, storage, cookies, admin bootstrap, anonymous-job gate OK; no code change. Guide + blockers: `docs/deployment.md`.

- Full QA done (3 passes): `docs/qa-checklist.md`, Arabic UAT guide `docs/client-uat-guide-ar.md` (button names verified against the screens). Admin may close an accepted offer without hire (reason mandatory, acceptance preserved) in every screen. Isolated browser stack recipe: clone DB, API :4100 (CORS 3200,5274), dashboard `VITE_API_URL=…:4100/api vite --port 5274`, web temp copy INSIDE the repo root (`.iso-web`, junction node_modules/public, tsconfig extends `../tsconfig.base.json`) with `API_ORIGIN`, `API_URL`, `NEXT_PUBLIC_API_URL` = isolated API. Remove `.iso-web` after. Seed fixtures: `scripts/e2e/recruitment-synthetic-seed.ts`.

- Hospital + officer emails must differ (API + form + profile change).
- Hospital account: login = hospital email (`User.email`), `Facility.officerEmail` = contact only (migration `20261129200000`, applied to main 2026-11-28 after backup `D:eslambackupsbackup-20261128T164145Z`). Demo hospitals now sign in with `info@…`, `contact@…`, `hello@…` (password unchanged).

- UAT defects (2026-11-29): Jobs & Matching tiles/filters/chips/reset, chat sender+role labels, real unread counters (web hospital/doctor + admin), fixed QeemaTech footer credit. Typecheck clean; browser checks listed in `docs/qa-checklist.md` §6b.

- UAT round 2: exclusive overview tiles, admin Messages page (/messages), copyright holder control removed (fixed QEEMATECH), browser 21/21 (`docs/qa-checklist.md` §6c).

- Classification (2026-11-29): `ProfessionalRank` per category (admin page /professional-levels, API `/admin/ranks`), Job.healthcareTypeId/rankId, DoctorProfile.rankId; rules in `docs/business-rules.md` §2b; helpers `lib/classification.ts`, `lib/job-content.ts`; web `components/facility/ClassificationFields.tsx`. Migration `20261201100000_professional_ranks` applied to main (user approved, backup `healtharabia-pre-classification-2026-11-29.dump`). Resubmission fixes: see business-rules. Tests: `scripts/e2e/classification-api.ts` (71) + `classification-ui.cjs` (58) on isolated stack. Legacy professionals have no level until they set one (apply needs it).

- Gaps round (2026-11-29): legacy guidance added (`applicationGate`/`hasPendingRankRequest` in `lib/classification.ts`, `eligibility` on application-form, `profileNeedsRank` on dashboard, `?complete=rank`). Registration, RTL, contact-details resubmission, filters/matching verified (`scripts/e2e/classification-gaps.cjs` 72/72). No migration.

- Application rank (2026-11-29): `ApplicationSubmission.rankId` (migration `20261201200000`, applied to main), form dropdown, rank-only change request on change, admin views show pending. Rules in business-rules §2b.

## Open
- Phase 09 finalized: main DB backed up (`D:eslambackupsbackup-20261128T144001Z`, restore verified), migrations `20261108090000` + `20261129100000` applied to main, Prisma regenerated, API restarted. Reset UI browser-tested (web + admin) with isolated SMTP, 15/15. Main services healthy; recruitment V2 65/65 on clone. Details: `docs/deployment.md`.
- Pending at deployment: real SMTP (+TLS test), backup scheduling + off-host copies, log shipping, PUBLIC_SITE_URL/PUBLIC_DASHBOARD_URL.
- Data: seed job description of "Consultant Cardiologist" names Al Noor (public job text; admin content review).
- `/doctor/dashboard` still returns `applications`/`offers` (unused by the page now; left as is).
- T-07 client review + commit; T-08 stale tests; T-09–T-11.

## Single next task
T-07 client review, then commit on a branch when the user asks. Deployment not started (needs `NEXT_PUBLIC_SITE_URL`, `CORS_ORIGINS`, `PRIVATE_STORAGE_PATH`, T-11).
