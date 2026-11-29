# Health Arabia — approved business and privacy rules

Authoritative list of rules the client approved or that are built and in force. Grep the module you need.
Code is the final source when in doubt; key files are named per module. Pending client decisions are marked **PENDING** — do not invent answers.

## 1. Accounts and registration
- Roles: `DOCTOR` (UI says "Healthcare professional"), `FACILITY` (hospital/clinic), platform admin.
- New accounts start `PENDING_REVIEW`. Pending professionals can sign in but cannot apply or save jobs (`ACCOUNT_NOT_APPROVED`).
- Admin approve / reject / suspend need a mandatory reason; reviewer, timestamp and audit entry are stored. Rejected accounts lose their session.
- Separate admin queues: Healthcare registrations (`/healthcare-registrations`) and Hospital registrations (`/accounts`).
- Hospital registration: all fields required (web + API). Professional registration: required fields per form, `DoctorProfile.otherSpecialty` when "Other".
- Uploaded files can only be claimed if unowned and of the right kind; wrong/owned file id is an error.

## 2. Healthcare types and specialties
- Eight managed Healthcare Types: Doctors, Nurses, Physiotherapy, Dentistry, Laboratories, Radiology Technicians, Pharmacy Technicians, Pharmacists.
- Specialties are per Healthcare Type (many-to-many). Only Doctors require a specialty. API enforces type/specialty match (400 `INVALID_SPECIALTY`).
- Specialties are never deleted (deactivate only); slug never changes on rename; each needs at least one type; every change audited.
- Nationality/residence use `WorldCountry` (249 ISO countries); job destinations use `Country` (6 GCC). Unknown countries are rejected.
- **PENDING**: per-type required fields, DataFlow status values (now Not started / In progress / Completed), Arabic names, client review of specialty wording.

## 2b. Professional classification: category → level → specialty
- Category = Healthcare Type. Levels (ranks) are admin-managed per category (`ProfessionalRank`: EN/AR name, qualification description, order, active). Never deleted, only edited or deactivated; the category of a level never changes; every change audited (`RANK_CREATED/UPDATED`). Initial data: Doctors (GP, Medical Resident, Registrar/Specialist, Senior Registrar, Fellow, Consultant) and Nurses (Nurse Technician, Nurse Specialist); other categories have no levels yet.
- A level is required wherever the category has active levels; a category without levels takes none. All dropdowns are API-driven (`/facility/jobs/meta`, `/public/healthcare/options`, `/doctor/profile`).
- Hospital job (create and resubmit): category → level → specialty, validated together (`lib/classification.ts`): level must belong to the category, specialty must be offered to the category. Changing the category without a valid level/specialty is rejected (the form clears them). Saved inactive values may be kept on edit.
- Professional: level chosen at registration (`rank`), changed only through a profile change request (admin approval, re-checked at approval). Legacy profiles keep `rankId = null`: **levels are never guessed**; the next profile edit and any application require choosing one.
- Legacy professionals are guided, not blocked silently: the dashboard shows a banner and the application form shows a gate ("Add my level" → /profile/doctor?complete=rank opens the profile form on the Professional step); once a level change is pending both say "waiting for approval".
- Application form (Clinical & Professional Credentials): shows the professional's category (read-only), the rank the job requires and a Professional Rank dropdown (the professional's own category levels, API-driven) prefilled from the approved profile. Required when the category has levels (400 `RANK_REQUIRED` / `RANK_CATEGORY_MISMATCH`, field `rankId`). The chosen rank is stored on the application (`ApplicationSubmission.rankId`). A rank different from the approved one never changes the profile: it opens (or joins) a rank-only profile change request for the existing admin approval and stays a pending claim (flagged "pending approval" in admin application, candidate and tracking views, and used for the match wording) until approved. Hospitals only ever see the verified profile rank. Category must match the job (409 `CATEGORY_MISMATCH`).
- Matching (suggestions, saved lists, talent pool, recommend): **category is a hard rule** (professional of another category is never suggested and recommend returns NOT_ELIGIBLE / `CATEGORY_MISMATCH`; legacy records without a category are not excluded). **Level is explained, not enforced**: MATCH (ranked first), DIFFERENT (text names both levels), CANDIDATE_RANK_MISSING, JOB_RANK_NOT_SET. Hospitals see only the candidate's level name and whether it matches their job (no identity).
- Legacy jobs: category back-filled by migration only where the job's specialty belongs to exactly one category; level stays null ("Not set"); a resubmission requires both.
- Filters: category/level on Jobs & Matching, Recruitment tracking, admin Jobs, Healthcare Database/Talent pool (level incl. "not set"), public jobs.

## 3. Private documents
- CV, photo, certificates, DataFlow documents are private. Owner can open own; other professionals 403; signed-out 401.
- Every admin read of someone else's private document writes `ADMIN_VIEWED_PRIVATE_DOCUMENT` to the audit log.
- Identity documents (passport, national ID) are never shareable.
- Image uploads validated from bytes (`validateRasterImage`, `lib/public-images.ts`): format, structure, max 10000 px/side, 50 MP.

## 4. Admin healthcare database, saved searches, lists
- Admin-only (platform-admin guard). Hospitals and professionals cannot reach it.
- Saved searches are private to the admin who saved them (others get 404).
- Healthcare lists are shared between admins; only APPROVED professionals can be added; no duplicate in one list (DB unique).
- Every search/list action is audited; reads are recorded as admin identity views (ids only).
- Talent pool shows approved professionals only.

