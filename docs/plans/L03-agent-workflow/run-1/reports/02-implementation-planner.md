The dev-digest.

# Implementation plan: L03 harness run 1 (issue #78), brief `docs/plans/L03-agent-workflow/TASK-BRIEF.md`, base `11723c3`

**Curated files read**
- `AGENTS.md`: validation routing; `**/src/vendor/**`, lockfiles and migrations are off limits; `scripts/verify-agent-instructions.mjs` enforces the `CLAUDE.md` symlinks.
- `server/AGENTS.md`: the hermetic subset is `pnpm exec vitest run --exclude '**/*.it.test.ts'`, and `test/setup/isolate-database.ts` removes key variables before every test file.
- `e2e/AGENTS.md`: npm, not pnpm. Its install command is at line 16.
- `.claude/agents/README.md`: implementer worktrees are created from the default branch. Bash agents start without Grep and Glob.
- `LEARNINGS.md` (root):
  - (2026-10-13) Run `npm ci` in `reviewer-core/` before `server` `pnpm typecheck` in a fresh worktree.
  - (2026-10-20) `bash -n` does not prove that a runbook works. The runbook test runs the guide's blocks verbatim.
  - (2026-10-20) After a merge, re-read every `path:line` citation against the merged tree.
- `INSIGHTS.md` (root), 2026-10-24: "The global lock covers only the X3 block… a hand-run `cli.ts authorize` bypass[es] it". This is still true for `authorization.lock`, and C2 must keep saying so.
- `server/LEARNINGS.md`:
  - (2026-10-24 and the 2026-12-20 correction) The exemption scope must include "routes with their own limit keep it" (`server/test/experiment-rate-limit.test.ts`).
  - (2026-10-23) The shared-lock reasoning behind test 12.
  - (WSL clock entries) They do not apply to `llm-abort`, which uses only `performance.now` and timers.
- `server/INSIGHTS.md`: nothing relevant.
- `e2e/LEARNINGS.md`, 2026-12-20: CI pins 0.45.1 on purpose, and upgrades happen only after a full hermetic run. The runner now prints the last non-warning stderr line. This makes `e2e/docs/agent-browser-usage.md` step 1 stale too (see open questions).
- `e2e/INSIGHTS.md`: nothing relevant.
- `docs/ai-context/01_PRODUCT_BOUNDARY.md:43`: HW2 experiments are Scaffolded. No capability changes status in this brief, so the boundary needs no update.

## 1. Context

The brief has three independent parts. None of them changes production behaviour.

- **Part A.** The two "12." tests in `server/test/hw2-settlement-runbook.test.ts` failed in CI and printed only `[1,1]`. Their failure messages must carry each lifecycle's exit code, stdout and stderr. What the tests assert must not change. This is proven by a forced failure that is never committed, plus a green run of the real tests.
- **Part B.** Try, within a fixed time budget, to reproduce the `llm-abort.test.ts` failure seen when several suites ran in parallel. Record what was run. Change the file only if a defect is reproduced and evidenced.
- **Part C.** Correct three documentation drifts against current source:
  1. the operator guide's claim about a hand-run `authorize`;
  2. the undocumented experiment-mode loopback rate-limit exemption;
  3. the unpinned agent-browser install commands.

## 2. Existing code to reuse

- **`x3` helper** (`server/test/hw2-settlement-runbook.test.ts:149-157`). It already has `stdout` and `stderr` separately (`:151`, `:154`) but merges them into `out`. Extend its return value; do not replace it.
- **`run = promisify(execFile)`** (`hw2-settlement-runbook.test.ts:22`). A rejected call carries `code`, `stdout` and `stderr`.
- **The two test-12 cases** (`hw2-settlement-runbook.test.ts:419-429` and `:431-443`). Their sorted codes and four assertions are the A3 baseline.
- **Guide block extraction** (`hw2-settlement-runbook.test.ts:25-36`). The test parses the guide's ```` ```bash ```` fences and requires each marker to appear exactly once (`block()`, `:27-31`). So the guide edit must not touch or add any bash fence.
- **Guard source for C1** (`server/src/experiments/hw2/cli.ts`):
  - `writeExclusive` (`:77-84`): `'wx'`, `0o600`.
  - `writeCapability` (`:114-133`): `authorize.lock` at `hw2-experiments/authorize.lock` (`:122`). A leftover lock is refused, not stolen (`:126`). The lock is released in `finally` (`:130-132`).
  - `writeCapabilityLocked` (`:135-164`): refuses another stack's live capability (`:136-137`). A symlink or an existing `capability.json` or `capability.token` is refused (`:155`, `:161`).
  - `case 'authorize'` (`:528-534`).
  - All four authorize paths the guide names run `cli.ts authorize`: guide `:234`, `:828`, `:1130`, and by hand.
