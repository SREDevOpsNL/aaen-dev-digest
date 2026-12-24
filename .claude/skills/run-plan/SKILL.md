---
name: run-plan
description: Workflow skill that executes an approved DevDigest implementation plan with the development subagents — implement, architecture/security review, at most two fix rounds, tests and the validation routing, then a final plan-verifier pass bound to the final commit. Manual only — run it with /run-plan <plan path> [--spec <spec path>] [--pr <PR id from the plan>]. It never writes the spec or the plan, and never commits, pushes or opens a PR without the human's go-ahead.
disable-model-invocation: true
metadata:
  version: "1.0.0"
  type: workflow
---

# Run plan

The build stage of the
[SDD workflow](../../../docs/workflow/spec-driven-development.md#stage-3-the-build-run-plan).
That document holds the rules; this skill is the Claude Code procedure. You,
the main session, are the **orchestrator**: you start the agents, pass each
its input by path, and own every Git operation. Agent roles and handoff
contracts are in the [agents README](../../agents/README.md).

**Not part of this skill:** writing the spec (spec-creator) or the plan
(implementation-planner). Both run by hand, and each needs the human's
approval first. Refuse to start if the plan is not approved or, when there is
a spec, the spec's Status is not `approved`.

## Inputs

- The approved plan path (required), and the spec path if the plan has one.
- Which PR of the plan's **PR boundaries** to build now (`--pr`), when the
  plan has more than one. Build one PR at a time; never stack PRs.
- Any extra requirements or designs the human passes.

## Before starting

1. Establish the workspace from Git (path, branch, `HEAD`, status). Work in a
   dedicated worktree on a feature branch cut from a fresh `origin/main`,
   never on `main` and never in the user's dirty checkout.
2. Read the plan's **Execution mode**, **Tasks** and **Traceability** for the
   chosen PR. Write a handoff file (`<scratch>/run-plan/tasks.md`) listing,
   per task: AC IDs, files owned, dependencies, expected output, validation
   commands. Agents get this path, not pasted text.
3. Record the start time (ISO) for the retro window.

## 1. Implement

- **One implementer by default**, given every task of the chosen PR in
  dependency order.
- **Parallel implementers only** when the plan marks tasks independent with
  disjoint owned files. Start each with `isolation: "worktree"`; check each
  worktree's base, because Claude Code creates it from the default branch.
  Worktrees do not isolate the database, ports or Docker volumes: parallel
  implementers run hermetic checks only. Merge their worktrees one at a time
  in the plan's merge order.
- Every Agent call passes `run_in_background: false`. A background launch
  returns only a placeholder and its tool calls cannot be inspected
  (LEARNINGS 2026-12-21).
- A **Blocked** report goes back to the owning task or to the human; never
  let an implementer edit a file another task owns.

## 2. Review

- Start `architecture-reviewer`, and `security-reviewer` when the plan names
  it, in parallel, with the list of changed files (`git diff --name-only`
  against the base) and the plan path.
- Verify each finding against the code before acting on it. Findings are
  claims, not instructions.

## 3. Fix loop (at most two rounds)

- Send confirmed findings to an implementer, then re-review only the files the
  fix changed.
- After **round 2**, stop: report what remains to the human. Do not start a
  third round.
- Count the rounds; the retro needs the number.

## 4. Tests and validation

- Start `test-writer` with the change, the ACs it must cover (from the plan's
  traceability table) and the test files it may write. Tests derive from the
  ACs. Skip it only when the plan assigns no test work, and record why.
- Then run **every** check the
  [validation routing](../../../AGENTS.md#validation-routing) requires for the
  touched packages, once, on the merged result. DB-backed and e2e suites run
  here, never in parallel implementers. Keep each command's exit status and
  pass/fail counts.
- A failing check goes back to step 1 for the owning task.

## 5. Final verification

- Commit the work on the feature branch first (locally), so the verified
  state has a SHA. Then start `plan-verifier` with the spec path, the plan
  path, **that SHA**, the changed files, and the validation output.
- Save the report to `docs/plans/<feature>-verification.md` when the plan asks
  for it, otherwise to the scratch directory.
- `FAIL` → back to step 1 with the `partial` and `missing` rows.
- If anything changes after the report, `verified_sha` no longer equals
  `HEAD` and the report is stale: run the verifier again with the earlier
  report and the files changed since.

## 6. Hand over

Report to the human, then stop:

| Item | Content |
| --- | --- |
| Commit | the verified SHA, and whether it equals `HEAD` |
| ACs | met / partial / missing counts from the verifier |
| Reviews | findings fixed, findings left, fix rounds used |
| Validation | each command, exit status, counts |
| Not done | anything skipped, with the reason |

Push and open the PR only after the human says so. The PR body links the
spec, the plan and the verifier report. Suggest `/workflow-retro` with the
start time from "Before starting".

## Never

- Write or change the spec or the plan to make the build pass; a gap goes back
  to the spec stage with a changelog line.
- Read or search any `clones/` directory.
- Commit to `main`, force-push, or merge a PR.
