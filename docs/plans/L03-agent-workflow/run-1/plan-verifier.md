# Plan-verifier result (run 1)

The plan-verifier's report, verbatim, checked against the frozen
[`ACCEPTANCE-CHECKLIST.md`](../ACCEPTANCE-CHECKLIST.md). Its prompt is
[`prompts/07-plan-verifier.txt`](prompts/07-plan-verifier.txt).

After it ran, the orchestrator closed its two evidence notes: the typecheck
now has a log ([`logs/typecheck.log`](logs/typecheck.log)), and one raw
full-suite log from the investigation is committed
([`logs/llm-abort/r2-1.log`](logs/llm-abort/r2-1.log)), which holds the
captured `ERR_MODULE_NOT_FOUND` text. Neither changes a row.

---

The plan-verifier result is **PASS**: all 18 rows are `met`, with 0 `partial` and 0 `missing`. I read the root, `server/` and `e2e/` `AGENTS.md`, the brief, the checklist, every run-1 log, and the current source. I did not use any implementer report as evidence, and I did not read any `clones/` directory.

## Requirements

| ID | Requirement (quoted) | Status | Evidence | Gap |
| -- | -------------------- | ------ | -------- | --- |
| A1 | "In `server/test/hw2-settlement-runbook.test.ts`, the test "12. two concurrent lifecycles on one stack" puts each lifecycle's exit code, stdout and stderr into the message of a failing assertion about the two lifecycles." | met | `server/test/hw2-settlement-runbook.test.ts:155` (`x3` now returns `stdout` and `stderr`); `:159` (`lifecycleReport` prints the label, `exit <code>`, `--- stdout ---` and `--- stderr ---`); `:430` builds `report` for lifecycles A and B; `:432-435` pass `report` as the message of all four assertions | |
| A2 | "The same holds for "12. two concurrent lifecycles on different stacks"." | met | `server/test/hw2-settlement-runbook.test.ts:445` (`report` labelled by stack, X3 and X4); `:447-450` pass `report` to all four assertions | |
| A3 | "Both tests still assert the same conditions as at the base commit (sorted codes `[0, 1]`, `another lifecycle holds`, one ` authorize ` in the pnpm log, lock released); none is weakened or removed." | met | In the diff, the four `-expect(...)` lines in each test reappear as `+expect(..., report)` with the same matchers and expected values (`toEqual([0, 1])`, `toContain('another lifecycle holds')`, `toHaveLength(1)`, `toBe(false)`); current `:432-435` and `:447-450` | |
| A4 | "*(run evidence)* A forced failure in a scratch copy, not committed, shows both lifecycles' exit code, stdout and stderr in the output." | met | `run-1/logs/a4-forced-codes.log:150-229` (one-stack test, `AssertionError: lifecycle A` with exit 1 and both streams, then `lifecycle B` with exit 0 and both streams) and `:239-322` (`hw2f-x3aaaa01` and `hw2f-x4bbbb02`); the scratch file is `zz-forced-runbook.scratch.test.ts`, where `:432` has the broken `toEqual([1, 1])`. `a4-forced-message.log:151,252,358` shows a second forced failure on `toContain`. `validation.md:12` records `git status --porcelain` as empty, and no scratch file is in the changed-file list. | |
| A5 | "*(run evidence)* The unmodified `hw2-settlement-runbook.test.ts` passes." | met | `run-1/logs/a5-real-1.log:7-8,16`, `a5-real-2.log:7-8,16`, `a5-real-3.log:7-8,16`: both "12." tests pass, 43 of 43, in each of three runs | |
| B1 | "*(run evidence)* The `llm-abort.test.ts` investigation records the commands run, the number of runs, and the observed result, including any captured error." | met | Commands: `run-1/logs/llm-abort/repro.sh:9-25`. Runs: `summary.txt:1-52` (20 + 2 + 6 + 20 = 48 exit codes). Per-run results: `per-run.csv:2-49` (6 passed, 0 failed in every run). Captured error: `llm-abort-investigation.md:29-37` (`ERR_MODULE_NOT_FOUND ... 'openai'` in other files, traced to a missing `reviewer-core` install). Environment: `env.txt`. | |
| B2 | "`server/test/llm-abort.test.ts` is unchanged, unless B1 records a reproduced defect, in which case the change addresses exactly that defect." | met | The file is not in the changed-file list since `11723c3`; `llm-abort-investigation.md:3` records "not reproduced" | |
| C1 | "`docs/plans/HW2-experiment-operator-guide.md` no longer says a hand-run `cli.ts authorize` is unguarded, and describes its current guards (exclusive 0600 write, symlink refusal, live-capability refusal, `authorize.lock`) consistently with the source." | met | Guide `:1030-1039`; no "unguarded" wording is left in the guide. Matches the source: `server/src/experiments/hw2/cli.ts:77-78` (`openSync(path, 'wx', 0o600)`), `:150-162` (refuses an existing file or a symlink at `capability.json` and `capability.token`), `:87-98,136-137` (refuses while another stack holds a live capability), `:122-132` (`authorize.lock`, refused when left over, removed in `finally`) | |
| C2 | "C1's text still states that a hand-run `authorize` does not take the X3 lifecycle's cross-stack `authorization.lock`, if the source confirms that." | met | Guide `:1023-1028` ("Only this block takes `authorization.lock`", with `cli.ts authorize` run by hand listed) and `:1036-1038` ("a different lock ... not held across the lifecycle"). Matches the source: `writeCapability` takes only `authorize.lock` (`cli.ts:122`) | |
| C3 | "`server/docs/architecture.md` documents the experiment-mode loopback exemption next to the global 120/min limit, scoped to loopback clients on routes without their own `config.rateLimit`." | met | `server/docs/architecture.md:22-29` (diff hunk `@@ -21,7 +21,12 @@`), in the same step as the 120/min limit. Matches the source: `server/src/app.ts:42,51-53,118-124`; the 10/min example matches `server/src/modules/experiments/routes.ts:60` | |
| C4 | "The security list in `docs/architecture/00_ARCHITECTURE_OVERVIEW.md` documents the same exemption with the same scope." | met | Diff `@@ -531,7 +531,8 @@`: "(in experiment mode, loopback clients are exempt from it, only on routes without their own limit)" | |
| C5 | "`README.md`, `TESTING.md`, `e2e/AGENTS.md` and `e2e/README.md` install `agent-browser@0.45.1`." | met | `README.md:223`, `TESTING.md:77`, `e2e/AGENTS.md:16`, `e2e/README.md:53`. No unpinned `-g agent-browser` install is left in the repository outside the run evidence. | |
| C6 | "The install hint in `scripts/e2e.sh` names `agent-browser@0.45.1`." | met | `scripts/e2e.sh:94` | |
| C7 | "`e2e/docs/agent-browser-usage.md` states that CI pins 0.45.1, not "the latest"." | met | `e2e/docs/agent-browser-usage.md:4-8` ("CI pins `agent-browser@0.45.1`"); the "CI installs the latest" sentence is removed. Matches `.github/workflows/e2e-web.yml:120`. | |
| D1 | "No production source under `server/src/`, `client/src/`, `reviewer-core/src/`, no CI workflow, no lockfile, no migration and no `**/src/vendor/**` file changes." | met | The changed-file list holds 10 files: 8 Markdown, `scripts/e2e.sh` and one test file. None of them is in a forbidden path. | |
| D2 | "Every relative link in the changed Markdown files resolves." | met | `run-1/logs/linkcheck.log:1` ("checked 92 relative links in 10 files; broken 0"). I also checked the one new link by hand: `e2e/docs/agent-browser-usage.md` points to `../../.github/workflows/e2e-web.yml`, which exists. | |
| D3 | "*(run evidence)* Server `pnpm typecheck` and the hermetic suite pass; `node scripts/verify-agent-instructions.mjs` passes." | met | `run-1/logs/hermetic-merged.log:73-74` (36 of 36 files, 375 of 375 tests); `verify-agent-instructions.log:35`; typecheck: `validation.md:14` (exit 0, see note 1) | |
| D4 | "*(run evidence)* No paid or billed API call was made; subscription token use per agent is recorded." | met | `run-1/usage.json` (9 sessions, per-subagent input, output and cache tokens, all `claude.ai` subscription); `run-1/README.md:106-121` (per-agent table, "Billed API calls: none (0)"); `:124-128` (billing statement: no API key set, provider SDK tests point at loopback with `test-key`). Judged on the agents recorded so far, as you asked. | |

