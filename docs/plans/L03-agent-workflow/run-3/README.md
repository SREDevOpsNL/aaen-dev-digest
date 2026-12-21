# L03 agent workflow — run 3 (PR D): the test-writer and doc-writer write

Runs 1 and 2 left two roles of
[issue #78](https://github.com/SREDevOpsNL/aaen-dev-digest/issues/78)
without a file the agent wrote itself:

- **Row 25:** the test-writer added nothing in run 1 (correctly: the change
  was itself a test) and was skipped in run 2.
- **Row 28:** the doc-writer's Edit was denied in both runs, because it
  targeted `.claude/agents/README.md` and `--permission-mode acceptEdits`
  does not cover `.claude/`.

Run 3 gives each of them one genuine task, found in the code, and records
that the agent itself made the change. Step 03, added on the owner's request
before merge, gives the test-writer a second task in the frontend, so row 25
covers a UI test as well as the engine.

## Inputs

| | |
| - | - |
| Base | `main` at `1278eb7` (after PR #82) for steps 01–02; this branch at `611bc3c` for step 03 |
| Claude Code | 2.1.318; login `claude.ai` subscription, no `ANTHROPIC_API_KEY` |
| Launch | [`run-agent.sh`](run-agent.sh): run 1's script with only the directory changed; one foreground `claude -p --model sonnet` per step, run from the PR's worktree, delegating with `run_in_background false` |
| Permission mode | `acceptEdits` for every step; the test-writer (01, 03) also got run 2's Bash allowlist plus `npm test` ([`allowed-tools.txt`](allowed-tools.txt)) |
| Agent definitions | unchanged from `main` |
| Date | 2026-12-21: steps 01–02 16:30–16:31 UTC, step 03 17:45–17:46 UTC |

## Why each target is real

**Row 25 — `reviewer-core/src/review/reduce.ts`.** It exports
`reduceReviews` and `sliceDiff`, which the map-reduce review path calls
(`reviewer-core/src/review/run.ts:196` and `:247`) and the server re-exports
(`server/src/modules/reviews/helpers.ts:10`). Before this run, no test named
either function. The only map-reduce test (`reviewer-core/test/run.test.ts`,
"aggregates provider cost only when every map-reduce call reports it")
asserts cost alone. So the worst-verdict merge, the single-partial
passthrough, the rounded mean score, the summary join and the per-file diff
slice, with its two fallbacks, were all unpinned. The seven mutations below
were each run against the 116 tests that existed before this run: all 116
passed under every one of them
([`mutations-without-new-test.txt`](logs/mutations-without-new-test.txt)), so
no existing test pinned that behaviour.

**Row 28 — `server/docs/architecture.md`, "Boot sequence".** Its
`src/app.ts:<line>` citations in steps 1–4 and 6–8 pointed at the wrong code.
For example, `src/app.ts:100-104` was cited for `/health`, but those lines are
the stale-run reaper (`/health` is at `:127`), and `:116` was cited for the
error handler, which is at `:143`. The architecture reviewers of
[run 1](../run-1/reports/06-architecture-reviewer.md) and
[run 2](../run-2/reports/06-architecture-reviewer.md) both reported this
drift as out of scope.

**Row 25, frontend (step 03) —
`client/src/app/repos/[repoId]/conventions/_components/ConventionCard/ConventionCard.tsx`.**
The conventions page renders one card per candidate
(`client/src/app/repos/[repoId]/conventions/page.tsx:117`), and the card has
no test of its own. The page test only clicks Accept on a pending candidate
and checks the evidence link's href. So the card's own logic was unpinned:
the edit flow (trimmed rule and rationale, an empty rationale saved as
`null`, Save disabled on a blank rule, Cancel without saving), Accept and
Reject toggling back to `pending`, `busy` disabling both, Delete, the
plain-text evidence fallback, and the `selectable` checkbox. Nine mutations of
the card were each run against the 118 client tests that existed before
step 03: all 118 passed under every one
([`mutations-ui-without-new-test.txt`](logs/mutations-ui-without-new-test.txt)).

## Results

| Step | Agent | Wrote | Agent's own tool calls | Denied | Report |
| ---- | ----- | ----- | ---------------------- | -----: | ------ |
| 01 | test-writer | `reviewer-core/test/reduce.test.ts` (new, 5 tests) | Read 2, Bash 6, **Write 1** | 0 | [01](reports/01-test-writer.md) |
| 02 | doc-writer | `server/docs/architecture.md`, steps 1–8 of the boot sequence | Read 2, Grep 3, **Edit 3** | 0 | [02](reports/02-doc-writer.md) |
| 03 | test-writer | `client/src/app/repos/[repoId]/conventions/_components/ConventionCard/ConventionCard.test.tsx` (new, 7 tests) | Read 3, Bash 8, **Write 1** | 1 | [03](reports/03-test-writer-ui.md) |

Step 03's one denial was a compound Bash call (`cd <dir>; grep … | head`),
which the allowlist does not match. The prompt asked for one command per
call. The agent re-ran the `grep` on its own and carried on.

Reports are verbatim apart from the local path, shown as `<worktree>`.
[`logs/agent-tool-calls.jsonl`](logs/agent-tool-calls.jsonl) lists every tool
call from each subagent's own transcript
(`~/.claude/projects/<dir>/<session>/subagents/agent-<id>.jsonl`), with its
input (file contents shortened to a length) and the start of its result. The
two Writes and all three Edits succeeded. Each committed test file is
byte-identical to the content of the test-writer's Write call that created it.
The orchestrator changed none of the three files.

### What the orchestrator checked

- **The test-writer's validation claim** (typecheck exit 0, 121 of 121
  tests): re-run below, the same.
- **Its defect report, which is true.** `sliceDiff` selects a file's section
  by substring (`line.includes('b/' + path)`, `reduce.ts:63-64`). A scratch
  call of `sliceDiff` for `src/a.ts` on a diff that also changes
  `src/a.ts.bak` returned both sections. The test does not assert either
  behaviour, as the prompt asked. The defect is recorded in
  [`reviewer-core/INSIGHTS.md`](../../../../reviewer-core/INSIGHTS.md) for a
  separate fix.
- **The doc-writer's citations.** Every new symbol and line range matches
  `server/src/app.ts` and `run.repo.ts:136` at `1278eb7`. No step's claim
  changed meaning. It also added two facts the source shows: the test-database
  guards in step 1, and that a reaper failure is logged and does not stop
  boot. It kept line ranges next to the symbol names and noted, under its open
  questions, that they will drift again.
- **Step 03's validation claim** (client typecheck and lint exit 0; 31 of 31
  files, 125 of 125 tests): re-run below, the same. It reported no defect.
  The orchestrator found none either.

