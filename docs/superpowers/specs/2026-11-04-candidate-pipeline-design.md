# Candidate pipeline: platform-screened applications and platform recommendations

Date: 2026-11-04. Status: approved in chat, awaiting written-spec review.

## Goal

The platform sits between healthcare professionals and hospitals. A hospital sees only the candidates the platform sends it, whether the professional applied or the platform recommended them from its database. The hospital picks some of them and sends a hire request; the platform coordinates from there.

## Decisions (from the client)

1. Recommended professionals reach the hospital anonymously, exactly like applicants. Their consent is asked only when the hospital selects them (existing identity-release flow).
2. The professional sees simple statuses only and never learns where a request stopped.
3. The hospital selects; unselected candidates stay until the job closes, then become "not selected". The hospital can ask for more candidates. No per-candidate reject button.
4. The admin gets an automatic suggestions list per job, plus manual add from the Healthcare Database.
5. Data model: a new `JobCandidate` table (approach 2), not extra columns on `Application`.

## Current state (before this change)

- `Application` rows are visible to the hospital as soon as they are created (anonymous fields only).
- `HireRequestItem.applicationId` links a hire request to an application. `IdentityRelease` and `Conversation` hang off the item.
- No way to attach a professional who did not apply to a job.

## Data model

### New enums

```prisma
enum CandidateSource { APPLIED RECOMMENDED }

enum CandidateStatus {
  PLATFORM_REVIEW // applied, waiting for the admin
  FORWARDED       // visible to the hospital
  SELECTED        // in an open hire-request item
  HIRED
  NOT_SELECTED    // admin rejected, job closed, or hire item ended without hire
  WITHDRAWN       // professional withdrew
}
```

`NotificationType` gains `CANDIDATES_FORWARDED` (to hospital) and `MORE_CANDIDATES_REQUESTED` (to admins).

### New model `JobCandidate`

| Field | Notes |
|---|---|
| `id` | uuid v7 |
| `jobId`, `facilityId` | composite FK to `Job(id, facilityId)` so a candidate always belongs to the job's hospital |
| `doctorId` | FK `DoctorProfile` |
| `source` | `CandidateSource` |
| `applicationId` | nullable, unique, FK `Application`; set only when `source = APPLIED` |
| `candidateCode` | unique, `nanoid(10)`; for migrated rows copy the application's code so hospitals keep seeing the same code |
| `anonymousJobTitle`, `anonymousSpecialtyId`, `anonymousYearsOfExperience` | snapshot; from the application for APPLIED, from the profile for RECOMMENDED |
| `status` | `CandidateStatus` |
| `recommendedById` | admin, RECOMMENDED only |
| `forwardedAt`, `forwardedById` | set when the hospital can first see the row |
| `decidedAt`, `decidedById`, `decisionNote` | admin rejection; note is internal, never shown to hospital or professional |
| `closedAt` | set on HIRED, NOT_SELECTED, WITHDRAWN |
| `createdAt`, `updatedAt` | |

Constraints: `@@unique([jobId, doctorId])`, `@@unique([id, jobId])`, indexes on `(jobId, status)`, `(facilityId, status)`, `doctorId`.

### Changes to existing models

- `Application`: stays the professional's submission (form snapshot, CV, documents). Gains a back-relation to `JobCandidate`. The hospital no longer reads it. Its `status` column is no longer the source of truth; the professional's status is derived from `JobCandidate` (see below). Withdrawal still sets `withdrawnAt` and moves the candidate to `WITHDRAWN`.
- `HireRequestItem`: `applicationId` is replaced by `jobCandidateId` with composite FK `(jobCandidateId, jobId)` → `JobCandidate(id, jobId)`. The partial unique index "one open item per application" becomes "one open item per candidate".
- `Job`: `moreCandidatesRequestedAt DateTime?`.
- `IdentityRelease`, `Conversation`: unchanged (they hang off the item).

### Status transitions

```
PLATFORM_REVIEW → FORWARDED | NOT_SELECTED | WITHDRAWN
FORWARDED       → SELECTED | NOT_SELECTED | WITHDRAWN
SELECTED        → HIRED | NOT_SELECTED | WITHDRAWN | FORWARDED (hire item cancelled while job still open)
```

RECOMMENDED rows are created directly in `FORWARDED`. Any other transition returns `409 INVALID_TRANSITION`. Hire-item outcomes drive candidate status: item HIRED → HIRED; item REJECTED/WITHDRAWN → NOT_SELECTED (or WITHDRAWN); item CANCELLED → FORWARDED if the job is still PUBLISHED, else NOT_SELECTED.

### Status the professional sees (derived, not stored)

| Candidate status | Professional sees |
|---|---|
| PLATFORM_REVIEW, FORWARDED | Under review |
| SELECTED | Your consent is needed (while the identity release waits for consent), otherwise Under review |
| HIRED | Hired |
| NOT_SELECTED | Not selected |
| WITHDRAWN | Withdrawn |

RECOMMENDED candidates do not appear in the professional's applications list until they reach SELECTED.

## Flow