## 5. Candidate pipeline (jobs and candidates)
- Applications go to the platform first (Under review). Hospital sees a candidate only after an admin forwards it.
- Admin may recommend approved, available professionals (suggestions, database, saved lists). Ineligible ones are skipped.
- Hospital sees forwarded candidates only: anonymous, no source, no names (until disclosure, §6).
- Professional learns of a recommendation only when selected; sees simple statuses only.
- Hospital can ask for more candidates (once per 24 h; stores a date only), close a job (open candidates become Not selected), mark a candidate not interested.
- Recommend-list audit metadata records `listId` (admin only).

## 6. Recruitment V2 — lifecycle and privacy (`lib/recruitment.ts`, `lib/recruitment-privacy.ts`, `lib/recruitment-actions.ts`)
- Four visible stages, derived (no stored stage column): MATCHING → DISCUSSION → OFFER → COMPLETED. Terminal outcomes win.
- COMPLETED = HIRED or CLOSED_WITHOUT_HIRE (rejection, explicit closure, job closed, withdrawn). Completed cases are archived: all permissions false, no grants.
- Identity disclosure is an **admin decision only** (no doctor consent). Three reversible admin permissions per case (`IdentityRelease`):
  - `doctorIdentityVisible` — hospital sees doctor identity (never contact details).
  - `hospitalIdentityVisible` — doctor sees hospital identity (never recruitment-officer contacts).
  - `communicationEnabled` — in-platform chat; requires both identities (DB CHECK). Conversation created on first enable, then paused, never closed.
- Permissions never change the stage or close a case. Revoking an identity disables chat and withdraws a pending offer (answered offers stay as history).
- With doctor identity visible on an OPEN case, the hospital may open the profile CV and CERTIFICATE / DATAFLOW documents only. Re-checked on every request; revocation or completion is immediate.
- Never sent to hospitals: personal phone, email, date of birth, address, national ID/passport, free-text bio, internal notes, candidate source.
- Offers: hospital makes/withdraws only when both identities are disclosed, case is open and passed first disclosure, no offer pending/answered. Communication not required. Only the candidate accepts/declines. Offer notes reject contact details (email, phone, link).
- Placement (hire) requires offer ACCEPTED. Admin `close-without-hire` needs a reason; the only action that terminates a case besides hire.
- Anonymous jobs: text that identifies the hospital or gives contacts blocks publication until fixed or admin-reviewed.
- Notifications are written without identities (`data.safe = true`); old ones shown neutral unless the identity is visible now.
- Every state change: one transaction, row lock or conditional update, audit row, clean business error (409 on races).
- Old consent routes return 410.
- Quantity-based "more candidates" requests (1–50 + note, one outstanding request per job, 24 h cooldown): table `CandidateRequest` (migration `20261128100000`, applied 2026-11-28). Progress = candidates forwarded after the request (`forwardedAt`), capped at the quantity; every forwarding source (applicant forward, direct recommend, Saved List, recommend-to-job) counts once per candidate. Old date-only requests stay without a quantity. If the table is missing, quantity/note requests are refused (503), never dropped.
- Hospital Completed archive: forwarded cases closed without hire show one neutral status (`CLOSED`), never who closed or why; candidates closed before forwarding never appear.

### Job Request Changes → resubmission (root causes fixed 2026-11-29)
- The admin dialog could not record the identity review the API requires, so a flagged job could never be approved from the UI. It now shows the matched fields (field + reason, never the text) and requires a review note.
- Resubmission re-validates the whole saved job (same required rules as creation), rejects invalid category/level/specialty, re-checks the latest text for identifying content, clears the old identity review (a stale "reviewed" mark never carries over), and writes `identityHits` + the previous review into the `JOB_RESUBMITTED` audit entry. The hospital response lists only the affected fields.
- Text lists: only a real list marker is stripped ("- ", "• ", "1. "); lines like "5 years experience" are no longer corrupted on every resubmit (that also made unchanged resubmits look like edits).

## 7. Hospital plans
- Starter / Professional / Enterprise with job limit enforced; admin activates/declines/cancels plan requests.
- **PENDING**: conflicts with homepage brief Phase 2 — client decision.

## 8. Content, countries, homepage
- Admin CMS: site content, hero slides (`HomeHeroSlide`), media library, country gallery (max 40 photos/country, captions EN/AR, credit/licence/source, every change audited). Removing a gallery photo keeps the file.
- Seeds are create-only: an admin's removal or edit is never undone.
- Homepage jobs show published jobs only, facility hidden.
- Motion respects reduced motion; content readable without JavaScript.
- **PENDING**: client review of seeded country text, photos/licences, specialty lists; Arabic guide text.

## 9. Admin dashboard
- Bilingual EN/AR (`src/i18n.ts`, `src/i18n-ar.ts` keyed by English; missing = English). DB data still English only.
- All admin routes behind the platform-admin guard; admin session cookie `ha_admin_session`.

## 10. Data integrity
- Audit log is append-only; test fixtures cannot be deleted (use `ZZ ... TEST` + `@example.invalid`).
- Never reset, overwrite or delete real data. Migrations need backup + explicit approval before the main DB.
