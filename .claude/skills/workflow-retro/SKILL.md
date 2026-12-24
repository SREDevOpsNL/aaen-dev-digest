---
name: workflow-retro
description: Workflow skill for a retrospective after a multi-agent DevDigest run — token usage per agent (input, output, cache write, cache read) including nested subagents, models, tool calls, duration and parallel wall time, fix rounds, verification outcome, plus what was hard, easy, duplicated or missed, and proposals. Writes a redacted retro file and a ledger row under docs/retros/. Manual only — run it with /workflow-retro [--session <transcript>] [--since <ISO start>] [--fix-rounds N] [--verification PASS|FAIL] [<short run name>].
disable-model-invocation: true
metadata:
  version: "1.0.0"
  type: workflow
---

# Workflow retro

Stage 4 of the
[SDD workflow](../../../docs/workflow/spec-driven-development.md#stage-4-the-retro-workflow-retro).
Run it by hand after a multi-agent run (`/run-plan`, a spec round, an audit).
No hook triggers it. It writes only under `docs/retros/` and never commits.

## 1. Measure (deterministic)

Use the transcript path and start time from `/run-plan`'s hand-over when the
user passes them (`--session`, `--since`): the run may have happened in an
earlier session than this one. Otherwise, find this session's transcript.
Claude Code stores it at
`~/.claude/projects/<cwd with every non-alphanumeric character replaced by "-">/<session-id>.jsonl`;
the current session is the newest `.jsonl` there:

```bash
ls -t ~/.claude/projects/"$(pwd | sed 's/[^A-Za-z0-9]/-/g')"/*.jsonl | head -1
```

If the session was started in another directory (for example the main
checkout rather than a worktree), use that directory's folder. Then run, from
the repository root:

```bash
node scripts/retro-usage.mjs --session <transcript> --since <run start ISO> \
  [--fix-rounds N] [--verification PASS|FAIL] --format md
```

- `--since` limits the report to this run; take it from `/run-plan`'s start
  time, or from the user. Without it the whole session is counted; say so.
- Pass `--fix-rounds` and `--verification` only when you know them from the
  run; otherwise they print `unavailable`. **Never write 0 for a metric you do
  not have.**
- Cost is `unavailable` on a subscription unless the user gives a figure
  (`--cost-usd`). Do not invent an API-equivalent price.
- The script counts usage once per API message (Claude Code repeats it on
  every content-block line), includes nested subagents, and never prints
  message bodies.

If the transcript cannot be found, say so and fall back to what this
conversation shows; mark every number you cannot see as `unavailable`.

## 2. Assess (from the conversation)

For each agent that ran, in order:

- **Hard:** where it stalled, retried, was denied, or needed a fix round.
- **Easy:** where it finished in one pass.
- **Duplicated:** files or facts several agents read or derived again (a
  candidate for a shared context pack).
- **Missed:** information it lacked that the handoff could have given.

Cite the evidence (a tool result, a finding, a count), not impressions.

## 3. Propose

Up to five proposals, each with the metric it should move: model choice per
agent, fewer or merged agents, fewer stages, earlier or later tests, a shared
pre-read, a clearer handoff. Proposals are suggestions; none is applied by this
skill.

## 4. Write (redacted)

1. `docs/retros/YYYY-MM-DD-<run-name>.md`: the run name, window, the
   script's table and totals, sections 2 and 3.
2. One row appended to `docs/retros/LEDGER.md`, in its column order.

**Before saving**, check both files: no prompts, message bodies, diff text,
secrets, emails, or absolute home paths. Paths are repository-relative.
`grep -nE '/home/|/Users/|@[A-Za-z0-9.-]+\.[a-z]{2,}|ghp_|sk-' <files>`
must print nothing.

## 5. Report

In the chat: the totals line, the three most expensive agents, the proposals,
and the two file paths. Committing the retro is the human's call.
