T1 is implemented in `server/test/hw2-settlement-runbook.test.ts`. The runbook file passes (43 tests), and the forced failure showed the new diagnostics. `pnpm --dir server typecheck` is blocked by missing `reviewer-core` dependencies.

## Change
- `$SCRATCH/repo/.claude/worktrees/agent-a420385df4d15c14d/server/test/hw2-settlement-runbook.test.ts`:
  - `x3()` now also returns `stdout`, `stderr` and `signal`. `out` is unchanged, so the other callers are unaffected.
  - A new `describeLifecycles()` formats both lifecycles in invocation order. Each one shows its exit code, the signal if any, a `--- stdout ---` section and a `--- stderr ---` section, with `(empty)` when there is nothing.
  - Both "12." tests pass that string as the message to all four `expect` calls. The subjects, matchers, expected values and the sort are untouched.

## Validation
- **`pnpm --dir server install --frozen-lockfile`:** exit 0. `server/node_modules` was missing.
- **`pnpm --dir server typecheck`:** exit 2, and none of the errors are in my file. They are in `../reviewer-core/src/llm/openrouter.ts` and `structured.ts`, plus `src/adapters/llm/anthropic.ts` and `openai.ts`. The cause is that `reviewer-core/node_modules` is missing, so `openai` and `zod` can't be resolved. The typecheck needs `npm --prefix reviewer-core ci`, and that command was denied, so I didn't try variants. Re-run it where `reviewer-core` is installed.
- **`pnpm --dir server exec vitest run test/hw2-settlement-runbook.test.ts`:** exit 0, 43 passed, 0 failed, 0 skipped. I ran it twice, before and after the forced-failure step. This is the preliminary A5 run.
- **A4 forced failure, following your decisions:**
  - I copied the test to the untracked `server/test/zz-forced-runbook.scratch.test.ts`, and one `sed` changed both `.toEqual([0, 1])` to `.toEqual([1, 1])`.
  - I ran it with `-t '12\. two concurrent' --reporter=verbose`, which exited 1 with 2 failed and 41 skipped.
  - Output is in `$SCRATCH/work/T1/a4-forced-codes.log`.
  - Both failures read `expected [ +0, 1 ] to deeply equal [ 1, 1 ]` and show both lifecycles.
  - I deleted the scratch file, and `git status --porcelain` then showed only ` M server/test/hw2-settlement-runbook.test.ts`.
  - Excerpt of the same-stack test. The different-stacks test has the same shape, with the winner and loser the other way round and the loser running on `hw2f-x3aaaa01`:
    ```
    lifecycle 1 (hw2f-x3aaaa01): exit code 0
    --- stdout ---
    next X3 capability: $0.01
    capability revoked ...
    --- stderr ---
    ...
    lifecycle 2 (hw2f-x3aaaa01): exit code 1
    --- stdout ---
    FAILED: another lifecycle holds .../authorization.lock (...): nothing was authorized
    --- stderr ---
    ...
    ```
- **`agent-browser --version`, `bash -n scripts/e2e.sh` and `verify-agent-instructions.mjs`:** not in T1's scope, so I did not run them.

## Deviations
- The lifecycle labels are the stack constants' values, for example `lifecycle 1 (hw2f-x3aaaa01)` and `lifecycle 2 (hw2f-x4bbbb02)`. They are not the literal "X3" and "X4". The ids identify the stack unambiguously.
- I ran the forced failure in-tree with a scratch copy, as you decided, instead of rebuilding the repository layout under the scratchpad as the plan text said.
- `server/node_modules` is now installed in this worktree. It is untracked and caused no tracked change.

## Blocked
- `npm --prefix reviewer-core ci` was denied. Because of it, the server typecheck cannot pass in this worktree, as described under Validation.

## Open questions
- **[TO CONFIRM]** Should the orchestrator run `npm --prefix reviewer-core ci` before the merged server typecheck? Without it, the typecheck fails on `reviewer-core` and `src/adapters/llm` regardless of this change.
