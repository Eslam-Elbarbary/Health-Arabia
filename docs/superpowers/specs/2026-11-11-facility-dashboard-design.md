# Facility (hospital) dashboard redesign

Date: 2026-11-11. Status: approved in chat.

## Goal
Hospitals manage everything from one clear app: jobs, candidates, hiring, messages, profile, plan.
No filler (no big welcome, no "Last Added Jobs" cards, no duplicated profile info). English, like the site.

## Layout
App shell with a sidebar, no site header/footer.
- Top bar: page title, notifications bell (dropdown, mark read), account menu (sign out).
- Banner on every page while the account is PENDING (or CHANGES_REQUESTED / REJECTED) explaining what is locked.
- Mobile: sidebar collapses behind a menu button.

## Sections
1. **Overview** `/dashboard/facility`
   - 4 numbers: live jobs, new candidates waiting for you, hiring in progress, hired.
   - "Needs your action" list: new candidates per job (link), doctor consented / profile revealed, job needs changes or rejected.
   - Primary button "Post a job".
2. **Jobs** `/dashboard/facility/jobs`
   - Tabs: All, Live, In review, Needs changes, Closed. Table: title, status, candidates, published date. Row opens the job.
   - Job page `/jobs/[id]`: details, its candidates, actions Edit / Request more candidates (24 h cooldown) / Close.
   - `/jobs/new`: the existing job form from `request-medical-staff`, inside the shell. `/jobs/[id]/edit` kept.
3. **Candidates** `/dashboard/facility/candidates`
   - All forwarded candidates across jobs. Filter by job; tabs New, Selected, Hired.
   - Select one or more → "Request hire" (`POST /facility/hire-requests`).
   - After consent: "View profile" opens the revealed profile.
4. **Messages** `/dashboard/facility/messages`: three-party chats (hospital, admin, doctor) in one page.
5. **Hospital profile** `/dashboard/facility/profile`: profile view + change request (locked until APPROVED). Old `/profile/facility` redirects here.
6. **Plan** `/dashboard/facility/plan`: current plan, usage (jobs used / limit), upgrade request (existing `FacilityPlanPanel`).

## Build
- `app/dashboard/facility/layout.tsx` with `FacilityShell` (auth guard, sidebar, top bar, pending banner).
- One CSS module for the dashboard; site colours and font. Clean tables (row opens detail), tabs, clear empty states with the next action.
- Data from existing endpoints: `/facility/dashboard`, `/facility/jobs`, `/facility/jobs/:id`, `/facility/profile`, `/facility/hire-requests`, chat, plan.
  API change only if something is missing (e.g. a conversation list); then add a small read endpoint.
- Existing modals (revealed profile, chat) are reused.

## Test
`scripts/e2e/facility-dashboard.cjs` (Playwright): log in with a facility from the current data, visit every page, no console errors,
counts match the API, hire request sends, profile change request locked for a pending account.

## Out of scope
New features, Arabic for the website, admin dashboard changes.
