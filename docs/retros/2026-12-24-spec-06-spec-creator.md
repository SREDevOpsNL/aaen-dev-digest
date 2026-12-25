# Retro: SPEC-06 spec stage (spec-creator, two rounds)

**Run:** L05 Step 4, `spec-creator` writing [SPEC-06](../../specs/06-project-context.md) ·
**Window:** 2026-12-24 20:31:20–20:36:19 UTC, both rounds, including the human's answer time ·
**How it ran:** headless `claude -p --agent spec-creator` in the Step 4 worktree; round 2
resumed the round-1 session (`--resume`), so the agent kept its reading in context.

## Measured (`scripts/retro-usage.mjs`)

| Agent | Role | Models | Input | Output | Cache write | Cache read | Tool calls | Duration (s) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| spec-creator | headless main session | claude-opus-5-5 | 22 | 24,410 | 76,002 | 435,389 | 16 | 299 |

- Cache-read share 0.851. Agent runs: 0 (spec-creator cannot start subagents; no research was needed).
- Fix rounds: 0. Verification: unavailable (no verifier at the spec stage; the human approves).
- Cost: $1.86 **API-equivalent**, as `claude -p` reported it ($0.67 round 1, 15 turns; $1.18 round 2, 3 turns). Not a billed amount.
- Boundary check: `check-changed-paths.mjs` with the snapshot and the spec globs, after each round: round 1 changed 0 paths; round 2 changed 2, both allowed.

## Assessment

- **Easy:** round 2 took 3 turns and wrote the spec in one pass, because it was resumed rather than restarted (audit recommendation 12). It did not re-read anything.
- **Hard:** nothing stalled or was denied. Round 1 spent 15 turns reading the workflow, template, plan decisions, design sections and four curated files.
- **Duplicated:** none inside the run. The orchestrator had already read the same plan decisions to write the brief; a context pack would only save the agent's reads, not the orchestrator's.
- **Missed:** the reusable-loading constraint arrived after round 1 had started, so it was added in round 2. It changed no round-1 answer.
- **Defect found in review:** one wrong cross-reference (Non-goals cited AC-50 instead of AC-53), corrected by the orchestrator.

## Proposals

1. Keep resuming round 2 instead of restarting (moves round-2 turns and cache writes). Measured here: 3 turns.
2. Output tokens dominate the cost (24k output on Opus). For a spec this size that is expected; no model change proposed until the Step 7 retro compares stages.
3. The cost trade-offs deferred from the audit (validation runner, quoted insights, leaner preloads, Sonnet re-checks) do not apply to this stage, except leaner preloads: re-measure after Step 7.
