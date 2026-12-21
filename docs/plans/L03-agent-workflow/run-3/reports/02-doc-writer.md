The dev-digest. I fixed every citation in the numbered boot steps of `buildApp()`. No step's claim was wrong against the source. I added a few facts that the source showed and the list left out.

## Documents
`<worktree>/server/docs/architecture.md`: I edited only the numbered steps 1–8 under "Boot sequence".
- **Steps 1–4, 6–8:** each citation now names the symbol or call and carries a line range that is correct today.
- **Step 5:** the meaning is unchanged. I only corrected `119-124` to `118-124` and named `app.register(rateLimit, ...)`.
- **Added to step 1:** it now names the test-database guards, `assertTestDatabaseIsolated` and `assertInjectedTestDatabase`, which run before the db is opened.
- **Added to step 4:** the reaper is awaited ahead of every plugin registration, and a failure is logged without stopping boot.
- No other section changed, and I added no steps.

## Sources
- **Step 1:** `server/src/app.ts:56` (`loadConfig`), `:60-61` (guards), `:62-63` (`createDb`, `opts.db`).
- **Step 2:** `app.ts:68` (`bodyLimit: 1_048_576`), `:83-84` (`setValidatorCompiler`, `setSerializerCompiler`).
- **Step 3:** `app.ts:86-87` (`new Container`, `app.decorate`).
- **Step 4:**
  - `app.ts:97-104` holds the single-instance note, the `reapStaleRuns` call, and the non-fatal `catch`.
  - The reaper runs before `helmet` is registered at `:108`.
  - `server/src/modules/reviews/service.ts:106` (`reapStaleRuns`) calls `repository.ts:104` (`reapStaleRunningRuns`).
  - `server/src/modules/reviews/repository/run.repo.ts:136-143` sets `status: 'failed'` where status is `running`.
- **Step 5:**
  - `app.ts:108-110` registers helmet, cors, and the SSE plugin in that order.
  - `app.ts:118-124` has the `nodeEnv !== 'test'` guard, `max: 120`, and the `allowList` set only when `config.experiment` is truthy.
  - `app.ts:42-53` (`LOOPBACK`, `loopbackOnGlobalLimit`) defines the loopback exemption.
  - `server/src/platform/config.ts:206` builds `webOrigin` as `http://localhost:${WEB_PORT}`.
- **Step 6:** `app.ts:126-139` (`/health`, and `/health/ready` with `select 1` and a 503 reply).
- **Step 7:** `app.ts:143-191` (`app.setErrorHandler`), placed before module registration at `:195`.
- **Step 8:** `app.ts:195-197` (the loop over `Object.values(modules)`).

## Links checked
I added no relative links. The existing `../src/app.ts`, `../README.md` and `#data-migrations-and-seed` links are untouched, and I did not re-verify them. The new path `src/modules/reviews/repository/run.repo.ts` is plain code text and exists.

## Open questions
- **Line numbers will drift again:** the ranges I kept are correct for `app.ts` today, but they will go stale after the next edit to that file. Dropping them would make the steps drift-proof, since the symbol names already identify each location. I kept them because the earlier citations used them.
- **Test guards:** the added guard wording in step 1 comes from the source and from `server/CLAUDE.md`. I did not read `src/db/disposable.ts`, so I did not check what the guards accept.