## Validation

Run by the orchestrator after both agents finished
([`logs/`](logs/)):

| Check | Result | Log |
| ----- | ------ | --- |
| `npm run typecheck --prefix reviewer-core` | exit 0 | [`reviewer-core-typecheck.log`](logs/reviewer-core-typecheck.log) |
| `npm test --prefix reviewer-core` | exit 0; 11 of 11 files, 121 of 121 tests (116 before) | [`reviewer-core-test.log`](logs/reviewer-core-test.log) |
| the new file alone, verbose | 5 of 5 | [`reduce-test-verbose.log`](logs/reduce-test-verbose.log) |
| `pnpm --dir server typecheck` (the server consumes `reviewer-core`) | exit 0 | [`server-typecheck.log`](logs/server-typecheck.log) |
| relative links in `server/docs/architecture.md` | 18 links, 0 broken | [`linkcheck.log`](logs/linkcheck.log) |
| `node scripts/verify-agent-instructions.mjs` | exit 0 | [`verify-agent-instructions.log`](logs/verify-agent-instructions.log) |
| step 03: `pnpm typecheck` in `client/` | exit 0 | [`client-typecheck.log`](logs/client-typecheck.log) |
| step 03: `pnpm lint` in `client/` | exit 0 | [`client-lint.log`](logs/client-lint.log) |
| step 03: `pnpm test` in `client/` | exit 0; 31 of 31 files, 125 of 125 tests (118 before) | [`client-test.log`](logs/client-test.log) |
| step 03: the new file alone, verbose | 7 of 7 | [`conventioncard-test-verbose.log`](logs/conventioncard-test-verbose.log) |

### The test fails when the behaviour breaks

In a scratch copy of `reviewer-core/` (with `server/src` for the vendored
contracts and test mocks, and symlinks to both `node_modules`), the
orchestrator mutated `src/review/reduce.ts`
one change at a time, ran only `test/reduce.test.ts`, and restored the file
before the next mutation. The committed `reduce.ts` was never edited
(`git status` clean for `reviewer-core/src`).

| Mutation | Tests | Log |
| -------- | ----- | --- |
| none (baseline copy) | 5 passed | [`mutation-0-baseline.log`](logs/mutation-0-baseline.log) |
| best verdict wins (`>` → `<` in the verdict rank) | 1 failed | [`mutation-1-verdict-best-wins.log`](logs/mutation-1-verdict-best-wins.log) |
| `Math.round` → `Math.floor` for the mean score | 1 failed | [`mutation-2-score-floor.log`](logs/mutation-2-score-floor.log) |
| empty summaries no longer dropped | 1 failed | [`mutation-3-summary-keeps-empty.log`](logs/mutation-3-summary-keeps-empty.log) |
| no single-partial passthrough | 1 failed | [`mutation-4-no-single-passthrough.log`](logs/mutation-4-no-single-passthrough.log) |
| `sliceDiff` captures every file | 2 failed | [`mutation-5-slice-captures-all.log`](logs/mutation-5-slice-captures-all.log) |
| no synthesized header (returns the raw diff) | 1 failed | [`mutation-6-no-synth-fallback.log`](logs/mutation-6-no-synth-fallback.log) |
| findings concatenated in reverse | 1 failed | [`mutation-7-findings-reversed.log`](logs/mutation-7-findings-reversed.log) |

