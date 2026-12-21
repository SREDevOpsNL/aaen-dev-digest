I made no change. The investigation did not meet the defect threshold: `llm-abort` failed once in 50 runs, and the rule needs the same failure at least twice in one configuration. The one failure looks like a real weakness in the test, though.

**Change**
- None. `server/test/llm-abort.test.ts` is untouched.
- Scratch files only: the script is `$SCRATCH/repro.sh`, and the logs are `$SCRATCH/R*.log` plus `$SCRATCH/summary.txt`.
- `$SCRATCH` is `$SCRATCH/work/T2`.

**Validation**
- HEAD was 11723c3108e7b8a390bffde9dbbe72e64b360eb1. The worktree is `$SCRATCH/repo/.claude/worktrees/agent-a7e9668cd0131707e`.
- Installs: `npm ci --prefix reviewer-core` and `pnpm --dir server install --frozen-lockfile` both exited 0.
- Environment: vitest 2.1.9, node v22.23.2, nproc 12.
- The vitest config does not set `pool` or `isolate`, so the 2.1.9 default of `forks` with isolation applies. I read that from the version and the config, not from a resolved-config dump. A `process.env` change at `:77` therefore cannot leak across files.
- `bash $SCRATCH/repro.sh` exited 0. It ran this matrix:

| Scenario | Runs | Result |
|---|---|---|
| R1: `llm-abort.test.ts` alone | 20 | 20 passed, 0 failed; 6/6 tests each; 2–3 s per run (two runs showed 0 s) |
| R2: hermetic suite, default parallelism | 2 | 2 passed; 36 files and 375/375 tests; 14–16 s |
| R3: 2 rounds of 3 concurrent hermetic suites | 6 | 5 passed, 1 failed; 35–37 s per run |
| R4: `llm-abort.test.ts` alone under 12 busy loops | 20 | 20 passed, 0 failed; 3–7 s per run |

- No test was skipped in any run.
- Failure in R3 (log `R3-1-3.log`, round 1, third concurrent suite; no other test in any run failed):
  - Test: `test/llm-abort.test.ts > 'OpenAI' adapter request cancellation > aborts the HTTP request at the timeout instead of leaving it running`.
  - Totals: `Test Files 1 failed | 35 passed (36)`, `Tests 1 failed | 374 passed (375)`, duration 37.66 s. The reporter showed no per-test time for the failure.
  - Error and location, verbatim:
    ```
    AssertionError: expected [] to have a length of 1 but got +0
     ❯ test/llm-abort.test.ts:85:26
         85|     expect(srv.requests).toHaveLength(1);
    ```
- The Anthropic variant and the caller-abort tests passed in that same run. The other five concurrent suites in R3 passed.
- The 12 s run counts are below the plan's R3 and R4 numbers because the orchestrator's amendments replaced them.
- `agent-browser --version` was not needed here, so I did not run it.

**Deviations**
- I followed the orchestrator amendments (R1–R4), not the original matrix. I ran no pool or oversubscription variants and no llm-abort-beside-suites round.
- I used `set -f` in the script so the `**/*.it.test.ts` exclude glob stays literal.

**Blocked**
- Nothing.

**Open questions**
- [TO CONFIRM] What the R3 failure means. On the failing run, `srv.requests` was still empty after the 100 ms `timeoutMs` expired and `TimeoutError` had been thrown, so the HTTP request had not reached the loopback server. The line-84 `vi.waitFor` passed anyway, because `requests[0]?.closedAt` is `undefined` and `.not.toBeNull()` accepts `undefined`. Line 85 then failed. This points at the test (a 100 ms timeout racing connection setup under CPU load, plus a vacuous `waitFor`), not at `resilience.ts`. It is a single occurrence, so under the stated rule I did not edit.
- [TO CONFIRM] Whether to harden the test anyway, for example by asserting `requests[0]` exists before `waitFor`. It would cost one more reproduction cycle.
- [TO CONFIRM] Whether to run a larger R3 (more rounds) to see if the failure repeats. Failure rate so far is 1 in 6 concurrent-suite runs and 0 in 42 other runs.
