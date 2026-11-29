# Deployment instructions (Phase 08 review, Phase 09 fixes, 2026-11-28) — nothing executed

## API env (production)
NODE_ENV=production · DATABASE_URL · PORT · CORS_ORIGINS=<site>,<dashboard> (required; also CSRF allow-list)
PRIVATE_STORAGE_PATH=<absolute, outside checkout + apps/api> (API refuses to start otherwise)
TRUST_PROXY=1 · ADMIN_EMAIL + ADMIN_PASSWORD (12+ chars, not placeholder; first boot only, then remove)
SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, PUBLIC_SITE_URL, PUBLIC_DASHBOARD_URL (password reset mail)
LOG_LEVEL=info (JSON lines in production; LOG_FORMAT=json forces JSON elsewhere)
Cookies: HttpOnly, Secure in production, SameSite=lax → site, dashboard, API same-site behind HTTPS.
## Web env
NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_API_URL, NEXT_PUBLIC_DASHBOARD_URL, API_ORIGIN, API_URL. Dashboard: VITE_API_URL.
## Steps
1. Backup: `node scripts/ops/backup.mjs --out <dir>` (needs pg_dump/pg_restore; set PG_BIN if not on PATH). Rehearse restore into a scratch DB: `RESTORE_DATABASE_URL=… node scripts/ops/restore.mjs <backup-dir>`.
2. `prisma migrate deploy` (also adds `20261129200000_facility_officer_email`: hospital email becomes the login, officer email becomes a contact field; existing hospital logins are moved to the hospital email where it is unique, otherwise unchanged). Fresh DB works: `20261108090000_seed_sar_currency` runs before hospital_plans. Existing DB: applies as a no-op (`ON CONFLICT DO NOTHING`); `20261129100000_password_reset_tokens` adds the reset table.
3. Seeds (create-only): reference data, countries.
4. Build api/web/dashboard; start API; check `/api/health`, `/api/health/db`.
5. Login admin, change password. Run `scripts/check-private-storage.mjs`.
6. Test password reset end to end with a real mailbox. 7. Schedule backup.mjs daily (cron/Task Scheduler), ship copies off-host, test restore monthly.
8. Run `npx tsx scripts/review-job-identity.ts` (read-only) and fix flagged public jobs.

## Password reset
`POST /api/auth/password-reset/request {email}` (generic answer, 5/h per IP, 60 s per-user cooldown) and `/confirm {token,newPassword}` (10/15 min).
Token: 32 random bytes, only SHA-256 stored, 60 min, single use (atomic claim), newest link only; success revokes all sessions and writes AuditLog `PASSWORD_RESET_COMPLETED`. Deactivated/suspended/rejected accounts get no mail.
Link: `<PUBLIC_SITE_URL>/reset-password?token=…` (doctor/hospital) or `<PUBLIC_DASHBOARD_URL>/reset-password?token=…` (admin).

## Verified (Phase 09, isolated DBs, dropped afterwards)
- Fresh empty DB: all migrations apply; schema = `schema.prisma` (`migrate diff` empty). Clone of main (restored from backup.mjs dump): the 2 new migrations apply; diff empty.
- Backup/restore: PostgreSQL 18 at `C:\Program Files\PostgreSQL\18\bin` (set `PG_BIN`). `backup.mjs` wrote `D:\eslam\backups\backup-20261128T143256Z`; `restore.mjs` restored it to a scratch DB (21 users).
- Password reset: `apps/api/test-password-reset.ts` 15/15 (local SMTP sink: generic answers, hash-only storage, cooldown, expiry, single use under concurrency, sessions revoked, audit row, suspended gets no mail). Run on an isolated API only (users cannot be deleted; it reuses one `zz-reset-test@example.invalid` user).
- Logging: JSON lines in production, request id, no bodies/queries/emails/tokens.
- `test-recruitment-v2.ts` 65/65 on the clone. Web `/forgot-password`, `/reset-password` render; dashboard `/forgot-password`, `/reset-password` typecheck (not browser-tested).
- Two leaking dev jobs corrected (hospital name → "A leading private hospital/medical centre"); `review-job-identity.ts` flags 0.

## Remaining blockers
- R1 (done 2026-11-28) Main DB backed up (`backup-20261128T144001Z`, restore verified) and both migrations applied; 21 users kept.
- R2 SMTP provider + credentials pending (real mailbox + STARTTLS test at deployment). Browser test done with isolated SMTP: `scripts/e2e/password-reset-ui.cjs` 15/15 (web + admin).
- R3 No log shipping/alerting; schedule backup.mjs and off-host copies.
- R4 Request body limit 25mb on all routes. T-07 client review, T-11 production values.
