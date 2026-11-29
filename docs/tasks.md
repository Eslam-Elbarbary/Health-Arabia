# Health Arabia — tasks

Status: DONE (uncommitted unless noted) · CURRENT · PENDING. Details/evidence of done work: `docs/client-requirements-progress.md` (grep) and `docs/superpowers/specs/`.

## Current

### T-13 Professional classification + job resubmission (DONE 2026-11-29, uncommitted)
- [x] Admin-managed levels per category (EN/AR, qualification text, order, active); initial Doctors/Nurses data via migration + create-only seed.
- [x] Hospital job create/edit: category → level → specialty, API-driven, invalid selections cleared/rejected.
- [x] Professional registration/profile/application: level required, verified-profile only, changes via admin approval.
- [x] Category/level in jobs, admin tables, Healthcare Database/Talent pool/Saved lists, suggestions, matching, tracking, both portals, public jobs; filters; category hard rule, level explained.
- [x] Job resubmission after Request Changes: root causes fixed; repeated cycles verified (API 71/71, browser 58/58).
- [ ] Open: set levels for legacy professionals (they choose on next profile edit); Arabic wording of new strings reviewed by client.

### T-05 Hospital Recruitment Dashboard & Candidate Request Improvements (DONE 2026-11-28, uncommitted)
Scope: `apps/web` hospital dashboard (`/dashboard/facility`) on the Recruitment V2 API; candidate request improvements.
Acceptance criteria:
- [x] Hospital sees the 4 stages (Matching / Discussion / Offer / Completed) per job and candidate.
- [x] Candidates anonymous until admin discloses doctor identity; source never shown.
- [x] Interested / Not interested actions work (`POST /facility/candidates/:id/not-interested`).
- [x] CV + CERTIFICATE/DATAFLOW docs only after doctor identity disclosed on an open case.
- [x] Chat only when admin enabled communication; offers make/withdraw follow §6 of `business-rules.md`.
- [x] Completed cases shown as archive, read-only.
- [x] Jobs & Matching + Saved Lists still work on the admin side (browser-checked 2026-11-28: requests "1 of 2", job workspace quantity/progress/note, 8/8).
- [x] Quantity-based "more candidates" request: migration `20261128100000` verified on copy, then APPLIED to main dev DB (backup `D:/eslam/backups/healtharabia-pre-candidate-requests-2026-11-28.dump`, restore verified). No legacy quantities invented.
- [x] No hospital response leaks fields outside the privacy allowlists (manual scratch check 35/35).
- [x] `scripts/e2e/facility-dashboard.cjs` updated (stage tabs) and PASS 29/0 on isolated stack; manual API/UI checks 70/70 (fallback, disclosure, CV, revocation, offers, completed, partial/bulk/repeat/duplicate fulfillment, all forwarding sources).
Out of scope: Doctor Dashboard.

## Pending
### T-06 Doctor Dashboard / My Opportunities (implemented 2026-11-28, uncommitted; stopped before final integration)
- [x] My Opportunities from `GET /doctor/opportunities`: 4 stage tabs + counts, "Needs my answer" filter, status + next step (`components/doctor/MyOpportunities.tsx`).
- [x] One row per job candidacy; unselected matches hidden; applying where already a match keeps one row.
- [x] Hospital confidential until admin grants hospital identity.
- [x] Chat only with OPEN_CHAT; paused = history; none on Completed.
- [x] Accept / Decline dialogs (final-answer warning, optional note); answers immutable (409).
- [x] Completed read-only; job browsing, applications, saved/recommended, profile/CV unchanged.
- [x] Revocation: offer note hidden unless hospital identity visible (API); page refreshes on focus/60 s and closes chat/dialogs no longer allowed.
- [x] Isolated stack: 31/32 + debug confirming the 32nd (assertion too broad: public job description text).
- [ ] Client review + commit (T-07).

