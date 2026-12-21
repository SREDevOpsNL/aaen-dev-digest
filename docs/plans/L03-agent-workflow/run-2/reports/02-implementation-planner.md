# L03 run 2 plan: runbook diagnostics, llm-abort investigation, doc fixes

The work splits into three parallel implementer tasks with disjoint files: one for Part A, one for Part B, one for Part C. The test-writer and the doc-writer have nothing to do afterwards.

All paths are relative to the worktree root `$SCRATCH/repo/.claude/worktrees/l03-run2/`.

## 1. Context

The brief has three parts:
- **Part A:** the two "12." concurrent-lifecycle tests in `server/test/hw2-settlement-runbook.test.ts` must name each lifecycle's exit code, stdout and stderr when they fail. Today `x3()` merges stdout and stderr into one `out` field (`:152`, `:155`), and the failure message shows only the sorted codes. What the tests check must stay the same.
- **Part B:** try, within a fixed time budget, to reproduce the `llm-abort.test.ts` failure seen under parallel suites. Change that file only if a defect is reproduced.
- **Part C:** fix the documentation in three places:
  - the operator guide's claim about a hand-run `authorize`;
  - the PR #51 rate-limit exemption, in the server and architecture docs;
  - the agent-browser 0.45.1 pin, in five install sites and one version note.

None of this touches production code, contracts or capability status. The boundary row for HW2 experiments (`docs/ai-context/01_PRODUCT_BOUNDARY.md:43`, "Scaffolded") does not change.

**What I read beyond the research pack, and why:**
- **`server/AGENTS.md`:** for the exact hermetic test command (`:21`).
- **`e2e/AGENTS.md`:** it is an edit target (`:16`).
- **The guide's `authorize` sites:** the pack had not checked them. Every one of them calls `cli.ts authorize` (guide `:234`, `:828`, `:1047`, `:1130`), so every one takes `authorize.lock`. That includes the X3 block's own call at `:1047`.
- **`hw2-settlement-runbook.test.ts:1-31`, `:136-159`, `:410-445`:**
  - `REPO` comes from `import.meta.url` (`:23`). Blocks are pulled from the guide by content marker (`:26-35`), so prose edits outside a fence are safe.
  - In the test, the `pnpm` stub stands in for `cli.ts` (`:143`).
- **`server/vitest.config.ts`:** `include` is `test/**/*.test.ts` (`:14`), which decides where a scratch copy can run.
- **`server/src/platform/config.ts:69-73`, `:152-160`:** experiment mode is on when any `DEVDIGEST_EXPERIMENT_*` variable is set. That gives the docs accurate wording.
- **`.claude/agents/README.md:64-253`:** the handoff rules. Implementers run one command per Bash call and do no git operations. Worktrees are created from the default branch.
- **Curated files:**
  - `LEARNINGS.md` — the runbook-verbatim rule (`:167-181`) and the abortable-timeout test pattern behind `llm-abort.test.ts` (`:128-136`).
  - `INSIGHTS.md` — `:167-172` says hand-run `authorize` bypasses the global lock. That is still true for `authorization.lock`, so no correction is needed.
  - `server/LEARNINGS.md` — `:82-87` (the "different stacks" test guards the global lock), `:89-101` and the correction at `:328-340` (the exemption must leave route limits in place).
  - `server/INSIGHTS.md` — the race-versus-flake entries at `:80` and `:105-110`. They concern other tests, and say to classify before fixing.
  - `e2e/LEARNINGS.md` — `:144-159`: what changed in 0.45.1. The usage page should link to it.
  - The workflow comment the pack flagged is consistent: commit f529206, "e2e: pass under agent-browser 0.45.1, pin it in CI", fixed the flows and then pinned 0.45.1.

## 2. Existing code to reuse

- **`x3()`** at `server/test/hw2-settlement-runbook.test.ts:149-157`. Extend it; do not replace it.
- **`pnpmLog`** (`:158`) and **`authorizationLock`** (`:159`): keep the assertions that use them as they are.
- **Custom messages:** vitest's `expect(value, message)` puts the message in front of the matcher's own diff, so no new helper library is needed. Vitest is 2.1.9 per `server/pnpm-lock.yaml:2528`.
- **Facts the docs rely on, from current source:**
  - `cli.ts:76-84`: `writeExclusive` opens with `wx` and mode 0600.
  - `cli.ts:86-99`: `otherLiveCapabilities` uses `lstat` and scans only `hw2f-*` directories.
  - `cli.ts:105-133`: the `authorize.lock` lifecycle; the lock is released in `finally`.
  - `cli.ts:135-164`: refusals when the files already exist.
  - `app.ts:42-53`, `:112-124`: `LOOPBACK` and `loopbackOnGlobalLimit`.
  - `.github/workflows/e2e-web.yml:120`: the CI install of `agent-browser@0.45.1`.

