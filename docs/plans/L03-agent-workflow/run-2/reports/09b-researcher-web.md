**Question**

In vitest 2.1.x, with no `pool` or `isolate` set, what is the default pool and is `isolate` on? Does each test file run in its own process, so a `process.env` change in one file can't leak into a parallel file?

**Findings**

- The repo config sets neither `pool` nor `isolate`, nor `fileParallelism`. Its `test` block has only `globals`, `environment`, `include`, `setupFiles: ['test/setup/isolate-database.ts']`, `testTimeout` and `hookTimeout`. (`server/vitest.config.ts:11-20`, source)
- The lockfile resolves vitest 2.1.9, at `server/pnpm-lock.yaml:2528` (`vitest@2.1.9:`) and `:4836` (`vitest@2.1.9(@types/node@22.19.19):`). (source)
- The default `pool` is `'forks'`. This is from the official vitest 2.x config page, which lists `threads`, `forks`, `vmThreads` and `vmForks` as the choices. (https://v2.vitest.dev/config/, web, official)
- `isolate` defaults to `true`. `poolOptions.forks.isolate` also defaults to `true`, described as "Isolates the environment for each test file in the `forks` pool". `isolate` has no effect on the `vm*` pools. (https://v2.vitest.dev/config/, web, official)
- `fileParallelism` defaults to `true`, so test files run in parallel across workers. (https://v2.vitest.dev/config/, web, official)
- Conclusion:
  - With the defaults, files run in `forks` workers, which are child processes, with per-file isolation.
  - A `process.env` mutation therefore lands in that file's own child process and can't leak into a file running in parallel.
  - Cross-file leakage through `process.env` is not expected under these defaults.
- The setup file runs before every test file, and `server/CLAUDE.md` says it resets `DATABASE_URL` and the secrets env. That limits any residual leakage within a worker. (`server/CLAUDE.md`, curated, "No test can reach your development database…")

**Conflicts**

None. No curated file states vitest's defaults.

**Open questions**

- I read only the v2 config page. I did not open vitest's 2.1 source or its "improving performance" guide. The page says isolation is per test file, but it does not say in so many words "one fresh process per file". That is my inference from `forks` being child processes with `isolate: true`. I'd confirm it in the 2.x pool source (`packages/vitest/src/node/pools/forks.ts`) or the performance guide.
- A forks worker can run more than one file when `isolate` is false, which is not this repo's case. If `isolate` or `pool` is ever overridden, for example by a CLI flag or `VITEST_*` env var, the conclusion changes. I didn't check scripts or CI for such overrides.
- I did not check whether any test file spawns its own child processes or worker threads. Those would inherit env at spawn time.
