I found no architecture problems in this change. It only touches documentation, one test file and an install-hint string, and every claim the docs make matches the current source.

**What I checked**

- **Rate-limit exemption** (`$SCRATCH/repo/.claude/worktrees/l03-run2/server/docs/architecture.md` lines 22-30 and `docs/architecture/00_ARCHITECTURE_OVERVIEW.md` lines 534-537). The docs match `server/src/app.ts`:
  - The loopback addresses are the ones listed (line 42).
  - The exemption only covers routes with no `config.rateLimit` of their own (lines 51-53).
  - It only applies in experiment mode, and the global limit is skipped in tests (lines 118-123).
  - `config.experiment` is set from the `DEVDIGEST_EXPERIMENT_*` variables (`server/src/platform/config.ts` lines 152-187).
  - `POST /experiments/runs` does have its own 10-per-minute limit (`server/src/modules/experiments/routes.ts` line 60).
  - Naming `loopbackOnGlobalLimit` and the `rateLimit` registration instead of line numbers is accurate.
- **Operator guide, the "What the lock does not cover" bullet** (`docs/plans/HW2-experiment-operator-guide.md` lines 1023-1047). The claims match `server/src/experiments/hw2/cli.ts`:
  - Both files are created with exclusive `'wx'` writes at mode 0o600, which also refuses a symlink (lines 76-84 and 150-162).
  - Authorization is refused while another `hw2f-*` stack has a `capability.json` (lines 86-99 and 136-137).
  - `authorize.lock` is shared by all stacks, held only around the write, and a leftover lock is refused rather than taken over (lines 122-132).
  - "Takes both locks" is right: the X3 block takes `authorization.lock` (guide line 1053) and then calls `cli.ts authorize` (guide line 1064).
  - No bash code block was edited.
- **agent-browser version pin.** `.github/workflows/e2e-web.yml` line 120 pins `agent-browser@0.45.1`, and all six edited files now use the same version. A search outside `clones/` found no remaining unpinned `npm i -g agent-browser`.
- **Test change** (`server/test/hw2-settlement-runbook.test.ts`). It only adds return fields to `x3()` and assertion messages, so it stays a hermetic test and imports no production code. Subjects, matchers and expected values are unchanged.
- **Rules that don't apply here.** No backend layering, `reviewer-core`, frontend placement, contract or `vendor/` changes, migration or lockfile edits, and no `CLAUDE.md` symlink was touched. The only `AGENTS.md` edit (`e2e/AGENTS.md`) is the install pin, which matches `e2e`'s npm package manager.

**Unrelated stale line numbers (left as they were, not a finding).** In `$SCRATCH/repo/.claude/worktrees/l03-run2/server/docs/architecture.md`, the other steps in the same `buildApp` list still cite `src/app.ts:41`, `:49`, `:64`, `:67`, `:81`, `:100-104` and `:116`, and these no longer point at the right code. For example, `/health` is now at `app.ts` lines 127-131, and lines 100-104 are the stale-run cleanup. Plan item C3 replaced only the rate-limit reference, so these were out of scope. If you want them fixed, they should be named the same way in a follow-up.
