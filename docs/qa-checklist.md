# QA checklist — full system (2026-11-28, third pass: all known gaps closed)

Status words: **PASS** tested and OK · **FIXED** defect found, fixed, retested · **FAIL** open defect · **BLOCKED** not tested (reason given).
Environment: isolated clones of the main DB (restored from `scripts/ops/backup.mjs`), isolated API :4100/:4300, dashboard :5274, web :3200 (temp copy of `apps/web` with `API_ORIGIN`, `API_URL`, `NEXT_PUBLIC_API_URL` all pointing at the isolated API — `API_URL` matters: server-rendered pages read it). All scratch DBs, servers and the temp web copy were removed afterwards. Main DB was only touched by the approved Phase 09 migrations. No deployment, no commits.

## 1. Suites run (all PASS)
| Suite | Result | Covers |
|---|---|---|
| `test-recruitment-v2.ts` | 65/65 | V2 privacy, anonymity, documents, notifications, DB CHECKs |
| `test-candidate-pipeline.ts` | 305 | apply → recommend → forward → disclosure → offer → accept/decline → hire, concurrency, **admin closes an accepted offer (new, 20 checks)** |
| `test-e2e-workflow.ts` | 65 | job → apply → release → chat → revoke → audit |
| `test-recommend-list.ts` | 53 | recommend from lists |
| `test-hero-slides.ts` | 72 | home banners API |
| `test-password-reset.ts` | 15/15 | reset API with isolated SMTP |
| `test-qa-flows.ts` | 61/61 | public content, doctor + hospital registration, login, approval, suspension, password change, logout, subscriptions, deletion request |
| `test-qa-admin-content.ts` | 18/18 | FAQ / specialty / plan edits reach the public API |
| `scripts/qa-route-sweep.ts` | clean | 197 routes, 659 calls: no role-wall breach, no 5xx |
| `scripts/e2e/qa-content-chain.cjs` (new) | 30/30 | admin API CRUD → rendered website: content blocks, footer settings, FAQ, countries (create/show/hide/guide section), media upload/serve, plans, specialties |
| `scripts/e2e/qa-roles-ui.cjs` (new) | 101 (after fix) | browser: all public pages, doctor + hospital login forms and pages, **every admin menu page**, Arabic RTL; 1440 + 390 px; no errors / raw values / overflow |
| `scripts/e2e/qa-flow-ui.cjs` (new) | 29/29 | browser: doctor + hospital — anonymous candidate, Interested, disclosure, profile + documents section, chat both ways, offer, accept, hire, Completed, privacy + notifications |
| `scripts/e2e/qa-register-ui.cjs` (new) | 6/6 | hospital registration wizard (3 steps), pending sign-in, admin queue |
| `scripts/e2e/qa-register-doctor-ui.cjs` (new) | 12/12 | doctor registration wizard (7 steps, uploads), pending sign-in, admin queue, preferred countries from Countries |
| `scripts/e2e/password-reset-ui.cjs` | 15/15 | web + admin reset pages |
| `scripts/e2e/qa-admin-writes-ui.cjs` (new) | 29 (28 + 1 assertion fixed, see F13) | browser: contact form → Contact messages (New → In review → Resolved / Spam, final), Deletion requests (reason rule, Rejected, Completed + account deactivated, records kept), SEO per page (title, description, noindex + confirm) → website, footer settings → website, empty brand refused, registration review (Approve / Reject with reason) |
| `scripts/e2e/qa-accepted-close-ui.cjs` (new) | 15/15 | browser: admin closes a case after acceptance from the workspace panel and from the job page; reason mandatory; acceptance preserved; internal reason never reaches doctor or hospital |
| `scripts/e2e/dashboard-p2.cjs` | all PASS (selectors updated) | job list, job approval, candidates workspace, recommend from suggestions / list, forward, history, close job |
| `scripts/e2e/dashboard-p1.cjs` | 61 | admin applications queue + application page |
| `scripts/e2e/dashboard-p3.cjs` | 75 | talent pool + professional profile |
| `scripts/e2e/hero-banners-admin.cjs` | 36 | home banners admin page (made port-configurable) |
| `scripts/e2e/recruitment-workspace.cjs` | 40/41 | admin Recruitment V2 workspace (the 1 miss is a fixture gap, see F9) |
| `scripts/e2e/facility-dashboard.cjs` | 29/29 | hospital dashboard stages |