## 3. Changes

Three implementer tasks, run in parallel, with disjoint file sets. The orchestrator should check that each worktree's base is 11723c3. Worktrees are created from the default branch, not from `run2`.

### Task T1: Part A, runbook diagnostics

**Files:** `server/test/hw2-settlement-runbook.test.ts` only.

**Checklist rows:** A1, A2, A3, A4 (evidence), A5 (preliminary).

**Behaviour:**
1. **Extend `x3()` additively.** It returns `{ code, out, stdout, stderr, signal }`:
   - `out` stays exactly `${stdout}${stderr}`, so the roughly 25 other callers and the assertion at `:426`/`:440` are unchanged.
   - On failure, read `e.signal` as well. If a lifecycle is killed, `code` is `null`, and the signal is the only useful clue.
2. **Add a small file-local formatter.** It takes the unsorted pair `[a, b]` in invocation order, labelled with the lifecycle's stack:
   - "same stack": `lifecycle 1 (X3)` and `lifecycle 2 (X3)`;
   - "different stacks": `lifecycle 1 (X3)` and `lifecycle 2 (X4)`.
   
   For each lifecycle it prints:
   - `exit code <code>`, plus the signal if there is one;
   - a `--- stdout ---` section;
   - a `--- stderr ---` section, which prints `(empty)` when there is nothing.
3. **In both "12." tests (`:419-429`, `:431-443`),** pass that string as the message argument to all four `expect` calls. Keep each call's subject, matcher and expected value exactly as they are:
   - `.toEqual([0, 1])`
   - `.toContain('another lifecycle holds')`
   - `.toHaveLength(1)`
   - `.toBe(false)`
   
   The sort at `:424`/`:438` also stays. Change nothing else in the file.

**Skills:** `typescript-expert`. No production code is touched, so no Fastify or Drizzle skill is needed.

**Targeted checks, one command per Bash call:**
1. `pnpm --dir server install --frozen-lockfile`, only if `server/node_modules` is missing.
2. `pnpm --dir server typecheck`.
3. `pnpm --dir server exec vitest run test/hw2-settlement-runbook.test.ts`. The whole file must pass unmodified. This is a preliminary A5; the orchestrator's merged run is the A5 evidence.
4. **Forced-failure proof (A4).** It never touches the repository tree. Use a directory `S` under the session scratchpad:
   1. Recreate the repository layout in `S`, so that `REPO = ../..` resolves:
      - `S/server/{src,test,vitest.config.ts,package.json,tsconfig*.json}`, copied with `cp -r` from the worktree;
      - `S/docs/plans/HW2-experiment-operator-guide.md`;
      - `S/docs/plans/hw2-settle.py`.
   2. Symlink `S/server/node_modules` to the worktree's `server/node_modules`.
   3. In the copy at `S/server/test/hw2-settlement-runbook.test.ts`, change both `.toEqual([0, 1])` to `.toEqual([1, 1])`, with one `sed` call, and nothing else. The real outcome `[0, 1]` then fails the code assertion, which is the assertion CI failed on.
   4. Run `pnpm --dir S/server exec vitest run test/hw2-settlement-runbook.test.ts -t "^.*12\. two concurrent"` and save the full output to `S/forced-failure.log`.
   5. Expected result: exactly 2 failures. For each test, the output shows `lifecycle 1` and `lifecycle 2`, each with its exit code (0 and 1) and its stdout and stderr sections. The loser's stdout contains `FAILED: another lifecycle holds`.
   6. Run `git -C <worktree> status --porcelain` and confirm only the one test file is modified.
   7. Return the log path and an excerpt for the orchestrator's run-2 evidence.
   
   If any of these steps is denied, report it as **Blocked** and do not try variants. The orchestrator then runs the same recipe on the merged result.

### Task T2: Part B, llm-abort investigation (investigate only)

**Files:**
- `server/test/llm-abort.test.ts`, edited only on a reproduced defect, as defined below.
- Scripts and logs under the session scratchpad. None of them are committed.

**Checklist rows:** B1 (evidence, returned in the report; the orchestrator writes the run-2 files), B2.

**Behaviour:** time-box the investigation to **30 minutes wall clock**, then stop. Put each loop in a scratch script and run it as one `bash <script>` call. Use `--reporter=verbose`, and save each run's output to its own numbered log.

1. **Environment.**
   - Do a frozen install if needed.
   - Record `pnpm --dir server exec vitest --version`, `node --version` and `nproc`.
   - Read `server/node_modules/vitest/package.json`, and confirm the default `pool` (expected `forks`, isolate `true`) from vitest's resolved config or its documentation. This settles whether the `process.env` change at `:77` can leak across files.
