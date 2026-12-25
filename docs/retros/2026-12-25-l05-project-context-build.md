# Retro: L05 Project Context build (`/run-plan` 6a, 6b, 6c)

**Run:** L05 Step 6, the three `/run-plan` executions of the
[Project Context plan](../plans/L05-project-context-plan.md) against
[SPEC-06](../../specs/06-project-context.md), one session per PR:
6a backend ([#107](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/107)),
6b UI ([#108](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/108)),
6c e2e and docs ([#109](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/109)).

**Windows:** 6a from 2026-12-24 22:40 CET, 6b from 2026-12-25 08:27 CET, 6c the
whole session transcript (no `--since`). Each session also holds the human's idle
time: 6a's 35,135 s session time runs overnight, so its agent wall time is the
useful duration.

## Measured (`scripts/retro-usage.mjs`)

### 6a: contracts, backend, migration, injection

| Agent | Role | Models | Input | Output | Cache write | Cache read | Tool calls | Duration (s) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| main | orchestrator | claude-opus-5-5 | 198 | 66,379 | 328,386 | 15,807,262 | 90 | 35,135 |
| implementer | implementer | claude-sonnet-5-6 | 108 | 143,530 | 785,717 | 9,024,008 | 178 | 1,917 |
| architecture-reviewer | reviewer | claude-opus-5-5 | 104 | 49,521 | 658,580 | 7,152,604 | 78 | 1,319 |
| test-writer | tests | claude-sonnet-5-6 | 24 | 31,320 | 175,395 | 1,457,983 | 22 | 340 |
| plan-verifier (2nd) | verifier | claude-opus-5-5 | 26 | 19,497 | 184,287 | 1,226,534 | 20 | 190 |
| security-reviewer | reviewer | claude-sonnet-5-6 | 36 | 30,272 | 398,809 | 969,166 | 49 | 1,321 |
| plan-verifier (1st) | verifier | claude-opus-5-5 | 22 | 11,133 | 91,333 | 602,066 | 20 | 90 |

- Totals: input 518, output 351,652, cache write 2,622,507, cache read 36,239,623 (cache-read share 0.933). Tool calls 457.
- Agent runs: 6, depth 1. Agents 5,177 s summed, 2,575 s wall clock.
- Fix rounds: 3 (the plan allows 2). Verification: PASS, 49/49 ACs.

### 6b: UI

| Agent | Role | Models | Input | Output | Cache write | Cache read | Tool calls | Duration (s) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| main | orchestrator | claude-opus-5-5 | 150 | 53,132 | 191,208 | 13,540,687 | 75 | 1,997 |
| implementer | implementer | claude-sonnet-5-6 | 62 | 83,134 | 497,801 | 4,087,233 | 68 | 1,766 |
| architecture-reviewer | reviewer | claude-opus-5-5 | 72 | 28,544 | 160,533 | 4,085,603 | 60 | 409 |
| plan-verifier | verifier | claude-opus-5-5 | 32 | 52,721 | 346,075 | 1,514,682 | 28 | 587 |
| security-reviewer | reviewer | claude-sonnet-5-6 | 34 | 19,599 | 157,195 | 1,502,715 | 47 | 498 |
| test-writer | tests | claude-sonnet-5-6 | 20 | 20,747 | 130,021 | 851,815 | 16 | 146 |
| doc-writer | docs | claude-sonnet-5-6 | 18 | 9,250 | 115,915 | 760,609 | 24 | 58 |

- Totals: input 388, output 267,127, cache write 1,598,748, cache read 26,343,344 (cache-read share 0.943). Tool calls 318.
- Agent runs: 6, depth 1. Agents 3,464 s summed, 1,835 s wall clock.
- Fix rounds: 3 (the plan allows 2). Verification: PASS, 102/102 rows.

### 6c: e2e and docs

| Agent | Role | Models | Input | Output | Cache write | Cache read | Tool calls | Duration (s) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| main | orchestrator | claude-opus-5-5 | 162 | 53,569 | 228,331 | 14,225,459 | 77 | 2,180 |
| implementer | implementer | claude-sonnet-5-6 | 96 | 45,445 | 285,413 | 4,473,263 | 79 | 1,343 |
| architecture-reviewer | reviewer | claude-opus-5-5 | 78 | 34,698 | 278,093 | 3,008,404 | 60 | 652 |
| doc-writer | docs | claude-sonnet-5-6 | 22 | 34,155 | 222,447 | 1,381,608 | 99 | 1,271 |
| plan-verifier | verifier | claude-opus-5-5 | 40 | 13,765 | 90,325 | 1,111,263 | 24 | 138 |
| security-reviewer | reviewer | claude-sonnet-5-6 | 30 | 26,416 | 239,888 | 887,761 | 50 | 715 |

- Totals: input 428, output 208,048, cache write 1,344,497, cache read 25,087,758 (cache-read share 0.949). Tool calls 389.
- Agent runs: 5, depth 1. Agents 4,119 s summed, 1,622 s wall clock.
- Fix rounds: unavailable. Verification: PASS, 24/24 rows.

### Whole build

- Output 826,827; cache write 5,565,752; cache read 87,670,725; input 1,334. Tool calls 1,164. Agent runs 17. Agent wall clock 6,032 s.
- Cost: unavailable (subscription). The one paid **product** run of Step 7 is separate: $0.00041524 ([evidence](../plans/L05-lab-evidence.md)).

## Assessment

- **Hard:**
  - 6a needed a third fix round only because the 3 s cold-listing latency test failed under the parallel test load. It was a measurement problem, not a code defect; it is now gated behind `DEVDIGEST_LATENCY_BENCH=1`.
  - 6b's third round restored `defaultUrlTransform` in the Markdown preview: the verifier's one `partial` row (101/102).
  - 6c passed its own verifier at 24/24, but CI's browser flows then hit the global rate limit (429) because CI serves a production build. That fix (`DEVDIGEST_RATE_LIMIT_MAX`) was done outside `/run-plan`, from the main session.
- **Easy:** test-writer and doc-writer finished each run in one pass. The 6c plan-verifier took 138 s.
- **Duplicated:** in every run the orchestrator's own cache reads are the largest line (13.5–15.8 M), more than any subagent. After the Sonnet implementer, the architecture-reviewer is the largest subagent in every run, and it is the costliest one on Opus (cache read 7.2 M, 4.1 M, 3.0 M). Both reviewers and the verifier read the same SPEC-06, plan and changed files again in each run.
- **Missed:**
  - The relayed push approval: child sessions refused approvals relayed from the main session, so the main session pushed and opened each PR itself.
  - The e2e production-build behaviour was not part of local validation, so CI found it.

## Proposals

1. **Scope or downgrade the architecture-reviewer for UI and docs PRs.** Give it the changed-file list and the plan section only, or run it on Sonnet when the PR touches no backend boundary (6c). Metric: the reviewer's cache read, 3.0–7.2 M per run.
2. **Shorter orchestrator context per fix round.** Pass a fix round to a fresh implementer with the findings, instead of the orchestrator carrying every review in its own context. Metric: orchestrator cache read, about 14 M per run.
3. **Keep timing and benchmark tests out of the default parallel run**, as 6a now does, and hand the implementer the verifier's AC checklist before the first review. Metric: fix rounds (3, 3, unavailable against a limit of 2).
4. **Adopt the validation runner (deferred audit rec. 4).** Implementers made 178, 68 and 79 tool calls, and the doc-writer 99 in 6c, much of it running checks and reading their output. This is the deferred trade-off with the most evidence behind it. Quoted insights (rec. 5) and leaner preloads (rec. 11) have no per-agent measure in these runs, so they stay open. Sonnet verifier re-checks (rec. 17) apply only to 6a, where the second verifier read 1.2 M against the first's 0.6 M.
5. **Run the e2e against the production build locally (`SERVE=0`) before pushing a UI PR.** Metric: CI reruns. 6c needed one fix commit and one rerun.

None of these proposals is applied by this retro.