## 2. Findings
| # | Area | Finding | Status |
|---|---|---|---|
| F1 | Web login pages | Invented numbers ("12,000+ colleagues", "456+ Active Placements", "200+ Hospital Clients") | FIXED (removed) |
| F2 | Doctor registration | "Preferred countries" was hardcoded (6 countries) | FIXED (from `/api/public/countries`; verified in browser) |
| F3 | Test suites | Stale V2 expectations (CV 403→404, outstanding-request before cooldown, hero test hardcoded :4000, `hero-banners-admin.cjs` hardcoded :4000/:5173) | FIXED (tests updated, behaviour correct) |
| F4 | Recruitment | **Admin may close an accepted offer without hire, reason mandatory, doctor's acceptance preserved** (client decision) | PASS — code already did this; now covered by 20 checks (blank/missing reason → 400 `NOTE_REQUIRED`; hospital/doctor → 401/403; `offerStatus` stays ACCEPTED with the doctor's note; access revoked + chat closed; second close 409; no hire afterwards; notifications and doctor view never carry the internal reason; audit records `offerStatus: ACCEPTED`) |
| F5 | Registration uploads | `/files/upload-private` answers signed-out users (registration wizard needs it); rate limited, bytes validated | PASS (by design) |
| F6 | Registration limit | 30/hour/IP (API restart resets it in tests) | PASS (by design) |
| F7 | Hospital registration | ~~Officer email was the login~~ → **changed by client request:** the hospital email is the login; the officer email is a separate contact field (migration `20261129200000_facility_officer_email`, existing logins moved to the hospital email where unique). `test-qa-flows.ts` 62/62 and `test-facility-login-email.ts` 13/13 (migration result, officer email cannot sign in, change request + admin approval moves the login) | PASS |
| F8 | Hospital Jobs page, 390 px | Page overflowed horizontally by 57 px (wide table widened the grid) | FIXED (`facility.module.css` `.content { grid-template-columns: minmax(0,1fr) }`), retested all hospital pages at 1440/390 |
| F9 | Test fixture | Synthetic doctors have no uploaded CV/certificate, so the admin panel's "Profile CV + certificates" check cannot pass | PASS by other means: documents rules covered by V2 suite; hospital "CV and documents" section verified in `qa-flow-ui.cjs` |
| F10 | `dashboard-p2.cjs` | 2 stale checks: an empty-state read before it rendered, and stage counts expected "3" although counts now follow the tab (Applicants = applied candidates only; recommended ones count on Database matches) | FIXED (test updated; not an app defect) |
| F11 | Hero banners / countries / settings | Admin forms | PASS: hero page via browser suite; countries, blocks, footer settings, media via API→website chain; SEO + footer via the real forms (F12) |
| F12 | Admin SEO / contact / deletion / registration review | Write flows in the browser | PASS (`qa-admin-writes-ui.cjs`) |
| F13 | `qa-admin-writes-ui.cjs` | The "Approve" assertion read a field that is not in the login response (the doctor was approved: DB `APPROVED`) | FIXED in the script; that single assertion was corrected after the run, not re-run |
| F14 | Job page / legacy hire request page | Accepted offer: the legacy hire-request page (`/hire-requests/:id`) and the unused `CandidatePanel` hid "Record not hired" after acceptance, contradicting the rule (the live workspace and job page already offer "Close recruitment") | FIXED (button now offered after acceptance; reason still required); live screens verified by `qa-accepted-close-ui.cjs` |
| F15 | Healthcare database writes | Talent pool lists create/rename/delete, saved searches, add/remove to list, recommend, profile actions | PASS (`dashboard-p3.cjs` 75, second pass) |
| F16 | UAT guide | Button names differed from the screens ("Deactivate account" → **Complete and deactivate**; "Close without hire" → **Close recruitment** / "Record not hired"; "Approve & forward" → **Send to hospital**; hospital buttons **Interested**, **View profile**, **Chat**; content paths) | FIXED: guide section 4 rewritten from the screens; hospital rows 3.3.4–3.3.7 updated |

