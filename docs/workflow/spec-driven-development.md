# Spec-driven development (SDD) workflow

How DevDigest builds a feature from a specification. This document is
**client-neutral**: it holds the rules once, for any coding agent. Claude Code
runs them through thin adapters in [`.claude/agents/`](../../.claude/agents/README.md)
and the manual skills [`run-plan`](../../.claude/skills/run-plan/SKILL.md) and
[`workflow-retro`](../../.claude/skills/workflow-retro/SKILL.md); another client
reads this file and runs the same scripts directly.

The course background is in the
[L05 notes](../course-data/L05-spec-driven-development.md). They are reference
material, not a source of truth.

## When to use it

Use the full chain for a feature that spans packages, takes more than a couple
of hours, or changes a contract. Use a plan without a spec for a small fix. The
thresholds are heuristics; when unsure, write the spec, because a gap found in
the spec costs far less than one found in the code.

## The chain and its gates

```mermaid
flowchart LR
    H[Human: requirements] --> SC[spec-creator]
    SC --> G1{{Gate 1: spec approved}}
    G1 --> IP[implementation-planner]
    IP --> G2{{Gate 2: plan approved}}
    G2 --> RP[run-plan]
    RP --> PR[PR → CI → human review]
    PR --> WR[workflow-retro]
```

| Stage | Owner | Input | Output | Gate |
| --- | --- | --- | --- | --- |
| Spec | spec-creator | requirements, designs, constraints | `specs/NN-feature.md` or `<package>/specs/NN-feature.md` | **Human approves** (Status `approved`) |
| Plan | implementation-planner | the approved spec | `docs/plans/<name>-plan.md`, every task tagged with AC IDs | **Human approves** |
| Build | run-plan (orchestrator) | the approved plan | commits on a feature branch, a verifier report | the final verifier `PASS` on the final commit |
| Merge | human | the PR | `main` | CI green, reviews recorded |
| Retro | workflow-retro | the session transcript | `docs/retros/` | none; proposals only |

spec-creator and implementation-planner run by hand, one at a time, so a
human reads each output before the next stage spends tokens on it.

## Stage 1: the spec

The template, status vocabulary and naming rule are in
[`specs/README.md`](../../specs/README.md#template). The rules:

1. **What and why, never how.** No code, no file list, no task order: those
   belong in the plan. Workflow diagrams, service interactions and contracts
   are allowed.
2. **Acceptance criteria in EARS**, each with an ID (`AC-1`, `AC-2`, …), one
   behaviour each, testable, and with a verification hint (unit, integration,
   component, e2e or manual).
3. **Measurable non-functional requirements.** "Fast" is not a requirement;
   "p95 under 200 ms on PR #4" is.
4. **Explicit non-goals**, edge cases, untrusted inputs, and deviations from
   the design, each with its reason.
5. **One clarification round.** The author collects every open question across
   the six categories (data and loading, display and sorting, interactions,
   state and persistence, feedback, edge cases) and asks them together. A
   question that stays open is written as `[NEEDS CLARIFICATION: …]`; an
   approved spec has none.
6. **Size:** a few pages. If it swells, split the feature.
7. **Versioning:** one spec per feature, in Git, committed before the code.
   Change the same file rather than creating `-v2`, and add a line to its
   changelog.
8. **Self-check before handing over:** every user story has at least one AC,
   every AC is atomic and testable, nothing contradicts, and every non-goal is
   explicit.

### The write boundary is a script, not a prompt

The spec author is told to write only `specs/**` and `<package>/specs/**`. A
prompt rule is not a permission. After every spec-author turn, the orchestrator
runs:

```bash
node scripts/check-changed-paths.mjs --base origin/main --allow 'specs/**' --allow '*/specs/**'
```

It lists every changed, staged and untracked file against the base and exits
non-zero if any path is outside the allowed globs. A non-zero exit rejects the
output: the orchestrator reverts the stray files and does not commit.

## Stage 2: the plan

- Verify the requirements first: restate each AC, and ask about anything
  unclear or contradictory before planning.
- Ask the human whether to run single-agent or multi-agent. **Single agent is
  the default.**
- Every task names its **AC IDs**, the **files it owns**, its **dependencies**,
  its **expected output** and its **validation commands**.
- Every AC maps to at least one task and one test. The plan ends with the
  AC → task → test table.
- Parallel tasks are allowed only when the plan shows they own disjoint files
  and do not depend on each other. Give their merge order.
- State the PR boundaries. Each PR carries the tests for the ACs it implements.
- Without a spec, the planner works from a brief and says so.

## Stage 3: the build (`run-plan`)

```mermaid
flowchart LR
    I[implement] --> R[architecture review<br/>+ security review when named]
    R --> F{findings?}
    F -- yes, round ≤ 2 --> I
    F -- no --> T[test-writer + validation routing]
    T --> V[final plan-verifier]
    V -- FAIL --> I
    V -- PASS on HEAD --> PR[open PR]
```

1. **Implement.** One implementer by default. Parallel implementers only for
   tasks the plan marks independent, each in its own Git worktree with its
   owned files. Worktrees do not isolate the database, ports or Docker volumes,
   so parallel implementers run hermetic checks only.
2. **Review.** architecture-reviewer, plus security-reviewer when the plan
   names it, on the changed files only.
3. **Fix loop**, at most two rounds. A finding left after round two goes to the
   human, not into a third round.
4. **Tests and validation.** test-writer covers the ACs; then the orchestrator
   runs every check the [validation routing](../../AGENTS.md#validation-routing)
   requires, once, on the merged result. DB-backed and e2e suites run here.
5. **Final verification.** plan-verifier checks every AC against the final
   commit and writes `verified_sha` at the top of its report. **A report whose
   `verified_sha` is not the current `HEAD` is stale.** A later change requires
   another verifier pass, limited to the changed files and the ACs they touch.
6. **PR.** The PR body links the spec, the plan and the verifier report.

A gap found during the build goes back into the spec first, with a changelog
line, then into code.

## Stage 4: the retro (`workflow-retro`)

Run by hand after a multi-agent run. It reports, per agent and in total:

| Metric | Source |
| --- | --- |
| model | the transcript's `message.model` |
| input, output, cache creation, cache read tokens | the transcript's `usage` blocks, subagents included |
| tool calls | `tool_use` blocks |
| duration and parallel wall time | message timestamps |
| agent runs, fix rounds, verification outcome | the delegation calls and the verifier report |
| cost | only when a source states it |

**A metric the transcript lacks is `unavailable`, never `0`.** Persisted output
holds counts, names and proposals only: never message bodies, prompts, secrets,
emails or absolute home paths. The numbers come from
[`scripts/retro-usage.mjs`](../../scripts/retro-usage.mjs), and each run lands in
[`docs/retros/`](../retros/README.md) with a row in its
[ledger](../retros/LEDGER.md).

## Related

- [Agents README](../../.claude/agents/README.md): roles, handoffs, enforcement.
- [Validation routing](../../AGENTS.md#validation-routing).
- [L03 agent-workflow cost report](../plans/L03-agent-workflow-cost.md).
