# Claude handoff (2026-11-08)

Nothing is committed. Last commit is `43afb58`; everything below is uncommitted in the working tree. Per-phase detail and evidence are in `docs/client-requirements-progress.md`. This file covers the last round (plans, home redesign, preloader) and what is unfinished.

## Completed (verified)
- Phases 1-5, the header Countries dropdown, specialties by Healthcare Type, country gallery with 28 licensed photos, site-wide motion layer: all in the progress checklist.
- **Country content:** Bahrain, Qatar, UAE, Oman, Kuwait and Egypt now have six guide sections, cities and currency (create-only seed). Egypt's summary and population still say "egypt" (typed by the client; not overwritten).
- **Hospital plans (API + dashboard):** migration `20261108100000_hospital_plans`, three starting plans (Starter free / Professional 990 SAR / Enterprise 2,490 SAR, proposals for the client to edit), subscriptions, job-limit enforcement on `POST /facility/jobs`, plan chosen at hospital registration, Admin pages `/plans` and `/subscriptions`, Plan card on the hospital page, country setup checklist.
- **Bug fixed:** hospital registration returned 500 when a city name (not a UUID) was sent.

## Built but NOT yet verified in the browser
- **Web fork A (home + header):** "Apply For Free" header button with pulse rings, redesigned Latest Opportunities cards, two redesigned banners, new destination ticker with country images (reads the countries API, so Egypt appears). Fork reported it checked these itself; I have not.
- **Web fork C (plans):** public `/plans` page, plan step in the hospital registration wizard (replaced the old "Verification" step; submit now happens on the plan step), "Your plan" panel on the facility dashboard, plan errors on the job form. Not opened in a browser by anyone.
- **Web fork B (preloader, jobs filter, hospitals filter, guide-nav offset bug): INCOMPLETE.** It stopped on a rate limit and its last message says only that it was reviewing screenshots. Its edits are saved but unreviewed and its typecheck result is unknown. Agent id `a946d77d21b08aaec` can be resumed with SendMessage after the limit resets (4:50pm Cairo).

## Checks run this round
- API plans test `p8-api-test.ts`: 51 passed, 1 failed. The failure was a test-order artefact (a leftover test plan from an aborted run); I then confirmed the guard directly: deactivating the last active plan returns 409 `LAST_ACTIVE`. The run had left Starter inactive; I reactivated it and removed my test plans. Plans are now starter / professional / enterprise, all active.
- Dashboard `p8-admin.cjs`: 27 passed (plans, plan requests, hospital Plan card, Egypt checklist, 1440/768/390).
- Migration status clean, no drift, after the plans migration; `apps/api` typechecks.
- Not run this round: web typecheck and production builds for the final state, `p8-web.cjs`.

## Uncommitted state to know about
- Whole tree since `43afb58` (all phases above). `apps/web/public/images/countries/gallery/` (~15MB) and the new migrations are untracked.
- Dev servers may still be running on ports 3000, 4000 and 5173.
- **Test fixtures (cannot be deleted; audit log is append-only):** earlier phases' synthetic accounts (ZZ P4/P5/P6); this round: two hospitals "ZZ P8 TEST Hospital 1/2". Hospital 1 is approved on Enterprise with 3 jobs in PENDING_REVIEW; hospital 2 is pending with a declined plan request. Close them (suspend hospital 1, reject hospital 2 and the 3 jobs) through the Admin API before handing over.
- Test scripts live in the session scratchpad, not in the repo.

## Open issues
- Preloader redesign (orbiting medical icons, about 3 s minimum on first visit, `?preloader=1` to preview), jobs-page filter compaction, hospitals-page filter fix and the sticky guide-nav gap when the header hides are requested but unconfirmed (fork B).
- Request: "Join Us" renamed to "Apply For Free" (fork A, unverified).
- The client asked about a broken filter on a page whose name was unclear ("دزله"); I assumed jobs and hospitals. Confirm which page.
- Plan prices, limits and features, the 98 specialties, the country text and Arabic wording are my proposals; the client must review them.
- No payment gateway: paid plans are activated manually by an Admin with a payment reference.
- Existing demo hospitals were moved to the free Starter plan (limit 1 open job); the demo hospital already has 6 jobs, so it cannot add more until upgraded.
- Home stats show "60 Employers" twice and "[Demo]" jobs (existing seed content).
- Job application form still limits nationality to the six destination countries.
- `docs/client-requirements-progress.md` has no section yet for this round (plans, home redesign, preloader, Egypt content).

## Update: fork B verified
- Reviewed fork B's saved edits myself; `apps/web` typechecks clean. `p8-web.cjs`: 31 passed, 0 failed (home, header CTA, ticker with Egypt, /plans, plan step). `forkb-test.cjs`: 40 passed, 0 failed (preloader, route veil, reduced motion, no-JS cap, guide-nav offset, jobs filter and drawer at 1440/768/390, hospitals page fit).
- Not done: production builds (dev servers share `.next`). The "broken filter" page is still unconfirmed: /hospitals has no filter UI, so the client probably meant /jobs (now compact).

## Single next task
Close the ZZ P8 test fixtures through the Admin API, add this round's section to `docs/client-requirements-progress.md`, then run production builds of web, api and dashboard with the dev servers stopped.
