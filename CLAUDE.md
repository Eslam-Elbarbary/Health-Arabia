# Token-saving rules (read first)

## Session start
- Read only `docs/claude-handoff.md`. Never read `docs/client-requirements-progress.md` (45KB) or `docs/ux-audit.md` whole; grep them for the section you need.
- Do not summarize old conversations. Start from the handoff's "Single next task".

## Reading code
- Grep first, then Read with `offset`/`limit`. Never read a whole file over ~300 lines (use the `headroom:peek` skill to outline big files).
- Use `git diff --stat` before `git diff <file>`; never run a bare `git diff` on the whole tree.
- Ignore: `node_modules`, `.next`, `dist`, `apps/web/public/images`, `*.png`, lockfiles, migrations already applied.
- Do not re-read a file you just edited.

## Running things
- Pipe noisy commands: `| tail -20`. Typecheck/test output: show only failures.
- Run only the test script for the area touched (`p8-web.cjs`, `forkb-test.cjs`, ...), not all of them.
- Do not open screenshots unless a check failed or the user asked; the PASS/FAIL output is enough.
- Do not start production builds while dev servers run.

## Agents and workflows
- No subagents or Workflow for small tasks. Spawn one only for broad searches or truly parallel work, with a short, specific brief.
- Never ask a subagent to "review everything".

## Working style
- One task per session. When the task is done, update the handoff (10-15 lines max) and start a fresh session (`/clear`).
- Answers short: result, what failed, next step. No re-explaining the plan or listing options not chosen.
- Use `/compact` when the context passes ~50%.
- Use a cheaper model (Sonnet/Haiku) for routine edits and tests; keep the strongest model for design and debugging.

## Handoff file
- Keep `docs/claude-handoff.md` under 60 lines: done, open, single next task. Move history to the progress doc.

## Code questions
- Graph at `graphify-out/` (code only). For "where/what calls/how connected" run `graphify query "<q>"`, `graphify explain "<node>"`, `graphify path "A" "B"` before grep.
- After big edits: `graphify update apps` then `mv apps/graphify-out graphify-out` (replace).

## Voice
- Caveman mode ON: short, simple words, no fluff. Code and tool calls normal. User says "normal mode" to stop.
