# Validation (run 1)

Run by the orchestrator on the merged branch (implementer worktrees merged at
`4bed27a`), 2026-12-21, after `npm ci` in `reviewer-core/` and
`pnpm install --frozen-lockfile` in `server/`. An implementer's own validation
report is not used as evidence here; every result below was re-run.

| Check | Command | Result | Log |
| ----- | ------- | ------ | --- |
| A4, forced failure: codes | scratch copy `server/test/zz-forced-runbook.scratch.test.ts` with both `toEqual([0, 1])` changed to `toEqual([1, 1])` (2 replacements), `pnpm exec vitest run <copy> -t '12\. two concurrent'` | exit 1; both "12." tests fail; each message shows both lifecycles' label, `exit <code>`, `--- stdout ---` and `--- stderr ---` blocks | [`a4-forced-codes.log`](logs/a4-forced-codes.log) |
| A4, forced failure: later assertion | fresh copy with `'another lifecycle holds'` changed to `'zzz never occurs'`, same command | exit 1; both "12." tests fail on `toContain`, with the same report attached | [`a4-forced-message.log`](logs/a4-forced-message.log) |
| A4, nothing committed | `rm` the copy, then `git status --porcelain` | empty | — |
| A5, the real tests | `pnpm exec vitest run test/hw2-settlement-runbook.test.ts`, three times | exit 0 each time; 43 of 43 passed each time | [`a5-real-1.log`](logs/a5-real-1.log), [`-2`](logs/a5-real-2.log), [`-3`](logs/a5-real-3.log) |
| D3, server typecheck | `cd server && pnpm typecheck` | exit 0 | — |
| D3, hermetic suite | `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` | exit 0; 36 of 36 files, 375 of 375 tests | [`hermetic-merged.log`](logs/hermetic-merged.log) |
| D3, agent instructions | `node scripts/verify-agent-instructions.mjs` | exit 0, "All agent-instruction checks passed" | [`verify-agent-instructions.log`](logs/verify-agent-instructions.log) |
| D2, links | a relative-link and anchor check over every Markdown file changed since `11723c3` (fenced code skipped) | 92 links in 10 files, 0 broken | [`linkcheck.log`](logs/linkcheck.log) |
| `scripts/e2e.sh` syntax | `bash -n scripts/e2e.sh` | exit 0 | — |

**Not run locally, by decision:** the DB-backed `*.it.test.ts` suite (no data
path changed) and the hermetic e2e suite (the changed `e2e/` files are
Markdown; the `e2e-web` workflow runs it in CI on the path filter). The local
`agent-browser` is 0.27.0; it was recorded and not upgraded.

In the forced output, stdout holds the lifecycle's own lines (`next X3
capability`, `FAILED: another lifecycle holds …`, `lifecycle finished with
status 1`) and stderr holds the settlement check's lines. That split is what
the old merged `out` hid when CI printed only `[1,1]`.