Every mutation is caught by the new test, and none by the 116 tests that
existed before it (the second check above).

**Step 03, the UI test.** The same method ran in two scratch copies of
`client/`, each with a symlink to its `node_modules`. One copy held the new
test, and the other had it removed. Each mutation of `ConventionCard.tsx` was
applied to both copies. The first copy ran only `ConventionCard.test.tsx`,
and the second ran the 118 tests that existed before step 03. The committed
`ConventionCard.tsx` was never edited (`git diff` is empty for
`client/src`).

| Mutation | New test | 118 earlier tests | Log |
| -------- | -------- | ----------------- | --- |
| none (baseline copy) | 7 passed | 118 passed | [`mutation-ui-0-baseline.log`](logs/mutation-ui-0-baseline.log) |
| rule saved untrimmed | 1 failed | 118 passed | [`mutation-ui-1-rule-not-trimmed.log`](logs/mutation-ui-1-rule-not-trimmed.log) |
| empty rationale saved as `""`, not `null` | 1 failed | 118 passed | [`mutation-ui-2-empty-rationale-kept.log`](logs/mutation-ui-2-empty-rationale-kept.log) |
| Save enabled on a blank rule | 1 failed | 118 passed | [`mutation-ui-3-save-enabled-on-blank-rule.log`](logs/mutation-ui-3-save-enabled-on-blank-rule.log) |
| Accept on an accepted card sends `accepted` | 1 failed | 118 passed | [`mutation-ui-4-accepted-stays-accepted.log`](logs/mutation-ui-4-accepted-stays-accepted.log) |
| Reject on a rejected card sends `rejected` | 1 failed | 118 passed | [`mutation-ui-5-rejected-stays-rejected.log`](logs/mutation-ui-5-rejected-stays-rejected.log) |
| `busy` ignored | 1 failed | 118 passed | [`mutation-ui-6-busy-ignored.log`](logs/mutation-ui-6-busy-ignored.log) |
| evidence always rendered as `<a>` | **7 passed (survives)** | 118 passed | [`mutation-ui-7-evidence-always-link.log`](logs/mutation-ui-7-evidence-always-link.log) |
| include checkbox always shown | 1 failed | 118 passed | [`mutation-ui-8-checkbox-always-shown.log`](logs/mutation-ui-8-checkbox-always-shown.log) |
| Cancel saves | 1 failed | 118 passed | [`mutation-ui-9-cancel-saves.log`](logs/mutation-ui-9-cancel-saves.log) |

The new test catches 8 of the 9 mutations, and the 118 earlier tests catch
none ([`mutations-ui-without-new-test.txt`](logs/mutations-ui-without-new-test.txt)).
Mutation 7 survives because, with no `evidenceHref`, it renders
`<a href={null}>`. An anchor without `href` has no `link` role and shows the
same text, so the test's "no link" assertion still holds. The user sees the
same thing, apart from a hover title and an icon. The orchestrator left the
test as written, as the brief requires, and records the gap here.

## Token usage

Counted as in runs 1 and 2 ([`usage.json`](usage.json)): each subagent's own
transcript, one count per API message id, and each session's
`result.modelUsage`; the wrapper is the session total minus its subagent.
Prices are the list prices in the
[cost report](../../L03-agent-workflow-cost.md#1-where-run-1s-tokens-went);
the reconstruction equals Claude Code's `costUSD` for all three sessions.

| Step | Agent | Model | Input | Output | Cache read | Cache write | Total | Agent USD | Wall time |
| ---- | ----- | ----- | ----: | -----: | ---------: | ----------: | ----: | --------: | --------: |
| 01 | test-writer | sonnet-5-5 | 18 | 3,767 | 188,538 | 32,289 | 224,612 | 0.137 | 43 s |
| 02 | doc-writer | sonnet-5-5 | 10 | 3,971 | 96,877 | 30,265 | 131,123 | 0.125 | 33 s |
| 03 | test-writer (UI) | sonnet-5-5 | 18 | 5,030 | 255,483 | 38,500 | 299,031 | 0.172 | 65 s |
| | **agents** | | **46** | **12,768** | **540,898** | **101,054** | **654,766** | **0.434** | |

Delegation wrappers (3 sonnet-5-5 sessions): 282,670 tokens, $0.362.
Steps 01–02 alone were 543,370 tokens, $0.50. Step 03 alone was 394,066
tokens, $0.30.

**All three sessions: 937,436 tokens, $0.80 API-equivalent.** This is
subscription usage on the owner's `claude.ai` login: real cost, not free. The
dollar figure is a list-price estimate, not a charge. **Billed API calls: 0.**