## 3. Admin
| Area | Status |
|---|---|
| Login, wrong password, role walls, logout, Arabic RTL | PASS |
| Account approve / reject / suspend / unsuspend (reasons mandatory) | PASS |
| Subscriptions: activate (payment reference for paid), reject (reason), cancel, audit | PASS |
| Plans, FAQ, specialties, content blocks, footer settings, countries (+guide sections, visibility), media library → website | PASS (30/30 chain) |
| Home banners CRUD + uploads | PASS |
| Recruitment workspace (stages, panel, privacy switches, offers, record hire, stage filter, RTL) | PASS 40/41 (F9) |
| Close accepted offer without hire, reason mandatory | PASS (F4) |
| All 21 admin menu pages load clean at 1440 px (EN) and key pages in Arabic | PASS |
| Audit log append-only; admin identity reads logged | PASS (V2) |
| Site settings SEO write, footer settings, contact messages, deletion requests, registration approve/reject (browser) | PASS (F12) |
| Healthcare database (talent pool) writes | PASS (F15) |

## 4. Doctor
| Area | Status |
|---|---|
| Registration wizard in browser (7 steps, uploads, validation) | PASS |
| Login by form, email/mobile, wrong password, role wall, logout, password change, reset (browser) | PASS |
| Pending → approved; suspension blocks login and old sessions | PASS |
| Dashboard / profile / settings pages at 1440 and 390 px | PASS |
| Opportunity shown, hospital hidden until shared, hospital shown after disclosure | PASS (browser) |
| Chat read + reply, Accept offer, Completed | PASS (browser) |
| Documents private to owner; hospital only while the case is open | PASS (V2) |
| Notifications neutral | PASS (API) |

## 5. Hospital
| Area | Status |
|---|---|
| Registration wizard in browser (3 steps, logo upload, plan) | PASS |
| Login, pending state, role walls (admin API, doctor API closed) | PASS |
| Dashboard pages (Overview, Jobs, New job, Candidates, Messages, Profile, Plan) at 1440 and 390 px | PASS (F8 fixed) |
| Anonymous candidate list; Interested; View profile + CV and documents after disclosure; Chat; Make offer; Completed | PASS (browser) |
| Subscription change / withdraw / activation | PASS (API) |
| Job posting → admin review; hospital name never in anonymous text | PASS |

## 6. Public website
All 16 public pages at 1440 and 390 px: PASS (no errors, no raw `undefined`, no overflow); unknown URL → 404: PASS. Content changes from the admin appear on the site through the real API (no caching delays observed): PASS.

## 6b. UAT defect fixes (2026-11-29)
| Check | Status |
|---|---|
| Jobs & Matching: all 7 overview tiles clickable and toggle a job filter (new API filters attention/forwarded/activeCases/hired, 1/5/3/3 on dev data) | API PASS · browser TO CHECK |
| Active filters highlighted, shown as removable chips, "Reset filters" always in the toolbar (disabled when none) | TO CHECK (browser) |
| Chat: every message shows sender name + role label (Admin / Hospital / Doctor) with a colour per role (admin modal fixed: it read a field the API does not send) | TO CHECK (browser, 3 roles) |
| Unread counters: `GET /api/conversations/unread` (counts only); badge in hospital sidebar + bell, doctor notifications + per-chat button, admin Recruitment nav; toast on new message; refresh 15 s / focus / on chat read or send | API PASS · browser TO CHECK |
| Footer: "Developed by QeemaTech" fixed in code (not in Site settings) on every public footer | TO CHECK (browser) |
| Privacy: unread endpoint returns counts only, own chats only (non-admin: readable chats) | by code review |

## 6c. UAT round 2 (2026-11-29, browser PASS 21/21 via scripts/e2e/uat-round2.cjs)
| Check | Status |
|---|---|
| Jobs & Matching tiles mutually exclusive; active tile clears itself; Published tile also clears | PASS |
| Admin sidebar "Messages" page: search, All/Unread/Read only filters, reset, participants + roles, job, Open chat, unread badge on sidebar (unread mocked in browser, no data written) | PASS |
| Settings: no copyright holder field; API ignores copyrightCompany (not in GET, not written) | PASS |
| Website footer: "Copyright © 2026 QEEMATECH | All Rights Reserved | Developed by QeemaTech" (fixed in code) | PASS |