1. **Professional applies** (`POST /doctor/jobs/:id/apply`): creates `Application` + `ApplicationSubmission` as today, plus `JobCandidate(source APPLIED, status PLATFORM_REVIEW)` in the same transaction. Admins get an `APPLICATION_UPDATE` notification.
2. **Admin screens** applicants: forward (→ FORWARDED, sets `forwardedAt/By`) or reject (→ NOT_SELECTED with internal note). Bulk forward allowed. Hospital gets one `CANDIDATES_FORWARDED` notification per batch.
3. **Admin recommends** from suggestions or the Healthcare Database: creates `JobCandidate(source RECOMMENDED, status FORWARDED)`. Allowed only for APPROVED, available professionals and PUBLISHED jobs.
4. **Hospital selects** FORWARDED candidates and submits a hire request (`POST /facility/hire-requests`, now taking `candidateIds`). Selected candidates → SELECTED. Admins notified. Unselected stay FORWARDED.
5. **Hospital asks for more**: sets `Job.moreCandidatesRequestedAt`, notifies admins. Once per 24 h per job, otherwise `429`.
6. **After the hire request**: existing coordination, consent, identity release and chat, unchanged. For a RECOMMENDED candidate the consent request is the first time the professional sees the job, so the consent screen must show the job's details.
7. **Job closes** (any path that sets `Job.status = CLOSED`): all PLATFORM_REVIEW and FORWARDED candidates → NOT_SELECTED. Professionals get an `APPLICATION_UPDATE` notification.

## Suggestions ranking (admin)

Candidates: professionals with an APPROVED account, `isAvailable = true`, not already a candidate on the job. Order by:
1. `primarySpecialtyId` equals the job's specialty, then match in `additionalSpecialties`;
2. `yearsOfExperience >= job.minYearsExperience` (unknown experience ranks last);
3. job's country in `preferredCountries`;
4. most recently updated profile.

Exclude professionals with no specialty match at all. Paginated, 20 per page. Plain Prisma queries; no search engine.

## API

Admin (dashboard API, admin role):
- `GET /admin/jobs/:id/candidates?status=` — all candidates on a job, with professional names (admins see identities).
- `GET /admin/jobs/:id/candidate-suggestions?page=`
- `POST /admin/jobs/:id/candidates/recommend` `{ doctorIds[] }`
- `POST /admin/candidates/forward` `{ candidateIds[] }`
- `POST /admin/candidates/:id/reject` `{ note? }`
- The existing `/applications` queue lists candidates in PLATFORM_REVIEW across all jobs with the same two actions.

Hospital:
- Facility dashboard and job detail return FORWARDED, SELECTED and HIRED candidates only (anonymous fields, no `source`).
- `POST /facility/hire-requests` takes `candidateIds` instead of `applicationIds`.
- `POST /facility/jobs/:id/request-more-candidates`
- `GET /facility/candidates/:candidateId/revealed-profile` replaces the `applicationId` route.

Professional:
- Dashboard applications list and consent requests use the derived status above.

Every admin action writes an `AuditLog` entry.

## Screens

- **Dashboard, job detail** (`/jobs/:id`): new "Candidates" tab with three sections: Applicants (PLATFORM_REVIEW, forward/reject, bulk select), Suggestions (ranked list, "Recommend and send"), With hospital (FORWARDED/SELECTED/HIRED/NOT_SELECTED with status chips). Shows a banner when `moreCandidatesRequestedAt` is within the last 7 days.
- **Dashboard, Doctor Applications** (`/applications`): becomes the cross-job screening queue (PLATFORM_REVIEW).
- **Dashboard, Healthcare Database profile** (`/healthcare-database/:id`): "Recommend for a job" button with a picker of PUBLISHED jobs.
- **Web, facility dashboard**: candidate list per job shows only what the hospital may see; "Request more candidates" button with the 24 h cooldown shown.
- **Web, professional dashboard**: simple statuses; consent card shows job details.

## Security rules

- Hospital endpoints filter on `facilityId` from the session and `status IN (FORWARDED, SELECTED, HIRED)`. Anything else returns `404`.
- No hospital response contains `source`, `applicationId`, `doctorId`, names, contact data or files before an APPROVED identity release with GRANTED consent.
- Duplicate candidate → `409 ALREADY_CANDIDATE`; recommending an unapproved/unavailable professional or to a non-PUBLISHED job → `409`.
- `decisionNote` is admin-only.

## Migration

One migration, in a transaction:
1. Create enums, `JobCandidate`, `Job.moreCandidatesRequestedAt`.
2. Insert one `JobCandidate` per existing `Application` (`source APPLIED`, same `candidateCode`, anonymous fields copied, `forwardedAt = submittedAt`). Status map: SUBMITTED/UNDER_REVIEW → FORWARDED (hospitals already saw them), HIRE_REQUESTED → SELECTED, HIRED → HIRED, NOT_SELECTED → NOT_SELECTED, WITHDRAWN → WITHDRAWN.
3. Add `HireRequestItem.jobCandidateId`, fill it from `applicationId`, make it NOT NULL, swap FKs and the partial unique index, drop `applicationId`.
4. Check: candidate count = application count; every item has a candidate. Abort otherwise.

`candidateCode` on `Application` stays (old notifications reference it).

## Testing

- API script (`p9-api-test.ts`): apply → PLATFORM_REVIEW, hidden from hospital; forward → visible; reject → hidden, professional sees Not selected; recommend → visible, hidden from the professional; hire request with candidateIds → SELECTED; item outcomes drive candidate status; job close sweeps; request-more 24 h `429`; every `409`/`404` rule above; no forbidden field in any hospital response.
- Migration check on a copy of the dev database: counts match, old hire requests still open and readable.
- Dashboard script (`p9-admin.cjs`): Candidates tab sections and actions, `/applications` queue, Recommend from profile; 1440/768/390.
- Web script (`p9-web.cjs`): hospital sees only forwarded candidates, request-more button, professional statuses and consent card.

## Out of scope

- Hospital rejecting a single candidate with a reason.
- Professional opting in before being recommended.
- Scoring or AI matching beyond the ranking above.
- Changes to identity release, chat or plans.
