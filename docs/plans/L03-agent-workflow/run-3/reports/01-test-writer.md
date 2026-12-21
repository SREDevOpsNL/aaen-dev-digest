**Tests added**

I added one file, `<worktree>/reviewer-core/test/reduce.test.ts`. It has 5 tests.
- `reduceReviews` with a single partial returns the same object (`toBe`).
- `reduceReviews` with several partials:
  - Findings are concatenated in order (f1, f2, f3).
  - The worst verdict wins: request_changes beats comment and approve.
  - The score is the mean of 90, 45 and 60, which is 65.
  - Summaries are joined with a space, and an empty summary is dropped ("first third").
  - A second case with two partials pins comment over approve, and a mean of 10.5 rounding up to 11.
- `sliceDiff` returns only the named file's `diff --git` section. The test checks `+beta` is present, `+alpha` is absent, and the slice starts at the b.ts header.
- `sliceDiff` returns the synthesized three-line header when the file is in `diff.files` but not in the raw text.
- `sliceDiff` returns the whole raw diff when the path is unknown.

**Validation**
- `npm run typecheck --prefix reviewer-core` exited 0 with no errors.
- `npm test --prefix reviewer-core` exited 0. All 11 test files passed, 121 tests passed, and none failed or were skipped. 5 of those 121 are the new tests.

**Defects found**

None asserted. I noticed two things that I did not test, because they would assert something the code may not intend:
- `reviewer-core/src/review/reduce.ts:63-64`: `sliceDiff` matches with `line.includes('b/' + path)`. That is a substring test, so a path can also match a longer path that contains it. For example, `src/a.ts` would also capture a `diff --git a/src/a.ts.bak b/src/a.ts.bak` section. I did not run this; it is from reading the code.
- `reduce.ts:50-52`: the `partials.length ? … : 0` guard is only reachable with an empty array. An empty array gives verdict approve, score 0, empty summary and no findings. That is an odd combination, since 0 is the lowest score and sits next to an approve verdict.

**Not covered**
- Empty-array `reduceReviews` and the substring path match above, for the reason given there.
- `scoreFromFindings`, which is in the same file but outside the task. Check whether other tests already cover it.
- The call sites in `run.ts` and the server re-export. The existing `run.test.ts` covers the map-reduce path for cost only.