**Notes on the evidence (they do not change any row):**
1. **D3:** the server `pnpm typecheck` result has no log file. Its only record is the orchestrator's `validation.md:14` ("exit 0", log column "—"). The hermetic suite and the instruction check do have logs.
2. **B1:** the raw R1–R4 vitest logs were not committed. The per-run results come from `per-run.csv` and `summary.txt`, which were taken from those logs. The captured `ERR_MODULE_NOT_FOUND` text appears only in the investigation write-up.

## Out of plan

- `server/docs/architecture.md:24`: the source anchor for the rate-limit step changed from `src/app.ts:89-96` to `src/app.ts:119-124`. The new anchor is correct (`app.ts:118-124`), but no row asks for it. The `/health` anchor next to it (`src/app.ts:100-104`, line 30 of the doc) was left as it was; the routes now sit at `app.ts:127-131`.
- `e2e/docs/agent-browser-usage.md:7-8`: a new sentence says `../LEARNINGS.md` "also has the 0.45.1 entry", which is true (`e2e/LEARNINGS.md:145,168`). C7 asks only for the CI-pin statement.
- The new files under `docs/plans/L03-agent-workflow/run-1/` are the orchestrator's evidence, so I left them out of this review.

## Verdict

**PASS**: 18 of 18 `met`, 0 `partial`, 0 `missing`.

Files used as evidence:
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/test/hw2-settlement-runbook.test.ts
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/plans/HW2-experiment-operator-guide.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/src/experiments/hw2/cli.ts
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/src/app.ts
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/docs/architecture.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/plans/L03-agent-workflow/run-1/validation.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/plans/L03-agent-workflow/run-1/logs/
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/plans/L03-agent-workflow/run-1/llm-abort-investigation.md
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/plans/L03-agent-workflow/run-1/usage.json
- /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/docs/plans/L03-agent-workflow/run-1/README.md
