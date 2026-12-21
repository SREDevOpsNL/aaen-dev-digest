# Engineering Insights

## What Works

- **2026-09-28** — Provider-reported cost and estimated cost remain distinct fields through map-reduce aggregation. Evidence: `reviewer-core/src/review/run.ts:188`.

## What Doesn't Work

- **2026-10-21** — HW2 Gate 3 slot `x-18-without-1` failed with HTTP 429,
  and the cause could not be determined: the engine had kept only the status
  and the message, so OpenRouter-level and DeepInfra-level limiting were
  indistinguishable. Failed experiment attempts now carry a sanitized
  `errorDetail`. Details:
  [`LEARNINGS.md`](LEARNINGS.md#codebase-patterns--tool--library-notes)
  (2026-10-21, both entries).

- **2026-12-21** — `sliceDiff` selects a file's section of the raw diff by
  substring, so a path also captures the section of any file whose path
  extends it: `sliceDiff(diff, 'src/a.ts')` on a diff that changes
  `src/a.ts` and `src/a.ts.bak` returned both sections. In a map-reduce
  review, that file's per-file call then sees the other file's hunks too.
  Before L03 run 3, no test named `reduceReviews` or `sliceDiff`: seven
  mutations of `reduce.ts` (worst verdict, rounding, summary join,
  single-partial passthrough, slicing, synthesized header, finding order)
  all left the 116 existing tests green. `test/reduce.test.ts` now pins the
  intended behaviour but deliberately not this edge; fix it by matching the
  header's exact `b/<path>` token, with a test. Evidence:
  `reviewer-core/src/review/reduce.ts:63-64` (`sliceDiff`);
  `docs/plans/L03-agent-workflow/run-3/README.md` (`What the orchestrator
  checked`, `logs/mutations-without-new-test.txt`).

## Codebase Patterns & Tool / Library Notes

## Decisions

## Recurring Errors & Fixes

## Session Notes

## Open Questions
