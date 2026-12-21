I found no architecture defects in the supplied change. Every claim the changed docs make matches current source.

**What I checked**

1. **Backend boundaries and reviewer-core purity.** The change touches no server, client or reviewer-core source. The only code edit is in `server/test/hw2-settlement-runbook.test.ts`, and it is test-local:
   - `x3` now also returns `stdout` and `stderr`, and `out` is still `${stdout}${stderr}`.
   - A new local helper, `lifecycleReport`, is passed as the message to the four assertions in each of the two "12." tests. Matchers, expected values, the sort, the delay and the timeouts are unchanged.
   - It also defines `report` in the different-stacks test. The base already used `report` there without defining it.
2. **Frontend placement.** No `client/` files changed.
3. **Contracts and vendor.** Nothing under `vendor/` changed.
4. **Repository conventions.**
   - The test is not an `*.it.test.ts` file and uses no database, so the hermetic split holds.
   - No lockfile or migration was edited, and no package manager is crossed: the install commands are global npm installs of a CLI.
   - `e2e/AGENTS.md` was edited, not its `CLAUDE.md` symlink.
5. **Claims checked against source:**
   - **Rate-limit exemption** (`server/docs/architecture.md` step 5 and `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`):
     - The global limiter is registered at `server/src/app.ts:119-124`, so the new line citation is correct.
     - The `allowList: loopbackOnGlobalLimit` option is added only when `config.experiment` is set.
     - The loopback set at `server/src/app.ts:42` is `127.0.0.1`, `::1` and `::ffff:127.0.0.1`.
     - The exemption requires `req.routeOptions.config?.rateLimit == null` (`server/src/app.ts:51-53`).
     - `config.experiment` comes from the `DEVDIGEST_EXPERIMENT_*` variables (`server/src/platform/config.ts:76-178`).
     - `POST /experiments/runs` sets `{ max: 10, timeWindow: '1 minute' }` (`server/src/modules/experiments/routes.ts:60`).
   - **The operator-guide bullet about what the lock does not cover**, against `writeCapability` in `server/src/experiments/hw2/cli.ts:76-164`:
     - It creates files with `openSync(path, 'wx', 0o600)`, so an existing file or a symlink is refused.
     - The exclusive write applies to both `capability.json` and `capability.token`.
     - It refuses while another `hw2f-*` stack directory holds a `capability.json`.
     - It takes `authorize.lock` in the shared `hw2-experiments` directory, refuses a leftover lock without stealing it, and removes the lock in `finally`.
     - The lock covers only that one command and runs no cross-stack envelope check, so the "different lock" wording does not overstate it.
   - **agent-browser pin:** `.github/workflows/e2e-web.yml:120` runs `npm i -g agent-browser@0.45.1`, and `e2e/LEARNINGS.md:145,168` has the 0.45.1 entry the usage page points to.

**Outside the change (not a finding)**

Step 5's citation is now the only correct line citation in the "Boot sequence" list of `server/docs/architecture.md`. The others were already stale before this change, for example:
- step 6 cites `src/app.ts:100-104`, but `/health` and `/health/ready` are at 126-139;
- step 7 cites `:116`, but the error handler is at 143;
- step 8 cites `:168`, but module registration is at 195.

The plan only asked for step 5's citation to be fixed, so this is a follow-up for a later docs task.

Relevant files:
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/src/app.ts`
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/src/experiments/hw2/cli.ts`
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/src/modules/experiments/routes.ts`
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/server/docs/architecture.md`
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/.github/workflows/e2e-web.yml`
