# docs/retros/ — workflow retrospectives

Measured retrospectives of multi-agent development runs, written by the
[`workflow-retro`](../../.claude/skills/workflow-retro/SKILL.md) skill. This is
stage 4 of the [SDD workflow](../workflow/spec-driven-development.md#stage-4-the-retro-workflow-retro).

- `YYYY-MM-DD-<run-name>.md` — one file per run: token usage per agent from
  [`scripts/retro-usage.mjs`](../../scripts/retro-usage.mjs), what was hard,
  easy, duplicated or missed, and proposals.
- [`LEDGER.md`](LEDGER.md) — one row per run, to compare runs over time.

**What goes in:** counts, agent types, models, durations, outcomes, and
proposals. **What never goes in:** prompts, message bodies, diff text, secrets,
emails, or absolute home paths. A metric the transcript does not contain is
written `unavailable`, never `0`.

Token counts are Claude Code subscription usage: real plan usage, not free, and
not an invoice. Cost is recorded only when a source states it.
