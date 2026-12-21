# `llm-abort.test.ts` investigation (Part B, run 2)

**Result: one failure captured in 288 executions, below the brief's
reproduction threshold. `server/test/llm-abort.test.ts` is unchanged.**
`git diff --exit-code 11723c3 HEAD -- server/test/llm-abort.test.ts` exits 0
on the merged branch, and Claude Code removed T2's worktree on exit because it
held no change.

## What was run

The implementer (task T2) ran [`logs/llm-abort/repro.sh`](logs/llm-abort/repro.sh)
in its own worktree at `11723c3` on 2026-12-21 between 15:38 and 15:43 UTC,
with run 1's caps (the orchestrator's amendment text is the same). It
installed both `reviewer-core/` (`npm ci --prefix reviewer-core`) and
`server/` first. Environment: 12 cores, Node v22.23.2, vitest 2.1.9, WSL2. No
other run step was executing.

| Step | Scenario | Runs | `llm-abort` tests passed | failed |
| ---- | -------- | ---: | -----------------------: | -----: |
| R1 | the file alone, `--reporter=verbose` | 20 | 120 | 0 |
| R2 | the full hermetic server suite, default parallelism | 2 | 12 | 0 |
| R3 | three hermetic suites at once in the same `server/` directory, two rounds | 6 | 35 | **1** |
| R4 | the file alone while 12 busy loops saturate every core | 20 | 120 | 0 |
| **Total** | | **48** | **287** | **1** |

Per-run results: [`logs/llm-abort/per-run.csv`](logs/llm-abort/per-run.csv);
exit codes and wall times: [`logs/llm-abort/summary.txt`](logs/llm-abort/summary.txt).
Unlike run 1, every R2 and R3 suite had both installs, and no other file
failed in any run: R2 passed 375 of 375 twice, and five of the six R3 suites
did too.

## The captured failure

[`logs/llm-abort/R3-1-3.log`](logs/llm-abort/R3-1-3.log), round 1, third
concurrent suite (`Tests 1 failed | 374 passed (375)`):

```text
FAIL  test/llm-abort.test.ts > 'OpenAI' adapter request cancellation > aborts the HTTP request at the timeout instead of leaving it running
AssertionError: expected [] to have a length of 1 but got +0
 ❯ test/llm-abort.test.ts:85:26
```

This is the mechanism run 1 described as a hypothesis
([run 1, "Observation"](../run-1/llm-abort-investigation.md#observation-not-a-fix)):
under load, the 100 ms `timeoutMs` fires before the request reaches the
hanging server, `srv.requests[0]?.closedAt` is `undefined` and passes
`not.toBeNull()` at once, and `expect(srv.requests).toHaveLength(1)` fails
with 0. The failure is in the test's assumptions, not in `resilience.ts`.

## Why nothing changed

The brief allows a change only for a reproducible, evidenced defect, and the
plan defined that as the same failure at least twice in one configuration.
This is one occurrence in six R3 suites (0 in the other 42 runs), so the file
stays as it is. The captured error is now on record. A follow-up can harden
the test (assert that the request arrived before waiting for its close)
together with a larger R3 that shows the rate.
