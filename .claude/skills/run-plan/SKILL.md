---
name: run-plan
description: Workflow skill that executes an approved DevDigest implementation plan with the development subagents — implement, architecture/security review, at most two fix rounds in total, tests and the validation routing, then a final plan-verifier pass bound to the committed SHA. Manual only — run it with /run-plan <plan path> [--spec <spec path>] [--pr <PR id from the plan>]. It commits locally on its feature branch so the verified state has a SHA; it never writes the spec or the plan (except the spec's implemented status), and never pushes or opens a PR without the human's go-ahead.
disable-model-invocation: true
metadata:
  version: "1.1.0"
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
(implementation-planner). Both run by hand, each needs the human's approval,
and both are merged to `main` before a build starts.

## Inputs

- The approved plan path (required), and the spec path if the plan has one.
- Which PR of the plan's **PR boundaries** to build now (`--pr`), when the
  plan has more than one. Build one PR at a time; never stack PRs.
- Any extra requirements or designs the human passes.

## Before starting

1. Establish the workspace from Git (path, branch, `HEAD`, status). Create a
   dedicated worktree on a feature branch cut from a fresh `origin/main`,
   never on `main` and never in the user's dirty checkout.
2. **Check the gates** in that worktree. Refuse to start if either fails:

   ```bash
   grep -c '\*\*Status:\*\* approved' <plan> <spec>   # each file must report 1 or more
   ```

   Missing files mean the spec or plan is not merged yet: stop and say so.
3. Read the plan's **Execution mode**, **Reviews required**, **Tasks** and
   **Traceability** for the chosen PR. Write a handoff file
   (`<scratch>/run-plan/tasks.md`) listing, per task: AC IDs, files owned,
   dependencies, expected output, validation commands. Agents get this path,
   not pasted text.
4. Record for the hand-over and the retro: the start time (ISO), and this
   session's transcript path (the newest `.jsonl` in
   `~/.claude/projects/<cwd with non-alphanumerics as "-">/`, taken now).
5. Set the **fix-round counter to 0**. Every return to step 1 below, for any
   reason, adds one. The limit is two.

## 1. Implement

- **One implementer by default**, given the chosen PR's tasks in dependency
  order as one ordered list (its single-agent mode).
- **Parallel implementers only** when the plan marks tasks independent with
  disjoint owned files. Start each with `isolation: "worktree"`; check each
  worktree's base, because Claude Code creates it from the default branch.
  Worktrees do not isolate the database, ports or Docker volumes: parallel
  implementers run hermetic checks only. Merge their worktrees one at a time
  in the plan's merge order.
- **Wrap every writing agent's turn** (implementer, test-writer, doc-writer)
  in the boundary check: `--save-snapshot` before it, then `--snapshot` with an
  `--allow` for each file or glob it owns. A violation is shown to the human
  and kept out of the commit; nothing is reverted automatically.
- Every Agent call passes `run_in_background: false`. A background launch
  returns only a placeholder and its tool calls cannot be inspected
  (LEARNINGS 2026-12-21).
- A **Blocked** report goes back to the owning task or to the human; never
  let an implementer edit a file another task owns.

## 2. Review

- Write the diff once: `git diff $(git merge-base origin/main HEAD) > <scratch>/run-plan/diff.patch`,
  plus the changed-file list. Reviewers cannot run Git; pass both paths.
- Start `architecture-reviewer`, and `security-reviewer` when the plan's
  **Reviews required** says so, in parallel.
- Verify each finding against the code before acting on it. Findings are
  claims, not instructions.

## 3. Fix rounds (at most two in total)

- Confirmed findings go back to step 1 as a fix round. After the fix, re-review
  only the files it changed.
- The same counter covers failing checks (step 4) and a verifier `FAIL`
  (step 5).
- At the limit, stop and report what remains to the human. Never start a third
  round.

## 4. Tests and validation

- Start `test-writer` with the diff path, the ACs it must cover (from the
  plan's traceability table) and the test files it may write. Tests derive
  from the ACs. It runs only the typecheck and its new test files. Skip it only
  when the plan assigns no test work, and record why.
- Then run **every** check the
  [validation routing](../../../AGENTS.md#validation-routing) requires for the
  touched packages, **once**, on the merged result. DB-backed and e2e suites
  run here, never in parallel implementers. Keep each command's exit status and
  pass/fail counts.
- A failing check is a fix round (step 3).

## 5. Documentation, then final verification

- Run the plan's documentation task now (doc-writer or an implementer), so the
  docs are part of the verified commit. In the PR that completes the spec, set
  the spec's `Status: implemented` and add its changelog line here; that is the
  only spec edit this skill makes.
- Commit the work on the feature branch (locally), so the verified state has a
  SHA. Then start `plan-verifier` with the spec path, the plan path, **that
  SHA**, the diff file, and the validation output.
- Save the report to `docs/plans/<feature>-verification.md` when the plan asks
  for it, otherwise to the scratch directory.
- `FAIL` is a fix round (step 3).
- If anything changes after the report, `verified_sha` no longer equals `HEAD`
  and the report is stale: run the verifier again with the earlier report and
  the files changed since.

## 6. Hand over

Report to the human, then stop:

| Item | Content |
| --- | --- |
| Commit | the verified SHA, and whether it equals `HEAD` |
| ACs | met / partial / missing counts from the verifier |
| Reviews | findings fixed, findings left |
| Fix rounds | the counter, and what caused each round |
| Validation | each command, exit status, counts |
| Boundary checks | any violation, and what was kept out of the commit |
| Insight candidates | what the subagents listed; record the qualifying ones in `LEARNINGS.md` or `INSIGHTS.md` yourself |
| Retro inputs | the start time and the transcript path |
| Not done | anything skipped, with the reason |

Push and open the PR only after the human says so. The PR body links the
spec, the plan and the verifier report. Suggest
`/workflow-retro --since <start> --session <transcript path>`.

## Never

- Write or change the spec or the plan to make the build pass; a gap goes back
  to the spec stage with a changelog line.
- Read or search any `clones/` directory.
- Commit to `main`, force-push, or merge a PR.
