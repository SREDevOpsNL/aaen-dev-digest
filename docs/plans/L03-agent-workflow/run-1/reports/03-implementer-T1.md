**Change**
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/agent-ae47a41b731633d10/server/test/hw2-settlement-runbook.test.ts` is the only file changed.
  - `x3` now returns `{ code, out, stdout, stderr }` in both branches. `out` is unchanged.
  - New file-local `lifecycleReport(runs)` prints each lifecycle's label, `exit <code>`, a `--- stdout ---` block and a `--- stderr ---` block. An empty stream prints `(empty)`.
  - Each "12." test builds `report` from the unsorted `[a, b]`. The labels are `lifecycle A` / `lifecycle B` in the one-stack test and `X3` / `X4` in the different-stacks test.
  - `report` is the second argument of all four assertions in each test. Matchers, the sort, `STUB_AUTHORIZE_DELAY` and timeouts are untouched.

**Validation**
- HEAD was `11723c3108e7b8a390bffde9dbbe72e64b360eb1`. The cwd was `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/agent-ae47a41b731633d10`.
- `agent-browser --version` was not run, because this task did not require it.
- `cd reviewer-core && npm ci` exited 0, and `cd server && pnpm install --frozen-lockfile` exited 0. Both `node_modules` were missing.
- A4, codes variant:
  - The `sed` replacement gave `grep -c 'toEqual(\[1, 1\])'` = 2.
  - Both "12." tests failed with `expected [ +0, 1 ] to deeply equal [ 1, 1 ]`.
  - The report showed both labels (`lifecycle A` exit 1, `lifecycle B` exit 0, and `X3` / `X4` in the second test).
  - The exit-1 stdout contained `FAILED: another lifecycle holds …` and `lifecycle finished with status 1`.
  - The exit-0 stdout contained `lifecycle finished with status 0`.
  - Each report had a stderr block.
- A4, message variant (`'another lifecycle holds'` replaced by `'zzz never occurs'`):
  - Both tests failed with `expected 'next X3 capability: $0.01\nFAILED: an…' to contain 'zzz never occurs'`.
  - The report was attached to that message. It showed both exit codes, stdout and stderr blocks.
  - Result was `Tests 2 failed | 41 skipped (43)`.
- The scratch file is deleted. `git status --porcelain` now prints only ` M server/test/hw2-settlement-runbook.test.ts`.
- `pnpm typecheck` exited 0.
- `pnpm exec vitest run test/hw2-settlement-runbook.test.ts` ran three times (A5). Each run passed 43 of 43, with 0 failed and 0 skipped.
- `pnpm exec vitest run --exclude '**/*.it.test.ts'` passed 36 of 36 files and 375 of 375 tests, with 0 failed and 0 skipped. It exited 0 as far as I can tell, because the output shows no failures. I read the tail of the output rather than the exit code.
- No `*.it.test.ts` tests were run, because the task did not ask for them.

**Deviations**
- I did not save `a4-forced-codes.log` and `a4-forced-message.log`. The given SCRATCH path and `tee` into it were blocked by the sandbox permission prompt, and I would not write logs into the worktree. The excerpts above are from the console output instead.
- The typecheck first ran while the scratch test file was still on disk. After I removed it, I ran the typecheck again and it passed. The three A5 runs and the full run came after the removal.

**Blocked**
- None.

**Open questions**
- [TO CONFIRM] Should I save the two A4 logs to a path the sandbox allows, such as a named directory under the session scratchpad? The excerpts above may be enough.
