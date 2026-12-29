# Workflow retro ledger

One row per run, appended by [`workflow-retro`](../../.claude/skills/workflow-retro/SKILL.md).
`unavailable` means the transcript did not contain the metric; it is not zero.

| Date | Run | Retro | Models | Agent runs | Input | Output | Cache write | Cache read | Tool calls | Agent wall time (s) | Fix rounds | Verification | Cost (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-24 | SPEC-06 spec stage | [retro](2026-12-24-spec-06-spec-creator.md) | claude-opus-5-5 | 0 | 22 | 24410 | 76002 | 435389 | 16 | unavailable | 0 | unavailable | 1.86 (API-equivalent) |
| 2026-12-24 | L05 6a run-plan (backend, #107) | [retro](2026-12-25-l05-project-context-build.md) | claude-opus-5-5, claude-sonnet-5-6 | 6 | 518 | 351652 | 2622507 | 36239623 | 457 | 2575 | 3 | PASS | unavailable |
| 2026-12-25 | L05 6b run-plan (UI, #108) | [retro](2026-12-25-l05-project-context-build.md) | claude-opus-5-5, claude-sonnet-5-6 | 6 | 388 | 267127 | 1598748 | 26343344 | 318 | 1835 | 3 | PASS | unavailable |
| 2026-12-25 | L05 6c run-plan (e2e + docs, #109) | [retro](2026-12-25-l05-project-context-build.md) | claude-opus-5-5, claude-sonnet-5-6 | 5 | 428 | 208048 | 1344497 | 25087758 | 389 | 1622 | unavailable | PASS | unavailable |
| 2026-12-26 | L05 PR Brief run-plan (T1 to T10, #112) | [retro](2026-12-26-l05-pr-brief-build.md) | claude-opus-5-6, claude-sonnet-5-6 | 15 | 886 | 1003643 | 8819074 | 104010820 | 1228 | 60489 (12524 active) | 3 | PASS | unavailable |
