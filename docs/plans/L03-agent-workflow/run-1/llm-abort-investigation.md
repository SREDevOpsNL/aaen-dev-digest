# `llm-abort.test.ts` investigation (Part B, run 1)

**Result: not reproduced. `server/test/llm-abort.test.ts` is unchanged.**
`git diff --exit-code 11723c3 HEAD -- server/test/llm-abort.test.ts` exits 0.

## What was run

The implementer (task T2) ran the matrix in [`logs/llm-abort/repro.sh`](logs/llm-abort/repro.sh)
in its own worktree at `11723c3`, on 2026-12-21 between 10:20 and 10:27 UTC.
Environment ([`env.txt`](logs/llm-abort/env.txt)): 12 cores, Node v22.23.2,
vitest 2.1.9, WSL2, load average 0.12 at the start. No other run step was
executing.

| Step | Scenario | Runs | `llm-abort` tests passed | failed |
| ---- | -------- | ---: | -----------------------: | -----: |
| R1 | the file alone, `--reporter=verbose` | 20 | 120 | 0 |
| R2 | the full hermetic server suite, default parallelism | 2 | 12 | 0 |
| R3 | three hermetic suites at once in the same `server/` directory, two rounds | 6 | 36 | 0 |
| R4 | the file alone while 12 `node -e 'for(;;);'` busy loops saturate every core | 20 | 120 | 0 |
| **Total** | | **48** | **288** | **0** |

Per-run results: [`logs/llm-abort/per-run.csv`](logs/llm-abort/per-run.csv);
exit codes and wall times: [`logs/llm-abort/summary.txt`](logs/llm-abort/summary.txt).
The R2 and R3 logs themselves were not committed (about 0.5 MB); the per-run
table was extracted from them.

## Failures that were not `llm-abort`

Every R2 and R3 process exited 1 with the same 4 failures in other files:
`experiment-loopback.test.ts` (2), `hw2-authorize-guard.test.ts` (1) and
`test-database-isolation.test.ts` (1). Each of them spawns the real entrypoint
or `cli.ts` as a child process, and the captured error is:

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'openai' imported from
.../agent-ab6dbf3b74b02542b/reviewer-core/src/llm/structured.ts
```

The T2 worktree had `server/node_modules` but not `reviewer-core/node_modules`:
the implementer ran `pnpm install --frozen-lockfile` in `server/` and skipped
the plan's `npm ci` in `reviewer-core/`. In-process tests resolve
`@devdigest/reviewer-core` through the vitest alias and the `openai` package in
`server/node_modules`; a spawned `tsx` process resolves imports from
`reviewer-core/src`'s own directory and cannot find it. With both installs, the
same suite on the merged branch passes 375 of 375
([`logs/hermetic-merged.log`](logs/hermetic-merged.log)). These failures are an
incomplete install, not a defect, and they say nothing about `llm-abort`.

## Observation, not a fix

`server/test/llm-abort.test.ts:83-84`: if the 100 ms timeout fires before the
request reaches the hanging server, `srv.requests[0]?.closedAt` is `undefined`,
which passes `not.toBeNull()` at once, and the next line,
`expect(srv.requests).toHaveLength(1)`, fails with 0. That is one mechanism by
which the test could fail on a loaded machine. It did not happen in 288
executions here, including under full CPU saturation, and the original
parallel-run error text is not on record, so it stays a hypothesis. Under the
owner's rule, no change is made without a reproduction.

To try again: lower the core count (for example a CPU-limited container) and
capture the full assertion error the first time it fails.
