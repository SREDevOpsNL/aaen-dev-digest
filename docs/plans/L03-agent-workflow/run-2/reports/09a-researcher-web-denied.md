**Question.** In vitest 2.1.9, what is the default `pool`? Is `isolate` on by default? Does each test file therefore get its own process, so that a `process.env` change in one file can't leak into a file running in parallel? The repository confirms the config and lockfile. The defaults need the web.

**Findings**
- `server/vitest.config.ts:11-20` (source): the `test` block sets `globals`, `environment`, `include`, `setupFiles`, `testTimeout` and `hookTimeout`. It sets no `pool`, no `isolate`, no `poolOptions` and no `fileParallelism`. Both options therefore take vitest's defaults.
- `server/vitest.config.ts:16` (source): `setupFiles: ['test/setup/isolate-database.ts']` runs before every test file. The server notes say it resets `DATABASE_URL` and the secrets environment for each file (`server/CLAUDE.md`, curated). This means the repository does not rely on process isolation alone for its env handling.
- `server/pnpm-lock.yaml:2528` and `:4836` (source): the lockfile resolves `vitest@2.1.9`.
- Web, not verified: WebFetch (`https://v2.vitest.dev/config/#pool`) and WebSearch were both denied, so I have no URL I actually read. Everything below about vitest's defaults is from my memory of the vitest 2.x docs.
  - The default `pool` is `'forks'`. Vitest 2.0 changed it from `threads`.
  - `isolate` defaults to `true`.
  - With `forks`, each test file runs in a `child_process` worker, and isolation gives each file a fresh environment.
  - With `forks`, a `process.env` change in one file stays in that file's child process.
  - Different files can run in parallel, but in different processes, so a change in one is not visible in another.

**Conflicts.** None found among the repository sources. I could not check my memory of the vitest defaults against the official docs, so treat the web claims as unconfirmed.

**Open questions**
- Please confirm the defaults at `https://v2.vitest.dev/config/#pool` and `https://v2.vitest.dev/config/#poolOptions-forks-isolate`, or in the 2.x source. Alternatively, grant WebFetch and WebSearch and I'll re-run the lookup.
- "Own process per file" is only approximately right. With `forks` and `isolate: true`, vitest starts a fresh child process for each test file. With `isolate: false` or `singleFork`, files would share a process. Neither is set here.
- The setup file's reset is per file. Within one file, env changes persist across its tests unless that file restores them.