2. **Alone.** Run `pnpm --dir server exec vitest run test/llm-abort.test.ts` 20 times in a row. Record passes, failures and the duration of each run.
3. **Within one vitest run.** Run the hermetic suite, `pnpm --dir server exec vitest run --exclude '**/*.it.test.ts'`, under three settings:
   - 3 runs with the defaults;
   - 1 run with `--pool=threads`;
   - 1 run with `--maxWorkers=$((2*nproc)) --minWorkers=$((2*nproc))`, to oversubscribe the CPUs.
4. **Several suites at once** (the reported scenario):
   - 3 rounds, each with 4 hermetic-suite runs started together (`&` … `wait`), 12 suite runs in total;
   - then 1 round of `llm-abort.test.ts` repeated 10 times while 3 hermetic suites run beside it.
5. **For each failure** (llm-abort or any other file), capture:
   - the test name;
   - the full error and stack;
   - the elapsed time, if the reporter shows it;
   - the configuration it failed under.

**What counts as a defect:** the same `llm-abort` failure appears at least twice in one configuration, and the cause is in the test file. An example is the 100 ms `timeoutMs` (`:83`) beating vitest's default 1 s `vi.waitFor` (`:84`, `:92`, `:95`) under load.

**If there is a defect:**
- Make only the minimal change in the test, for example an explicit `{ timeout: … }` on the affected `vi.waitFor`.
- Do not change the 100 ms timeout semantics, and do not touch production code.
- Re-run the reproducing configuration the same number of times and show 0 failures.

If the cause is in production code, for example `server/src/platform/resilience.ts`, report it as **Blocked** without editing anything.

**If there is no defect:** change nothing. Report every command, the run counts, the pass/fail totals and any unrelated failures, without fixing them.

**Skills:** `typescript-expert`, and only if a change turns out to be warranted.

**Targeted checks:**
- With no change: none beyond the investigation runs.
- With a change: `pnpm --dir server typecheck`, plus the reproducing configuration, re-run.

### Task T3: Part C, documentation and the install hint

**Files:**
- `docs/plans/HW2-experiment-operator-guide.md`
- `server/docs/architecture.md`
- `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`
- `README.md`
- `TESTING.md`
- `e2e/AGENTS.md`
- `e2e/README.md`
- `e2e/docs/agent-browser-usage.md`
- `scripts/e2e.sh`

**Checklist rows:** C1–C7, and D2 for these files.

**Behaviour:**

1. **Operator guide, `:1023-1030`, prose only.** Do not edit any ```` ```bash ```` fence. The block markers at test `:32-35` must stay unique. Rewrite the "What the lock does not cover" bullet to say five things:
   - Only this block takes `authorization.lock`. The Authorizing-a-paid-phase example, X2 step 6, Gate 4 step 6, and `cli.ts authorize` run by hand do not take it (C2).
   - They are not unguarded. Each one runs `cli.ts authorize`, which since PR #50 does all of the following (C1):
     - writes `capability.json` and `capability.token` exclusively, with mode 0600;
     - never replaces either file, and refuses a symlink at either path;
     - refuses while another `hw2f-*` stack directory holds a `capability.json`;
     - takes `authorize.lock`, which every stack shares (one `authorize` at a time; a leftover lock is refused, not stolen).
   - `authorize.lock` is held only for the write. "Live" means only that a `capability.json` exists. Those guards do not run the cross-stack envelope check, and they do not hold anything across this block's check → authorize → run → revoke sequence.
   - The X3 block's own `authorize` call takes both locks.
   - Keep "Never run any of them while an X3 lifecycle may be running."
2. **`server/docs/architecture.md:22-24`.** Next to the 120/min limit, add the exemption:
   - It applies only in experiment mode, meaning a `DEVDIGEST_EXPERIMENT_*` configuration is set.
   - It covers only loopback clients (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`).
   - It applies only on routes without their own `config.rateLimit`. Route limits still apply, for example `POST /experiments/runs` at 10 per minute.
   
   Replace the stale `src/app.ts:89-96` with a reference by name: the `rateLimit` registration and `loopbackOnGlobalLimit` in `src/app.ts`. Names do not go stale the way line numbers do (C3).
3. **`docs/architecture/00_ARCHITECTURE_OVERVIEW.md:534`.** Extend the "global request rate limit outside tests" item with the same three scope conditions, or add a sub-item for them (C4).
4. **agent-browser pin.**
   - Change `npm i -g agent-browser` to `npm i -g agent-browser@0.45.1` at `README.md:223` (and at `:220` if the code line is there too), `TESTING.md:77`, `e2e/AGENTS.md:16`, `e2e/README.md:53` and the hint string at `scripts/e2e.sh:94` (C5, C6).
   - Rewrite `e2e/docs/agent-browser-usage.md:4-8` to say three things (C7):
     - CI pins 0.45.1 (`.github/workflows/e2e-web.yml`);
     - local runs should install the same version;
     - the limits found with 0.27.0 and the 0.45.1 changes are in `../LEARNINGS.md`.
   - Grep for any other `npm i -g agent-browser` outside `clones/` and `.github/`. Report it rather than editing it. `LEARNINGS.md` and `INSIGHTS.md` are append-only.
   - Do not touch the `CLAUDE.md` symlinks.

