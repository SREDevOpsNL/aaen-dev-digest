# Validation (run 2)

Run by the orchestrator on the merged branch (implementer worktrees merged at
`ca42f49` in the run-2 clone), 2026-12-21, after `npm ci --prefix
reviewer-core` and `pnpm --dir server install --frozen-lockfile`. Under O4 the
implementers ran only their targeted checks, so this is the run's full
validation routing, not a re-check. An implementer's report is not used as
evidence; every result below was run here.

| Check | Command | Result | Log |
| ----- | ------- | ------ | --- |
| A4, forced failure: codes | scratch copy `server/test/zz-forced-runbook.scratch.test.ts` with both `toEqual([0, 1])` changed to `toEqual([1, 1])` (2 replacements), `pnpm exec vitest run <copy> -t '12\. two concurrent' --reporter=verbose` | exit 1; both "12." tests fail; each message shows `lifecycle 1 (<stack>)` and `lifecycle 2 (<stack>)`, each with `exit code <n>`, `--- stdout ---` and `--- stderr ---` | [`a4-forced-codes.log`](logs/a4-forced-codes.log) |
| A4, forced failure: later assertion | fresh copy with `'another lifecycle holds'` changed to `'zzz never occurs'`, same command | exit 1; both "12." tests fail on `toContain`, with the same report attached | [`a4-forced-message.log`](logs/a4-forced-message.log) |
| A4, nothing committed | `rm` the copy, then `git status --porcelain` | empty | — |
| A5, the real tests | `pnpm exec vitest run test/hw2-settlement-runbook.test.ts`, three times | exit 0 each time; 43 of 43 passed each time | [`a5-real-1.log`](logs/a5-real-1.log), [`-2`](logs/a5-real-2.log), [`-3`](logs/a5-real-3.log) |
| D3, server typecheck | `pnpm --dir server typecheck` | exit 0 | [`typecheck.log`](logs/typecheck.log) |
| D3, hermetic suite | `pnpm exec vitest run --exclude '**/*.it.test.ts'` in `server/` | exit 0; 36 of 36 files, 375 of 375 tests | [`hermetic-merged.log`](logs/hermetic-merged.log) |
| D3, agent instructions | `node scripts/verify-agent-instructions.mjs` | exit 0, "All agent-instruction checks passed" | [`verify-agent-instructions.log`](logs/verify-agent-instructions.log) |
| D2, links | the run-1 relative-link and anchor check over the 8 Markdown files the implementers changed plus the brief and checklist (fenced code skipped) | 91 links in 10 files, 0 broken | [`linkcheck.log`](logs/linkcheck.log) |
| `scripts/e2e.sh` syntax | `bash -n scripts/e2e.sh` | exit 0 | — |

**Not run locally, by decision (as in run 1):** the DB-backed
`*.it.test.ts` suite (no data path changed) and the hermetic e2e suite (the
changed `e2e/` files are Markdown plus one hint string; the `e2e-web` workflow
runs it in CI on the path filter). The local `agent-browser` is 0.27.0; it was
recorded and not upgraded.

**Links outside D2.** Over every Markdown file changed since `11723c3`, the
same check finds 3 broken links, all in the overlaid
`.claude/agents/README.md`: it links to the run-1 README and the cost report,
which exist in this repository but not at the base commit. They are an
artifact of overlaying today's definitions on `11723c3`, not of the run's
change, and they resolve in this PR's tree.

**Implementer checks that did not pass in their own worktree.** T1's
`pnpm --dir server typecheck` exited 2 in its worktree, because
`reviewer-core/node_modules` was missing and its `npm --prefix reviewer-core
ci` was denied (the allowlist permits `npm ci*`, not `npm --prefix`). The
typecheck above, on the merged result with both installs, passes.
