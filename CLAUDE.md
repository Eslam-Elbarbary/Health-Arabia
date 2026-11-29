# Health Arabia — engineering rules

Monorepo: `apps/api` (Express + Prisma + Postgres), `apps/dashboard` (admin, Vite/React), `apps/web` (Next.js public site + hospital/doctor dashboards).

## Session start
- Read only `docs/claude-handoff.md`. Start from its "Single next task".
- Business/privacy rules: `docs/business-rules.md` — grep the module you touch, do not read it whole.
- Task status + acceptance criteria: `docs/tasks.md` — grep the task you work on.
- Never read `docs/client-requirements-progress.md` or `docs/ux-audit.md` whole; grep for the section needed.
- Do not summarize old conversations.

# Token Efficiency

- Read only files directly relevant to the current task.
- Search with targeted keywords and paths.
- Read specific functions or line ranges instead of entire large files.
- Never scan the entire repository unless explicitly requested.
- Avoid generated files, node_modules, build output, large logs and lockfiles unless necessary.
- Do not repeatedly read unchanged files within the same task.
- Reuse existing implementations.
- Prefer targeted edits over full-file rewrites.
- Do not produce architecture proposals for straightforward implementation tasks.
- Avoid unnecessary subagents and parallel agents.
- Do not run broad audits unless explicitly requested.
- Avoid repeated browser walkthroughs.
- Limit screenshots and browser inspection to necessary verification.
- Keep terminal output concise.
- Do not repeat code or diffs in chat.
- Do not narrate routine tool calls.
- Ask only when blocked or when a sensitive decision is required.
- Keep progress updates short.
- Update task status and handoff once when the task ends.
- Final response: maximum 150 words, covering completed work, changed files, verification, blockers and next task.
- Never sacrifice security, authorization or data integrity to save tokens.
- Preserve existing restrictions on migrations, seeds, tests, builds and Git operations.

## Reading code
- Grep first, then Read with `offset`/`limit`. Never read a whole file over ~300 lines (use `headroom:peek` to outline).
- `git diff --stat` before `git diff <file>`; never a bare `git diff` on the whole tree.
- Ignore: `node_modules`, `.next`, `dist`, `apps/web/public/images`, `*.png`, lockfiles, applied migrations.
- Code graph at `graphify-out/` (code only): for "where / what calls / how connected" run `graphify query "<q>"`, `graphify explain "<node>"`, `graphify path "A" "B"` before grep.
- After big edits: `graphify update apps` then `mv apps/graphify-out graphify-out` (replace).

## Database, migrations, seeds (restricted)
- Never apply a migration to the main DB without explicit approval. Take a `pg_dump` backup first (`D:/eslam/backups/`), verify restore.
- `prisma migrate dev` is broken on the shadow DB (hospital_plans needs SAR): use `migrate diff` + `migrate deploy`.
- Schema changes: prepare the migration, test on a copy DB (`healtharabia_test` / scratch copy, API :4100, dashboard :5174), keep main API (:4000) working on the current schema.
- Seeds are create-only and idempotent; never overwrite admin edits. Never reset or delete real data.
- Audit log is append-only; test fixtures use `ZZ ... TEST` names and `@example.invalid` emails.

## Running things
- Pipe noisy commands: `| tail -20`. Typecheck/test output: failures only.
- Run only the test script for the area touched (e.g. `test-recruitment-v2.ts`, `scripts/e2e/<area>.cjs`), not all.
- Admin token for local tests: `scripts/e2e/admin-token.ts` (`--revoke <t>` after).
- Do not open screenshots unless a check failed or the user asked.
- No production builds while dev servers run. Dev ports: API 4000, web 3000, dashboard 5173.
- Dashboard RTL: re-run `node scripts/gen-dashboard-rtl.cjs` after dashboard CSS changes.

## Git
- Nothing committed since `18c1a1d`; commit only when the user asks. Branch first if asked to commit on `main`.
- Never commit `.env`, backups or private storage files.

## Security and privacy (non-negotiable)
- All hospital/doctor responses built from the allowlists in `apps/api/src/lib/recruitment-privacy.ts`.
- Every endpoint re-checks authorization; UI action hints are not authorization.
- Candidate source (applied vs database match) never leaves admin endpoints.
- Uploads validated from bytes (`validateRasterImage`); private documents audited on admin read.
- Full rules: `docs/business-rules.md`.

## Agents and workflows
- No subagents or Workflow for small tasks. Spawn one only for broad searches or truly parallel work, with a short, specific brief. Never "review everything".
- Use a cheaper model for routine edits/tests; strongest model for design and debugging.

## Working style
- One task per session. When done: update `docs/tasks.md` + `docs/claude-handoff.md` once, then `/clear`.
- Handoff under 60 lines (done, open, single next task). History goes to `docs/client-requirements-progress.md`.
- Use `/compact` past ~50% context.

## Voice
- Caveman mode ON: short, simple words, no fluff. Code and tool calls normal. User says "normal mode" to stop.