**Skills:** none needed. Read the documentation rules in root `AGENTS.md`.

**Targeted checks:**
- `bash -n scripts/e2e.sh`.
- `node scripts/verify-agent-instructions.mjs` (because `e2e/AGENTS.md` changed).
- A relative-link check of the eight Markdown files: every `](relative)` target resolves, anchors included where practical.
- `pnpm --dir server exec vitest run test/hw2-settlement-runbook.test.ts`, which shows the guide's blocks still extract and pass after the prose edit. Do a frozen install first if needed.

### After the implementers

- **Test-writer: no work.** Part A is itself a test change. No production behaviour changes, so there is nothing new to cover. Skip it and record that decision.
- **Doc-writer: no work.** T3 is the documentation deliverable. The orchestrator's engineering-insights step may record a finding from T2's result, but that is not doc-writer work.
- **Orchestrator, on the merged result:**
  - `pnpm --dir server typecheck`;
  - the hermetic suite `pnpm --dir server exec vitest run --exclude '**/*.it.test.ts'` (D3, and the A5 evidence);
  - `node scripts/verify-agent-instructions.mjs`;
  - the link check over all the changed Markdown (D2);
  - the `git diff --name-only` check for D1;
  - D4 accounting.

## 4. Contracts and migrations

- **Contracts:** none. No server contract change and no client mirror.
- **Migrations:** none needed. No schema is touched.
- **Excluded file types:** no lockfile, CI workflow or vendor file changes.

## 5. Tests

| Check | What it proves |
| --- | --- |
| Runbook file unmodified, passes (T1, T3, orchestrator) | A3, A5: the assertions still hold on real behaviour, and the guide's blocks still extract after the prose edit. |
| Forced-failure scratch run | A1, A2, A4: a failing assertion shows each lifecycle's code, stdout and stderr. Nothing broken is committed. |
| T2 investigation logs | B1. With B2, `git diff` on `llm-abort.test.ts` is empty unless a defect was reproduced. |
| Hermetic suite and typecheck on the merged result | D3, per the "server/ logic" routing row. The DB-backed `*.it.test.ts` row does not apply: no data-layer change. |
| Link check, `bash -n`, verify-agent-instructions | D2, C6 syntax, symlink integrity. |

## 6. Risks

| Risk | Mitigation |
| --- | --- |
| The scratch copy fails to resolve imports or `REPO`. | Keep the `S/server` + `S/docs/plans` layout and symlink `node_modules`. If it still fails, report it as Blocked; the fallback is an open question below. |
| T2's deliberate load runs at the same time as T1's and T3's runbook runs (30 s timeouts). | A single runbook failure during T2's window is re-run once and reported with its log. The orchestrator's merged run is the one that counts. |
| The guide rewording overstates the guards. | Wording is tied to the `cli.ts` lines in section 2. "Live" means "the file exists", the scan is `hw2f-*` only, and `authorize.lock` is held only for the write. |
| The guide edit touches a fence and breaks block extraction. | Prose-only rule, plus the runbook test in T3's checks. |
| `execFile` returns a `null` or string `code` when a process is killed by a signal. | The sort is unchanged. The formatter prints the signal. |
| Concurrent vitest runs in one worktree race on the vitest cache. | Separate logs per run. Treat a cache error as noise to record, not as an llm-abort defect. |
| Worktrees are created from `main`, not `run2`. | The task cards are self-contained. The orchestrator checks that the base is 11723c3. |

## 7. Open questions

- **[TO CONFIRM]** The `scripts/e2e.sh` hint and the `e2e/` Markdown edits change no flow or runner logic. I treat them under the "docs only" routing row, with `bash -n` and no `e2e:hermetic` run. Does the owner want `e2e:hermetic` run anyway?
- **[TO CONFIRM]** If the scratchpad copy cannot run, may T1 or the orchestrator instead use an untracked, never-staged copy at `server/test/forced-failure.scratch.test.ts`, deleted right after? This is outside the committed tree but inside the working tree, and needs a `git status` check afterwards.
- **[TO CONFIRM]** `server/docs/architecture.md` may hold other stale `src/app.ts` line references (`:67`, `:81`, `:100-104`). I left them out of scope; only the rate-limit sentence is fixed.
- **[TO CONFIRM]** I assume the 30-minute limit for T2 is acceptable. If no reproduction occurs, the record stands as "not reproduced in N runs", with no change.
