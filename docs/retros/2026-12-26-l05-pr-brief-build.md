# Retro: L05 PR Why + Risk Brief build (`/run-plan`)

**Run:** the L05 homework build, one `/run-plan` of the
[PR Brief plan](../plans/L05-pr-brief-plan.md) against
[SPEC-07](../../specs/07-pr-brief.md), tasks T1 to T10 in one PR
([SREDevOpsNL/aaen-dev-digest#112](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/112)).

**Window:** 2026-12-25 20:08:26 to 2026-12-26 13:00:25 CET, from the start of the
build to the commit of the [final verification report](../plans/L05-pr-brief-verification.md).
The spec and plan stages before it, and the paid demo after it, are not counted.

## Measured (`scripts/retro-usage.mjs`)

| Agent | Work | Models | Input | Output | Cache write | Cache read | Tool calls | Duration (s) | Active (s) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| main | orchestrator | claude-opus-5-6 | 202 | 106,487 | 675,030 | 32,274,327 | 117 | 60,711 | unavailable |
| implementer | T1 and its fixes | claude-sonnet-5-6 | 82 | 92,880 | 460,631 | 6,442,951 | 101 | 1,787 | 1,787 |
| implementer | T2 to T4 | claude-sonnet-5-6 | 93 | 133,319 | 1,148,379 | 11,555,055 | 96 | 2,287 | 2,287 |
| implementer | T5, T6 | claude-sonnet-5-6 | 96 | 169,120 | 733,734 | 16,462,424 | 125 | 48,709 | 2,428 |
| implementer | T7, T8 | claude-sonnet-5-6 | 51 | 105,477 | 330,149 | 6,282,071 | 74 | 3,517 | 1,093 |
| implementer | T9 | claude-sonnet-5-6 | 69 | 45,489 | 192,914 | 4,810,700 | 52 | 5,210 | 1,633 |
| implementer | fix round 2 | claude-sonnet-5-6 | 52 | 48,193 | 216,901 | 4,277,469 | 55 | 7,206 | 947 |
| implementer | fix round 3 | claude-sonnet-5-6 | 42 | 25,707 | 148,189 | 2,207,947 | 41 | 9,433 | 546 |
| architecture-reviewer | T1 | claude-opus-5-6 | 16 | 26,757 | 389,696 | 537,657 | 39 | 1,066 | 245 |
| architecture-reviewer | whole change | claude-opus-5-6 | 39 | 53,489 | 1,562,087 | 5,568,176 | 138 | 5,905 | 527 |
| security-reviewer | T1 | claude-sonnet-5-6 | 19 | 12,544 | 210,262 | 531,655 | 27 | 1,046 | 98 |
| security-reviewer | whole change | claude-sonnet-5-6 | 29 | 22,674 | 710,792 | 1,493,698 | 32 | 5,897 | 180 |
| test-writer | test gaps | claude-sonnet-5-6 | 29 | 26,779 | 289,564 | 2,914,576 | 45 | 6,016 | 769 |
| doc-writer | T10 | claude-sonnet-5-6 | 21 | 43,036 | 326,383 | 2,333,000 | 147 | 7,610 | 290 |
| plan-verifier | both verifications | claude-opus-5-6 | 35 | 87,077 | 1,107,833 | 4,785,467 | 123 | 2,015 | 663 |
| spec-creator | AC-97 wording | claude-opus-5-6 | 11 | 4,615 | 316,530 | 1,533,647 | 16 | 8,961 | 74 |

- Totals: input 886, output 1,003,643, cache write 8,819,074, cache read 104,010,820 (cache-read share 0.922). Tool calls 1,228.
- Agent runs: 15, depth 1. A resumed agent counts once.
- Script time: agents 116,665 s summed, 60,489 s wall clock. **These are not working time.** They include the overnight pause and the waits between an agent's turns.
- Active time: agents 13,567 s summed, 12,524 s wall clock. Computed for this retro from the same transcripts, leaving out every gap of 10 minutes or more. Shorter waits are still in it, and a single command longer than that would be left out.
- Fix rounds: 3. The limit is 2; the human approved the third. Verification: FAIL on `7c65cce`, then PASS on `f9b469a` (112/112 ACs, 133/138 plan rows met, 5 process rows that could not be verified).
- Cost: unavailable (subscription).

## Assessment

- **Hard:**
  - **Fix round 1 (T1):** the architecture review found five points to fix, among them start stamps that were not ordered against stored ones. The security review found that a NUL byte in GitHub text would pin a PR to its old snapshot.
  - **Fix round 2 (whole change):** two client warnings on failed or paused reloads, a quadratic regular expression, and smaller items.
  - **Fix round 3:** the first verification failed on AC-97, AC-44 and one time-limited test. **The orchestrator caused the AC-97 gap:** its round 2 request for a new save rule contradicted the criterion as written, and nobody compared the request with the spec. AC-44 was a real omission that both reviewers had missed.
  - **T4 speed:** building a request for a hostile PR blocked the event loop for 6 to 8 s. This was noticed only after T5 was committed, and needed a separate commit (`aa760ae`).
  - The T5/T6 implementer had the most failed tool calls (7), mostly typecheck and test runs while it was still working. Four of the whole-change architecture reviewer's 5 failed calls were reads of files that do not exist.
- **Easy:** T7/T8 had no failed tool call. The doc-writer needed 290 s of active time. The last round's reviews found nothing.
- **Duplicated:**
  - **Rebuilt context is the largest avoidable amount.** Twelve times, an agent's turn wrote more than 100,000 tokens to the cache while reading almost nothing from it: 3.83 M tokens, 43% of all cache writes. Most of these came when an agent was resumed after a wait. The architecture reviewer wrote 532,559 tokens again to review a 24 KB patch.
  - Ten agents opened the task cards, nine the plan and eight the spec with the `Read` tool. That is by design (handoff by path).
- **Missed:**
  - The implementer of T4 had no speed limit for hostile input in its card.
  - Reviewers were not asked to check fix requests against the criteria they touch.

## Against the previous retro's proposals

| Proposal ([2026-12-25](2026-12-25-l05-project-context-build.md)) | Here |
| --- | --- |
| Fresh implementer per fix round | Used in rounds 2 and 3: 4.3 M and 2.2 M cache read. The orchestrator still read 32.3 M in this one session, against 13.5 to 15.8 M per session before, for a larger PR. |
| Timing tests out of the default run | Not fully: one time-limited test still reached the first verification and failed it. |
| Browser flows on the production build before pushing | Done: 17 of 17 locally, and CI needed no rerun. |

## Proposals

1. **Start a new reviewer for a small fix instead of resuming the old one after a wait.** Give it the fix patch, the findings and the changed files. Resume only at once, or when the earlier reading is really needed. Metric: cache writes with almost no cache read (3.83 M here).
2. **Compare every fix request with the criteria it touches before sending it.** Name the AC IDs in the request; if the wording would no longer hold, ask the human first. Metric: fix rounds (3 here; without the AC-97 gap the third round would have been smaller, not absent).
3. **Give each task that handles untrusted text a size and time limit in its card,** measured on a hostile input. Metric: performance fixes after a task is committed (`aa760ae`, and the regular expression in round 2).
4. **Report active time in `scripts/retro-usage.mjs`.** The present duration includes nights and waits: 60,489 s against 12,524 s here. Metric: the wall-time column of the ledger.
5. **Split a build of this size into two PRs, each with its own session.** T1 to T6 and T7 to T10 are natural halves. Metric: orchestrator cache read (32.3 M).

None of these proposals is applied by this retro.
