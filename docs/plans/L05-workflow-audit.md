# L05 Step 3: audit of the SDD agent workflow

**Date:** 2026-12-24 · **Base:** `main` at `83a5c84` (Steps 1 and 2 merged) ·
**Plan:** [L05 implementation plan](L05-implementation-plan.md), Step 3

## How the audit ran

The lab (Part 3, step 1d of the
[L05 notes](../course-data/L05-spec-driven-development.md)) asks for an audit
of the whole chain in a **new chat**, so the reviewer carries none of the
author's assumptions. Here it ran as a fresh general-purpose subagent with no
conversation context, read-only, given the lab's audit prompt adapted to this
repository. It read:
- the [SDD workflow](../workflow/spec-driven-development.md) and the spec template;
- all nine agent definitions and the agents README;
- `run-plan`, `workflow-retro` and `pr-self-review`;
- both SDD scripts and the root `AGENTS.md`.

It used 120,691 tokens and 15 tool calls over about 3 minutes (subscription
usage).

The orchestrating session checked every claim against the files before
acting. Confirmed by direct reads:
- `e2e/specs/README.md:3-5` ("a flow file is both the intent and the test");
- `test-writer.md` told it to run **all** routing checks;
- `route-diff.mjs` `checksFor` had no `mcp/` branch;
- the curated-file sizes (97,050 bytes for server work);
- the stale model row in the agents README.

One reported contradiction was a misreading: the agents README's "step 4" was
the implementer, so a `FAIL` did go back to implementation.

## Outcomes

| # | Recommendation (severity) | Outcome | What changed |
| --- | --- | --- | --- |
| 1 | The write-boundary check counts changes already in the checkout and later `main` commits, and the rule told the orchestrator to revert (high) | **Applied** | `check-changed-paths.mjs` diffs against the **merge-base**, adds `--save-snapshot` / `--snapshot` so only the turn's own changes count, and never reverts: violations are reported and kept out of the commit. 4 new tests. |
| 2 | `*/specs/**` lets spec-creator write executable `e2e/specs/*.flow.json` (medium) | **Applied** | Explicit package globs plus `e2e/specs/**/*.md`, in the workflow doc and spec-creator; a test proves flows are excluded. |
| 3 | Full validation runs twice, by test-writer and then the orchestrator (high) | **Applied** | test-writer runs the typecheck and its new tests only; the orchestrator's run is the single full one. |
| 4 | One validation runner with short output, used by every agent (high, cost) | **Open — your decision** | See below. |
| 5 | Every agent reads about 97 KB of LEARNINGS/INSIGHTS in full (high, cost) | **Open — your decision** | See below. |
| 6 | Reviewers and verifier get file names but no diff, and cannot run Git (medium) | **Applied** | `run-plan` writes `git diff <merge-base>` to a file once and passes its path; reviewer descriptions ask for it. |
| 7 | Nothing decides when security review runs (medium) | **Applied** | The planner outputs **Reviews required** per PR: security when the spec has untrusted inputs, or routes, data access, prompts or secrets change. |
| 8 | Fix loops for failing checks and verifier `FAIL` were unbounded (medium) | **Applied** | One counter, **at most two fix rounds in total**, whatever the cause; each fix is re-reviewed. |
| 9 | doc-writer ran after verification (making it stale), and nobody set the spec to `implemented` (medium) | **Applied** | Docs are a plan task run **before** the final verification; the PR that completes a spec sets `Status: implemented` in that task. |
| 10 | Plan approval cannot be checked, and the plan may not be in the build worktree (medium) | **Applied** | The plan starts at `**Status:** draft`. Spec and plan merge to `main` before a build. `run-plan` greps both for `**Status:** approved` and refuses otherwise. |
| 11 | spec-creator preloads "how" skills (13 KB: zod, onion, frontend); test-writer preloads 19 KB of React testing for server-only work (medium, cost) | **Open — your decision** | See below. |
| 12 | spec-creator round 2 starts cold and guesses its round (medium) | **Applied** | The caller states `Round: 1/2`, and resumes the same agent when the client allows. |
| 13 | The spec stage has no written procedure (low) | **Applied (as a checklist)** | An 8-step checklist in the workflow doc instead of a new skill. |
| 14 | The retro may pick a later session's transcript (medium) | **Applied** | `run-plan` records the start time and transcript path in its hand-over, and `workflow-retro` accepts `--session` explicitly. |
| 15 | "Record insights at the end of every task" conflicts with file ownership (low) | **Applied** | Subagents list insight candidates; the orchestrator records them (root `AGENTS.md`, implementer, test-writer, `run-plan`). |
| 16 | Reuse the path check for the writing agents (low) | **Applied** | `run-plan` wraps implementer, test-writer and doc-writer turns with their owned files allowed. |
| 17 | Run verifier re-checks on Sonnet (low, cost) | **Open — your decision** | See below. |

### Contradictions

| Contradiction | Outcome |
| --- | --- |
| test-writer "before review" and architecture-reviewer "after tests" vs `run-plan` (review, then tests) | **Fixed**: both descriptions now match `run-plan`. |
| `run-plan` "never commits" vs committing locally for a SHA | **Fixed**: it commits locally on its feature branch; it never pushes or opens a PR without the human. |
| `run-plan` gives one implementer every task vs "you carry out one task" | **Fixed**: the implementer accepts an ordered list in single-agent mode. |
| Agents README: `FAIL` goes back to "step 4" | **Not a contradiction** (step 4 was the implementer); the section is rewritten anyway. |
| test-writer "runs all checks" vs the orchestrator running them "once" | **Fixed** (recommendation 3). |
| `AGENTS.md` routes `mcp/` checks, `route-diff.mjs` does not | **Fixed**: an `mcp/` branch, and changes to the SDD scripts now re-run their tests; 2 new tests. |
| doc-writer after the verifier vs "a later change makes the report stale" | **Fixed** (recommendation 9). |
| Model row omits spec-creator | **Fixed**. |

## Open: four cost trade-offs for your decision

These change conventions beyond this workflow, so they are not applied
without you.

1. **A validation runner (rec. 4).** One script, built on `route-diff`'s
   `checksFor`, that runs the routed checks and prints only the exit status,
   counts and the first failing excerpt. L03 measured that targeted checks
   alone cut implementer tokens by 37%. The cost is new code that every
   package's checks then depend on.
2. **Quoted insights instead of full reads (rec. 5).** The planner quotes the
   relevant LEARNINGS/INSIGHTS entries per task, and the other agents read
   only those. That is about 24k tokens per agent for server work. It changes
   the root `AGENTS.md` rule "read in full", which applies to every agent.
3. **Leaner preloads (rec. 11).** Drop zod, onion-architecture and
   frontend-ui-architecture from spec-creator; the lab itself recommended
   adding zod for contract shapes. Have test-writer read the React testing
   skill only for client tests.
4. **Sonnet for verifier re-checks (rec. 17).** Only for re-checks where most
   rows are `carried`. The first full verification stays on Opus.

## Verification of this step

- `node --test scripts/check-changed-paths.test.mjs`: 12/12.
- `node --test .claude/skills/pr-self-review/scripts/route-diff.test.mjs`: 12/12.
- `node --test scripts/retro-usage.test.mjs`: 10/10.
- `node scripts/verify-agent-instructions.mjs`: passes.
- All relative links resolve.