- **Guard tests**: `server/test/hw2-authorize-guard.test.ts:27-96`.
- **The X3 lock**: `authorization.lock`, taken by `mkdir` only in the guide's X3 block (guide `:1036-1041`).
- **Rate limit for C3 and C4** (`server/src/app.ts`):
  - `LOOPBACK` (`:42`) and `loopbackOnGlobalLimit` (`:51-53`);
  - registration (`:118-124`); experiment mode means `config.experiment` is non-null (`server/src/platform/config.ts:73`, built from `DEVDIGEST_EXPERIMENT_*`);
  - routes with their own limit, e.g. `server/src/modules/experiments/routes.ts:60` (10/min).
- **CI pin**: `.github/workflows/e2e-web.yml:120` (`npm i -g agent-browser@0.45.1`).

## 3. Changes

There are four implementer tasks with disjoint file sets. T1, T3 and T4 can run in parallel. T2 is also independent of the others' files, but schedule it to start after T1, T3 and T4 finish their validation (see Risks): its load runs would distort their timings, and theirs would contaminate its evidence.

### T1: Runbook test diagnostics (Part A). Rows A1, A2, A3, A4, A5; contributes to D1 and D3.

- **Files (only this one):** `server/test/hw2-settlement-runbook.test.ts`
- **Behaviour:**
  1. Make `x3` return `{ code, out, stdout, stderr }` in both branches. Keep `out` byte-identical to today (`${stdout}${stderr}`), because every other test reads `out`.
  2. Add one file-local helper, for example `lifecycleReport(runs: { label: string; code: number; stdout: string; stderr: string }[]): string`. For each lifecycle it renders:
     - its label;
     - `exit <code>`;
     - a `--- stdout ---` block;
     - a `--- stderr ---` block.
     An empty stream must print an explicit `(empty)`, so it is visibly captured.
  3. In each of the two "12." tests:
     - build the report from the **unsorted** `[a, b]`, so labels follow launch order;
     - the one-stack test labels `lifecycle A` and `lifecycle B`; the different-stacks test labels by stack id (`X3` and `X4`);
     - pass the report as the second argument (`expect(value, message)`) of each of the four assertions: the codes `toEqual([0, 1])`, `toContain('another lifecycle holds')`, `toHaveLength(1)` on the pnpm log, and `toBe(false)` on the lock.
  4. Do not change matchers, expected values, the sort, `STUB_AUTHORIZE_DELAY`, timeouts, or any other test.
- **Skills:** `typescript-expert`.
- **Forced-failure proof (A4), with nothing committed:**
  1. In the T1 worktree, `cd server`. Run `cp test/hw2-settlement-runbook.test.ts test/zz-forced-runbook.scratch.test.ts`.
  2. Run `sed -i 's/toEqual(\[0, 1\])/toEqual([1, 1])/' test/zz-forced-runbook.scratch.test.ts`. Then `grep -c 'toEqual(\[1, 1\])'` must print `2`. If it does not, stop and report.
  3. Run `pnpm exec vitest run test/zz-forced-runbook.scratch.test.ts -t '12\. two concurrent' --reporter=verbose 2>&1 | tee <scratchpad>/a4-forced-codes.log`. Expect both "12." tests to fail. Each failure must show both labels, `exit 0` and `exit 1`, a stdout containing `lifecycle finished with status` and `another lifecycle holds`, and a stderr block.
  4. Second variant, to show the message reaches a later assertion: in a fresh copy, replace `'another lifecycle holds'` with a string that never occurs. Run as in step 3 into `a4-forced-message.log`.
  5. `rm test/zz-forced-runbook.scratch.test.ts`. Then `git status --porcelain` must list only `M server/test/hw2-settlement-runbook.test.ts`. Include both logs and that status output in the report.
  6. Do all of this **before** the full validation: `*.scratch.test.ts` matches vitest's `include`.
- **Validation (in order):**
  1. `cd reviewer-core && npm ci`, then in `server`, `pnpm install --frozen-lockfile` if `node_modules` is missing.
  2. `cd server && pnpm typecheck`.
  3. `pnpm exec vitest run test/hw2-settlement-runbook.test.ts`, three times. This is the A5 evidence. Report pass counts.
  4. `pnpm exec vitest run --exclude '**/*.it.test.ts'`. Report pass, fail and skip counts.