### T-12 Final Integration & Privacy Audit (DONE 2026-11-28, uncommitted; stopped before deployment)
- [x] Admin → Hospital → Doctor flow on isolated stack: request qty → forward → interested/not interested → doctor disclosure → CV → hospital disclosure → chat on/off → offer → accept → hire → Completed both sides.
- [x] Privacy: no doctor identity/contacts/source to hospital before disclosure; hospital confidential to doctor until granted; notifications/chat lists/dashboard clean after revocation; other hospital cannot open CV/profile/offer.
- [x] Authorization: role walls, foreign cases, permission endpoints closed to hospital/doctor.
- [x] Concurrency: parallel offers (1 wins), accept/decline (1 wins), revoke-vs-offer (no pending offer without identity), request-more (1 row), double forward (1 candidate, counted once), interested-vs-not-interested consistent.
- [x] Fix: hospital dashboard kept stale profile/chat open after revocation → now refreshes on focus/60 s and closes them (`FacilityData.tsx`). API needed no change.
- [x] 53/55 checks; the 2 misses (R6, R8) were test errors (hospital identity was still granted); re-checked with hospital identity revoked: no leak.
- **T-07 Client review + commit** — ask client to review dashboard/homepage work; commit after approval (nothing committed since `18c1a1d`). Criteria: client OK, commit(s) on a branch, no secrets.
- **T-08 Update stale tests** — `p9-web.cjs` (old hospital UI); old suites for V2 (approve no longer opens chat, revoke keeps case open, offers need both identities, hospitals cannot download CVs). Run `scripts/e2e/recruitment-workspace.cjs` (never run). Criteria: all PASS on copy DB.
- **T-09 Data checks** — applied candidates without Application row; duplicate "60 Employers" stats and "Location/Job Type" labels (client edits Site content).
- **T-10 Arabic DB data** — API returns Arabic names (specialties, cities, types, content).
- [x] Phase 08 production review done, no code change (`docs/deployment.md`, blockers B1–B6).
- [x] Phase 09 complete: SAR fix migration `20261108090000`, password reset (API `routes/password-reset.ts`, web `/forgot-password` + `/reset-password`, dashboard same paths), SMTP mailer, JSON logger, `scripts/ops/backup.mjs` + `restore.mjs`, `review-job-identity.ts`, 2 dev jobs anonymised. Verified on fresh + cloned DBs (15/15 reset, 65/65 recruitment V2). Applied to main 2026-11-28 (backup first). Browser test `scripts/e2e/password-reset-ui.cjs` 15/15.
- [x] Hospital login = hospital email; recruitment officer email = separate contact field (client decision 2026-11-28): migration `20261129200000_facility_officer_email` applied to main after backup (existing logins moved to hospital email), API/web/admin updated, `test-facility-login-email.ts` 13/13, `test-qa-flows.ts` 62/62.
- [x] Full system QA (3 passes, 2026-11-28): `docs/qa-checklist.md` + `docs/client-uat-guide-ar.md` (now matches the screens). Pass 3 closed the gaps: browser tests `qa-admin-writes-ui.cjs` (contact, deletion, SEO, footer, registration review), `qa-accepted-close-ui.cjs` 15/15, `dashboard-p2.cjs` fixed + passing, healthcare DB via `dashboard-p3`. Fixed: legacy hire-request page hid "Record not hired" after acceptance (admin may close an accepted offer, reason mandatory). Open: SMTP/backups/log shipping at deploy only.
- **T-11 Production config** — set `NEXT_PUBLIC_SITE_URL`; restart :3000 to load next 16.4.5.
- **Client decisions pending** — plans vs homepage Phase 2; per-type required fields; DataFlow statuses; Arabic names; country text/photo review; hospital request quantity/note; recommended-then-applied reset rule.
- Later phases: admin information architecture & permissions; hardening and release.

## Done (uncommitted, verified)
- Homepage Phase 1 (hero, search, jobs carousel, ticker, preloader).
- Home hero slider + admin `/home-banners`.
- Dashboard redesign Phases 1–4; Hiring rework; Media library; bilingual EN/AR + RTL.
- Hospital dashboard redesign (`/dashboard/facility`, V1).
- Hiring workflow correction: admin-only disclosure, offers (migration `20261126100000`, applied).
- Recruitment V2 backend + admin `/recruitment` workspace (migration `20261127100000`, applied with backup).
- Jobs & Matching view, job workspace, Saved lists tab.
- Website performance passes 1–2 (route groups, preloader, images).
- Security remediation: next 16.4.5, upload byte validation.

## Done (committed, earlier)
- Phases 1–5 (public UI, portals, countries, healthcare registration, admin database), specialties by type, motion + country gallery, candidate pipeline (merged).
