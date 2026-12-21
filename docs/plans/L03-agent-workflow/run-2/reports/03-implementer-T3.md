**Change**
- `docs/plans/HW2-experiment-operator-guide.md`: rewrote the "What the lock does not cover" bullet in prose only. It now makes the five points (C1, C2). No bash fence was touched.
- `server/docs/architecture.md`: added the loopback exemption with its three scope conditions next to the 120/min limit. It replaces the stale `src/app.ts:89-96` with references by name: the `rateLimit` registration and `loopbackOnGlobalLimit` (C3).
- `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`: extended the global rate-limit item with the same three scope conditions (C4).
- `README.md`, `TESTING.md`, `e2e/AGENTS.md`, `e2e/README.md`, `scripts/e2e.sh`: changed `npm i -g agent-browser` to `agent-browser@0.45.1` in each (C5, C6). In `README.md` only line 223 had the command.
- `e2e/docs/agent-browser-usage.md`: rewrote the intro to say CI pins 0.45.1, local runs should match, and the 0.27.0 limits and 0.45.1 changes are in `../LEARNINGS.md` (C7).

**Validation**
- `bash -n scripts/e2e.sh`: exit 0.
- `node scripts/verify-agent-instructions.mjs`: exit 0, all checks passed.
- `pnpm --dir server install --frozen-lockfile`: exit 0. It was needed because `node_modules` was missing.
- `pnpm --dir server exec vitest run test/hw2-settlement-runbook.test.ts`: exit 0, 1 file passed, 43 passed, 0 failed, 0 skipped.
- Relative-link check: I added no new links. The only link I touched is `../LEARNINGS.md` in `agent-browser-usage.md`, and `e2e/LEARNINGS.md` exists. I did not run a full link-resolver pass over the eight files.
- `agent-browser --version`: `agent-browser 0.27.0`. I did not install or upgrade it.
- `git status`: only the nine owned files are modified.

**Deviations**
- None. The `docs/architecture/00_ARCHITECTURE_OVERVIEW.md` change was an extension of the existing item, not a sub-item.

**Blocked**
- Nothing.

**Open questions**
- [TO CONFIRM] The grep for other `npm i -g agent-browser` found only `.github/workflows/e2e-web.yml:120`, which already pins 0.45.1. I found no unpinned copies elsewhere.
- [TO CONFIRM] The local global `agent-browser` is 0.27.0, so it differs from the CI pin.