### T2: `llm-abort.test.ts` investigation (Part B). Rows B1, B2.

- **Files:** `server/test/llm-abort.test.ts`, **conditionally only**. The default outcome is no change. Logs go to the scratchpad and are returned in the report. The orchestrator writes the run evidence.
- **Skills:** none required. Read `typescript-expert` only if a fix is made.
- **Setup:** the same installs as T1. Record `nproc`, `node -v`, `pnpm exec vitest --version`, `uptime`, `git rev-parse HEAD`, and `ps -eo pid,args | grep -c '[v]itest'`, so that other concurrent runs are visible.
- **Paid-call safety:** the file points `OPENAI_BASE_URL` and `ANTHROPIC_BASE_URL` at a loopback `hangingServer` with the key `'test-key'` (`llm-abort.test.ts:64-65`, `:77`), and the setup file removes real key variables. Run nothing else that reaches a provider.
- **Reproduction matrix.** Hard cap: 45 minutes wall clock in total. Use `--reporter=verbose`, `tee` each run to its own log, and record the exit code of every run.

| Step | Scenario | Command shape | Repeats |
| ---- | -------- | ------------- | ------- |
| R1 | The file alone | `pnpm exec vitest run test/llm-abort.test.ts` in a `for` loop | 30 |
| R2 | The full hermetic suite, default parallelism | `pnpm exec vitest run --exclude '**/*.it.test.ts'` | 3 (time the first; reduce if over 5 min) |
| R3 | Several suites in parallel (the reported condition) | 3 concurrent hermetic-suite processes in the same `server/` dir (`( … ) & ( … ) & ( … ) & wait`), each with `--reporter=json --outputFile=<scratch>/r3-<round>-<k>.json` | 2 rounds |
| R4 | CPU saturation | `nproc` busy loops (`timeout 600 node -e 'for(;;);' &`, killed by a `trap … EXIT`), then the file alone in a loop | 30 |
| R5 (optional, only if Docker is up and time remains) | Hermetic and DB-backed suites concurrently | one hermetic run plus `pnpm exec vitest run .it.test` | 1 |

- **Stopping rule:** at the first `llm-abort` failure, save the complete assertion error and stack trace. Then run the same scenario twice more to estimate the rate.
- **Hypotheses**, to direct the capture only; do not conclude without evidence:
  - **H1.** Under load, the 100 ms `timeoutMs` (`:83`) fires before the request reaches the server. `requests[0]?.closedAt` is then `undefined`, which passes `not.toBeNull()` vacuously, and `toHaveLength(1)` fails with 0.
  - **H2.** The default 1000 ms `vi.waitFor` at `:84` or `:95` expires before the close is observed.
  - **H3.** The `waitFor` at `:92` (request arrival) expires.
  - **H4.** Concurrent vitest processes in one directory interfere through a shared cache. That is an infrastructure cause, not a defect in this file.
- **What counts as a reproduced defect:** the same assertion fails in at least two runs of one scenario, the error is captured, and the cause is in this file, not EMFILE, ENOSPC or cache errors.
- **Allowed fixes:**
  - For H2 or H3 only: an explicit `{ timeout }` on exactly the failing `vi.waitFor`.
  - Anything else, including H1: no edit. Report it as **Blocked** with the evidence, for an owner decision.
- **If the file is changed:**
  1. Rerun the reproducing scenario the same number of times. It must show 0 failures.
  2. Run `pnpm typecheck` and the hermetic suite.
- **If it is not changed:** `git diff --exit-code server/test/llm-abort.test.ts` must exit 0.
- **Report:** every command, its repeat count, pass and fail counts, wall time, and what else was running.

### T3: Server-side and HW2 documentation (Part C.1 and C.2). Rows C1, C2, C3, C4; contributes to D2.

- **Files:**
  - `docs/plans/HW2-experiment-operator-guide.md`
  - `server/docs/architecture.md`
  - `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`
