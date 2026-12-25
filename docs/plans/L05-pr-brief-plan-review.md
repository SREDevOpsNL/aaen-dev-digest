# L05 homework: cross-model review of the PR Brief plan

**Date:** 2026-12-25
**Reviewed:** the first draft of [L05-pr-brief-plan.md](L05-pr-brief-plan.md)
against [SPEC-07](../../specs/07-pr-brief.md) and the source at `208c5bb`.
**Plan written by:** Claude (`implementation-planner`).
**Reviewed by:** OpenAI `gpt-6-astra` through Codex CLI 0.155.1, high reasoning
effort, read-only sandbox. It ran no build and no test.
**Verdict:** approve with changes. No blockers, 10 important findings, 1 minor.

The orchestrating session checked each finding against the source. All 11 were
real problems, and the planner revised the plan once.

| # | Finding | AC | Result |
| --- | --- | --- | --- |
| 1 | A sync could stamp its write before waiting for the row lock, so a refresh could overwrite the newer head. | 85 | Accepted. The refresh start is now stamped under the lock too. |
| 2 | `getPullRequest` also reads the linked issue, with its own retries, so a slow issue could fail a good refresh. | 31, 94 | Accepted. That read is removed for every caller. |
| 3 | A refresh abandoned at the timeout could still store files after the page had reloaded. | 73, 108, 109 | Accepted. GitHub reads can be aborted, and no commit starts after the deadline. |
| 4 | A save waiting for a row lock could overwrite the old brief after the timeout. | 73, 77 | Accepted. The wait is limited, and the deadline is checked again before writing. |
| 5 | The sharing key used the known head, so requests for one snapshot might not share a call. | 9, 108 | **Partly accepted.** The key changed. A request whose snapshot does not agree still refreshes first (AC-94) and never joins a generation for the old one. |
| 6 | Blast and intent were read again from current data, which could mix two snapshots. | 24, 27, 89, 97 | Accepted. Both use the captured snapshot. |
| 7 | One text with a special token switches the shared tokenizer to estimates for the whole process. | 39, 45 | **Accepted with a different fix.** The cause is fixed in the tokenizer adapter, not worked around in the brief. |
| 8 | `parseWithRepair` accepts fenced or embedded JSON, so invalid JSON would pass. | 71 | Accepted. Strict parsing, for the brief only. |
| 9 | Reloading the PR detail can store a newer snapshot while the brief still looks fresh. | 90, 108 | Accepted. The detail reloads first, then the brief. |
| 10 | The old brief stays clickable while the server may already hold newer files. | 7, 109 | **Accepted with a different fix.** Each click compares snapshots first. Holding back every click for up to 60 seconds was declined. |
| 11 | The browser test's request recorder is lost on reload. | 3, 103 | Accepted. An init script records every request, with a positive control. |

The review found these parts sound: the three snapshot columns, the
transactional replacement, the statistics backfill, the shared line rules, the
"no newline" correction, the price-lookup bypass and the seed patches.

The orchestrator's own check also found four criteria missing from task
checklists (AC-36, AC-37, AC-46, AC-93) and two without a server test (AC-17,
AC-38). The same revision fixed them.