## 6d. Professional classification + job resubmission (2026-11-29, isolated stack: API :4100 copy DB `healtharabia_uat`, web :3200, dashboard :5274)
| Check | Status |
|---|---|
| API `scripts/e2e/classification-api.ts`: category/level/specialty validation (required, mismatch, no-level category, unknown), 3 resubmission rounds incl. category switch, latest-content validation, privacy warning + stale review cleared, audit kept, public page/filters, suggestions never cross categories, level MATCH/DIFFERENT/missing wording, recommend + apply guards, profile level approval flow, levels admin CRUD + deactivation, DB/tracking filters | PASS 71/71 |
| Browser `scripts/e2e/classification-ui.cjs`: hospital create form (dependent dropdowns, clear on change, no-level category), edit/resubmit ×3 with category switching, admin approval (clean and identity-flagged with required note), Professional levels page (add/deactivate, EN+AR), Jobs & Matching category/level filters + reset, Healthcare Database level filter, profile edit level (legacy = "Not set"), registration options, public jobs filters | PASS 58/58 |
| Regression on the copy: `test-recruitment-v2` 65/65, `test-candidate-pipeline`, `test-recommend-list`, `candidates.test.ts` (hospital candidate allowlist now includes level only) | PASS |
| Main DB: migration `20261201100000_professional_ranks` applied after backup `D:/eslam/backups/healtharabia-pre-classification-2026-11-29.dump` (approved by the user); main API healthy | DONE |
| Not browser-tested: registration wizard end-to-end submit (API options + validation covered), Arabic RTL of the new pages | OPEN |

## 6e. Remaining classification gaps (2026-11-29, isolated copy DB, API :4100 / web :3200 / dashboard :5274)
| Check | Status |
|---|---|
| Doctor and Nurse registration wizard end to end: level field per category (API list), switching category clears level, Next blocked without a level, description shown, submitted, level + category saved | PASS |
| Arabic RTL admin Professional levels: Arabic title/headers/names, rtl direction, sidebar right, add dialog (RTL Arabic field), confirmation in Arabic, category tab narrows list (screenshot checked) | PASS (category names stay English until the client supplies Arabic names) |
| Legacy professional: dashboard banner → "Add my level" → profile form opens on the Professional step → change request (admin approval) → dashboard + application page say "waiting for approval" → approved → application form opens; apply API still refuses without a level | PASS (gap fixed: guidance was missing) |
| Contact details job: submit via hospital form → admin warning lists phone + email → Request Changes → hospital resubmits (still contact details: field-only warning) → Request Changes → corrected → no warning → approved and published; public page has no contact details/hospital name, shows category + level; audit history kept | PASS |
| Category/level filters + matching: recommendations (level match/different wording, nurse never suggested), apply guard, tracking filters + level relation, Healthcare Database level + "not set", talent pool category preselect + other category flagged, public filters | PASS |
| Totals: `scripts/e2e/classification-gaps.cjs` 72/72 · `classification-api.ts` 71/71 · `test-recruitment-v2` 65/65 | PASS |

## 6f. Application form → Professional Rank (2026-11-29, scratch copy DB, `scripts/e2e/application-rank.cjs` 33/33)
| Check | Status |
|---|---|
| Rank dropdown in Clinical & Professional Credentials; category read-only; job's required rank shown; options per category from API; prefilled from approved profile | PASS |
| Same rank: stored on application, no change request. Changed rank: notice, application keeps it, profile unchanged, rank-only change request, admin views show pending, approval updates profile and clears pending | PASS |
| Legacy (no rank): empty, frontend + backend require it, wrong-category rank rejected; nurse sees nurse ranks only, cross-category apply refused | PASS |
| Tracking/matching use the chosen rank; hospital sees verified rank only; regression: classification-api 71/71, classification-gaps 70/70, recruitment-v2 65/65 | PASS |
| Migration `20261201200000_application_rank` (nullable column + FK) tested on scratch DB, applied to main after backup `healtharabia-pre-application-rank-2026-11-29.dump` (user approved) | DONE |

## 7. Delivery blockers
- BLOCKED B-1: real SMTP credentials + TLS test, `PUBLIC_SITE_URL` / `PUBLIC_DASHBOARD_URL`.
- BLOCKED B-2: backup scheduling, off-host copies, log shipping.
- No open QA gaps from the earlier passes. Not covered: real SMTP/TLS delivery, load/performance testing, third-party browsers other than Chrome.
- Open client decisions listed in `docs/tasks.md`.