- **Behaviour:**
  1. **Guide.** Rewrite only the "What the lock does not cover" bullet (`:1023-1030`). Prose only: no bash fence may be edited or added. It must state:
     - Only this block takes `authorization.lock`. The four listed `authorize` paths do not take it. Keep the list.
     - Each of the four runs `cli.ts authorize`, which itself:
       - writes `capability.json` and `capability.token` exclusively with mode 0600, so it never replaces an existing file and refuses a symlink at either path;
       - refuses while another stack's directory holds a `capability.json`;
       - holds `~/.devdigest/hw2-experiments/authorize.lock` for the duration of that one command, and refuses a leftover lock rather than stealing it.
     - Without overstating: `authorize.lock` is a different lock. It does not run the cross-stack envelope check, and it is not held across the lifecycle. Keep "Never run any of them while an X3 lifecycle may be running."
     - Cite `writeCapability` by name, not by line.
  2. **`server/docs/architecture.md`, boot step 5 (`:22-24`).** Next to the 120/min limit, add the exemption:
     - it applies only in experiment mode (`config.experiment`, from the `DEVDIGEST_EXPERIMENT_*` variables);
     - only for loopback clients (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`);
     - only on routes with no `config.rateLimit` of their own;
     - route-level limits still apply, for example `POST /experiments/runs` at 10/min;
     - see `loopbackOnGlobalLimit`.
     Also correct this sentence's stale `src/app.ts:89-96` to the current registration lines, re-read on the merged tree.
  3. **Overview, security list (`:534`).** Extend the global-limit bullet with the same scope in one clause, keeping the separate route-limit bullet.
- **Skills:** `security` (scope wording that does not overstate), `fastify-best-practices` (rate-limit semantics).
- **Validation:**
  1. Docs-only routing: every relative link in the three files resolves. Use a throwaway one-liner run from the scratchpad, not committed, and report the links it checked.
  2. Because the guide is a test fixture: `cd server && pnpm exec vitest run test/hw2-settlement-runbook.test.ts`, after the installs listed under T1.

### T4: agent-browser pin (Part C.3). Rows C5, C6, C7; contributes to D2.

- **Files:**
  - `README.md` (`:223`)
  - `TESTING.md` (`:77`)
  - `e2e/AGENTS.md` (`:16`)
  - `e2e/README.md` (`:53`)
  - `scripts/e2e.sh` (`:94`)
  - `e2e/docs/agent-browser-usage.md` (`:4-8`)
- **Behaviour:**
  1. Every install command becomes `npm i -g agent-browser@0.45.1 && agent-browser install`. Keep the trailing comments.
  2. The `e2e.sh` warning names `agent-browser@0.45.1` the same way. Change only the string.
  3. In `agent-browser-usage.md`, replace "pinned to nothing / CI installs the latest" with: CI pins `agent-browser@0.45.1` ([workflow](../../.github/workflows/e2e-web.yml)); install the same version locally and check it with `agent-browser --version`. Keep the 0.27.0 sentence and point to the 0.45.1 entry in `../LEARNINGS.md`.
  4. Edit `e2e/AGENTS.md`, never its `CLAUDE.md` symlink.
- **Skills:** none required.
- **Validation:**
  1. `bash -n scripts/e2e.sh`.
  2. `node scripts/verify-agent-instructions.mjs`.
  3. A link check over the four Markdown files.
  4. The e2e routing: `cd e2e && npm ci && npm run typecheck && npm run e2e:hermetic`. This needs Docker and makes no model call; see the open question on whether it is required. Record `agent-browser --version`, and do not install or upgrade the global binary.

### After the implementers

- **Test-writer:** nothing to write. Part A's change is itself a test, A4 and A5 are proven in T1, and the brief puts every other test out of scope.
- **Doc-writer:** nothing required. All Part C documentation is in T3 and T4. The `run-<n>/` evidence files belong to the orchestrator. Any LEARNINGS or INSIGHTS entry, for example a reproduced `llm-abort` cause, belongs to the orchestrator's engineering-insights step.

## 4. Contracts and migrations

- No server contract changes and no `server/src/vendor/shared/` edit, so there is no client mirror to update.
- **No migration:** no schema is touched.
- D1 holds by construction:
  - the only TypeScript edits are under `server/test/`;
  - `scripts/e2e.sh` is a dev script, not CI and not production source;
  - no workflow, lockfile or vendor file changes.

## 5. Tests

| Task | What proves what | Routing |
| ---- | ---------------- | ------- |
| T1 | The forced logs show both lifecycles' code, stdout and stderr in both "12." tests, on the first and on a later assertion (A1, A2, A4). The unmodified file passes 3 of 3 (A5). The diff shows identical matchers and values (A3, for the verifier). The hermetic suite passes. | server logic: `pnpm typecheck` + hermetic subset |
| T2 | The run log with counts (B1). The file is unchanged, or the scenario that reproduced the defect then passes 0 failures in N runs after the fix (B2). | server logic, only if changed |
| T3 | Links resolve. The runbook test still extracts and passes the guide's blocks. | docs only, plus the fixture check |
| T4 | Links resolve. `bash -n` passes. The instruction verifier passes. Typecheck and hermetic e2e pass. | e2e |
| Orchestrator, after merge | Rerun `pnpm typecheck`, the hermetic server suite, and `verify-agent-instructions.mjs` on the merged branch (D3). Re-read T3's line citations against the merged tree. | all |

## 6. Risks

| Risk | Mitigation |
| ---- | ---------- |
| A guide edit breaks `block()`: a duplicated marker or a changed fence fails every runbook test. | Prose-only edit, and T3 runs the runbook test. The orchestrator reruns it after merging T1 and T3 together. |
| The scratch test file leaks into the full-suite run or into a commit. | Forced proof first, then `rm`, then `git status --porcelain` in the report. The orchestrator never runs `git add -A` in that worktree. |
| Vitest truncates or reformats the custom message. | The forced logs are the proof. If output is cut, the report says so and T1 adjusts the format. |
| Load from T2 (busy loops, triple suites) or from T4's hermetic stack flakes another task's timing-sensitive tests, such as test 12's 1 s stub delay, and contaminates B1. | Start T2 after the other tasks validate. T2 records concurrent processes either way. |
| Fresh worktrees fail `server` typecheck. | `npm ci` in `reviewer-core/` first (root LEARNINGS, 2026-10-13). |
| Implementer worktrees start from `main` (`11723c3`), not from this branch's HEAD (`1428ae8`, which holds the brief). | The base is correct for the brief. The orchestrator passes each task's text directly rather than asking implementers to read the brief from their own tree. |
| Line citations drift after the merge. | Re-read after the merge (root LEARNINGS, 2026-10-20). Prefer symbol names in the guide. |
| T2 is tempted to "fix" a hypothesis. | Only the H2/H3 timeout shape, and only with at least 2 captured reproductions. Everything else goes back as Blocked. |
| The local agent-browser version is not 0.45.1, so the hermetic evidence covers another version. | Record the version, and do not change the global install without owner consent. |

## 7. Open questions

1. **Where the forced-failure copy may live.** The brief says the scratch copy must be "outside the committed tree". The plan uses an untracked, never-staged `server/test/zz-forced-runbook.scratch.test.ts`, deleted before validation. A copy fully outside the repository breaks the relative imports and the `REPO` path. Is this location acceptable? [TO CONFIRM]
2. **Is `npm run e2e:hermetic` required for T4?** T4 changes only docs and a warning string in `e2e/` and `scripts/e2e.sh`. The plan runs it as the safe default under "no skipped tests". [TO CONFIRM]
3. **What if the local agent-browser is not 0.45.1?** Should T4 install the pinned version globally, or record the mismatch only? [TO CONFIRM]
4. **Other stale anchors.** The other `src/app.ts:<line>` anchors in `server/docs/architecture.md` (`:15-30`) are also stale against current source. The plan fixes only the rate-limit one. Fix the rest? [TO CONFIRM]
5. **Stale debugging step.** `e2e/docs/agent-browser-usage.md` step 1 says the runner does not print agent-browser's stderr, which contradicts `e2e/LEARNINGS.md` (2026-12-20). It is out of the brief's scope, so it is left unless approved. [TO CONFIRM]
6. **Vacuous assertion in `llm-abort.test.ts`.** At `:84`, `srv.requests[0]?.closedAt` passes `not.toBeNull()` when no request arrived. Record this as an observation only, without changing the file? [TO CONFIRM]
7. **Wider T1 diagnostics.** Should the report also include `signal` (null today) and the pnpm log? It is not required by A1 or A2, and the plan excludes them. [TO CONFIRM]
8. **H1 fix.** If T2 reproduces H1, which fix does the owner accept? Raising `timeoutMs` changes what the test exercises. [TO CONFIRM]
9. **`runner-architecture.md`.** `e2e/docs/runner-architecture.md:87` shows `agent-browser install --with-deps` without the package install. It is not in the brief's file list, so it is left unchanged. [TO CONFIRM]

Key files (absolute):
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/test/hw2-settlement-runbook.test.ts
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/test/llm-abort.test.ts
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/plans/HW2-experiment-operator-guide.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/docs/architecture.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/architecture/00_ARCHITECTURE_OVERVIEW.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/src/experiments/hw2/cli.ts
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/src/app.ts
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/README.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/TESTING.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/e2e/AGENTS.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/e2e/README.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/e2e/docs/agent-browser-usage.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/scripts/e2e.sh
