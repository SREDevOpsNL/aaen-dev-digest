The dev-digest.

## Question
Five scoped fact-finding questions, all read from the worktree at base 11723c3:
1. What guards a hand-run `cli.ts authorize` applies.
2. The shape of the `x3(...)` test helper.
3. Whether `llm-abort.test.ts` can interact with other test files.
4. The exact rate-limit code and docs text.
5. Every agent-browser install and version statement.

I did not plan or propose edits.

## Findings

### Q1. Hand-run `cli.ts authorize`

`case 'authorize'` (`server/src/experiments/hw2/cli.ts:528-534`) calls `assertPaidAuthorization`, then `verifiedStack`, then `writeCapability(...)`. The guards are all in `writeCapability` (source).

- **Exclusive write, mode 0600: confirmed.**
  - `writeExclusive` opens with `openSync(path, 'wx', 0o600)` (`cli.ts:76-84`). It fails if anything is already at the path.
  - It writes `capability.json` (`cli.ts:153`) and `capability.token` (`cli.ts:158`) this way.
  - If the token write fails, the capability file is removed (`cli.ts:160`).
  - The experiment directory is created with mode 0700 and then `chmodSync`'d to 0700 (`cli.ts:120-121`).
- **Symlink refusal: confirmed, by the `wx` flag.**
  - `O_EXCL` fails on an existing symlink without following it. There is no separate `lstat` check on the capability path.
  - Errors read "already exists (or is a symlink)" at `cli.ts:155` and `cli.ts:161`.
  - A symlinked `capability.json` in another stack's directory counts as a live capability, via `lstatSync` (`cli.ts:86-99`).
- **Refusal while a live capability exists: confirmed, with two parts.**
  - This stack: an existing `capability.json` or `capability.token` is never replaced (`cli.ts:108`, `cli.ts:155`, `cli.ts:161`).
  - Another stack: any other `hw2f-*` directory holding a `capability.json` makes it throw "Another stack holds a live capability" (`cli.ts:136-137`).
- **`authorize.lock`: confirmed.**
  - Path: `join(dir, '..', 'authorize.lock')`, which is `~/.devdigest/hw2-experiments/authorize.lock` (`cli.ts:122`). It is shared across all stacks.
  - Taken: `writeExclusive(lock, "<pid>\n")` (`cli.ts:124`). Failure throws "Another authorize holds … (or it was left behind)" (`cli.ts:126`).
  - Released: `rmSync(lock, { force: true })` in a `finally` (`cli.ts:130-132`). A leftover lock is refused, not stolen (`cli.ts:111-112`).
- **Does a hand-run `authorize` take `~/.devdigest/hw2-experiments/authorization.lock`? No.**
  - The only lock `cli.ts` creates for authorize is `authorize.lock`. The string `authorization.lock` does not appear in `cli.ts`.
  - `authorization.lock` is the X3 lifecycle's lock, taken by the guide's bash block (guide line 1018, `mkdir`-based). The runbook test checks it at `server/test/hw2-settlement-runbook.test.ts:159`.
  - The two locks have different names and different mechanisms: `authorize.lock` is an exclusive file, and `authorization.lock` is a directory.
  - Neither lock stops a hand-run `authorize` from running alongside an X3 lifecycle's own checks. Only `authorize.lock` is shared, and only when the lifecycle itself calls `cli.ts authorize`.

**Tests (all source tier), in `server/test/hw2-authorize-guard.test.ts`:**
- Lines 27-31: exclusive write, 0600 on both files, lock released.
- Line 38: refuses when the capability already exists (`/already exists/`).
- Lines 42-47: refuses a symlinked capability path and writes nothing through it.
- Lines 61-66: refuses while another stack holds a live capability, as a file or as a symlink.
- Lines 78-83: a leftover `authorize.lock` is refused and stays in place.
- Line 96: refusal under concurrency (`Another stack holds…` or `Another authorize holds`).
- Also `server/test/hw2-runner.test.ts:591-597`: token and capability files are 0600.
- I did not read lines 33-37, 48-60, 67-77 or 84-95 of the guard test.

**Operator guide, `docs/plans/HW2-experiment-operator-guide.md:1015-1032` (curated, tier 4), current text:**
```
6. **Authorize, check, run once and revoke: one guarded, locked block.** It is
   X2's step 6, with three changes:
   - **Lock.** It first takes the authorization lock that every stack shares,
     `~/.devdigest/hw2-experiments/authorization.lock` (an atomic `mkdir`),
     and gives it back on every exit. A second lifecycle run with this block,
     on this stack or on any other, stops before it checks or authorizes
     anything, so two such lifecycles can never both be sized against the
     same remaining envelope.
   - **What the lock does not cover.** Only this block takes it. The other
     `authorize` commands in this guide do not:
     - the example in [Authorizing a paid phase](#authorizing-a-paid-phase-server-side-capability);
     - X2's step 6 (X2 is closed);
     - Gate 4's step 6;
     - `cli.ts authorize` run by hand.

     Never run any of them while an X3 lifecycle may be running.
   - **Cross-stack check.** It uses `xs_cross_stack_check` and `XS_MAX`.
   - **Slot.** The slot comes from step 5's variables.
```
- **What is still accurate.** "Only this block takes [`authorization.lock`]" is correct.
- **What is inaccurate or misleading (lines 1023-1028).**
  - The bullet list names `cli.ts authorize` run by hand, plus the example, X2 step 6 and Gate 4 step 6, as commands that are not covered. It never says they are guarded.
  - All four ultimately run `writeCapability`, so each takes `authorize.lock` and has the exclusive-write, symlink and live-capability guards.
  - The text does not mention `authorize.lock` at all.
  - The "Never run any of them while an X3 lifecycle may be running" advice is not contradicted by the source.
- I did not check that the other three named commands actually invoke `cli.ts authorize`. The brief says so.

### Q2. `x3(...)` helper (`server/test/hw2-settlement-runbook.test.ts`, source)
- Signature, line 149: `async function x3(api: string, script: string, env: Record<string, string> = {}, stack = X3) {`
- It uses the promisified `run` (`run('bash', ['-c', …], { cwd, env })`, line 151). I did not confirm that `run` is `promisify(execFile)`; check the import near the top of the file. The call shape (`{ stdout, stderr }` on success, `e.code/stdout/stderr` on error) is consistent with that.
- Return on success, line 152: `return { code: 0, out: \`${stdout}${stderr}\` };`
- Return on failure, line 155: `return { code: e.code, out: \`${e.stdout}${e.stderr}\` };`
- The helper returns only `code` and `out`. stdout and stderr are merged into `out` by concatenation (stdout first, then stderr), and are not captured separately.
- Related: the `signalled` helper at lines 165-179 uses `spawn` with `detached: true` and also merges the two streams into one `out`.
- The two tests numbered "12." are at line 419 (one stack) and line 431 (different stacks).
  - Both sort `[a, b]` by `code` (lines 424 and 438).
  - Both assert `results.map(r => r.code)` equals `[0, 1]` (lines 425 and 439).
  - Both then check `results[1]!.out` contains "another lifecycle holds" (lines 426 and 440), `pnpmLog()` has one ` authorize ` entry (lines 427 and 441), and the lock is gone (lines 428 and 442).

### Q3. `llm-abort.test.ts` (source)
Things that could interact with other files:
- **`process.env` mutation.**
  - Line 68 saves `process.env[env]`, and line 77 sets `OPENAI_BASE_URL=<srv.url>/v1` or `ANTHROPIC_BASE_URL=<srv.url>`.
  - `afterEach` restores it (lines 69-72). The comment says the SDK constructor reads it.
  - The `describe.each` captures `previous` once, at collection time, not per test.
- **Global state.** None beyond `process.env` and the per-test `hangingServer`. `vi.waitFor` uses the default timeout and interval.
- **Timing thresholds.**
  - `withAbortableTimeout(..., 20)` ms (line 15).
  - `timeoutMs: 100` (line 83). The 100 ms timeout is the SDK-level request deadline. Under heavy load the TimeoutError path could race with the SDK's own connect handling.
  - `vi.waitFor` at lines 84, 92 and 95 uses the default 1000 ms timeout and 50 ms interval. This is the tightest wall-clock dependency.
  - The 60_000 ms value at line 24 is only a ceiling.
- **Ports.** Listens on port 0 at `127.0.0.1` (line 41), so there are no fixed ports.
- **Sharing a process and its `process.env` across files.**
  - `server/vitest.config.ts:11-20` sets no `pool`, `poolOptions`, `isolate` or `fileParallelism`. The only extras are `setupFiles` and the timeouts.
  - The lockfile resolves vitest to 2.1.9 (`server/pnpm-lock.yaml:2528` and `:4836`; `package.json:48` has `^2.1.8`).
  - `server/node_modules` does not exist in this worktree, so I could not read the installed `vitest/package.json`.
  - From general vitest knowledge, not verified from the installed package, the default pool in 2.x is `forks` with `isolate: true`. That means each test file gets its own child process and its own `process.env`.
  - On that basis, files do not share `process.env` with `llm-abort.test.ts`. Parallel files would only compete for CPU, memory and loopback.
  - `test/setup/isolate-database.ts:23-29` mutates `process.env` at the start of each file, but per process.
- **Other server test files setting `OPENAI_BASE_URL` or `ANTHROPIC_BASE_URL`: none.** A grep of `server/` (excluding `node_modules`) matched only `server/test/llm-abort.test.ts:64-65`.

### Q4. Rate limit (source, then curated)
- `server/src/app.ts:42`: `const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);`
- `server/src/app.ts:51-53`:
  ```
  function loopbackOnGlobalLimit(req: FastifyRequest): boolean {
    return LOOPBACK.has(req.ip) && req.routeOptions.config?.rateLimit == null;
  }
  ```
  The doc comment is at lines 44-50.
- Registration, `server/src/app.ts:118-124`:
  ```
  if (config.nodeEnv !== 'test') {
    await app.register(rateLimit, {
      max: 120,
      timeWindow: '1 minute',
      ...(config.experiment ? { allowList: loopbackOnGlobalLimit } : {}),
    });
  }
  ```
  The explanatory comment is at lines 112-117.
- `/health` sets `config: { rateLimit: false }` (`app.ts:127`), and `/health/ready` does the same (`app.ts:131`).
- `server/docs/architecture.md:22-24` (curated): "Registers helmet, CORS (origin = `http://localhost:${WEB_PORT}`), the SSE plugin, and the global 120/min rate limit, which is skipped when `NODE_ENV=test` (`src/app.ts:89-96`)."
- `docs/architecture/00_ARCHITECTURE_OVERVIEW.md:534-535` (curated): "- a global request rate limit outside tests;" and "- tighter rate limits on expensive review and connection-test endpoints;"
- **Stale.** The `src/app.ts:89-96` citation in `server/docs/architecture.md` now points at the stale-run reaper area. The registration is at lines 118-124.
- **Missing.** Neither doc mentions the experiment-mode loopback exemption.

### Q5. agent-browser

**CI, `.github/workflows/e2e-web.yml` (source):**
- Lines 114-121: the comment says an unpinned install picked up 0.45.1 on 2026-12-15 and broke flows 07a, 10 and 11.
- Line 120: `npm i -g agent-browser@0.45.1`
- Line 121: `agent-browser install --with-deps`

**Other files (curated or README tier):**

| File and line | Statement |
|---|---|
| `README.md:223` | `npm i -g agent-browser && agent-browser install   # CLI + Chrome for Testing` (unpinned). `README.md:220` is prose; `README.md:20` and `README.md:212` mention agent-browser with no install command or version. |
| `TESTING.md:77` | `npm i -g agent-browser && agent-browser install` (unpinned). Lines 37, 59 and 75 are prose or a comment. |
| `e2e/AGENTS.md:16` | `npm i -g agent-browser && agent-browser install   # once — downloads Chrome for Testing` (unpinned) |
| `e2e/README.md:53` | `npm i -g agent-browser && agent-browser install` (unpinned), under the line 52 comment. Line 83 mentions `AGENT_BROWSER_BIN` only. |
| `scripts/e2e.sh:93-94` | `command -v agent-browser … \|\| warn "agent-browser not found — install once: npm i -g agent-browser && agent-browser install"` (unpinned hint) |
| `e2e/docs/agent-browser-usage.md:4-8` | "The suite is pinned to nothing: CI installs the latest `agent-browser`, and local runs use whatever is installed (`agent-browser --version`). Limits found with **0.27.0** are recorded in `../LEARNINGS.md`…" |

## Conflicts
- **Operator guide against source (Q1).** The source (`cli.ts:101-133`) wins. A hand-run `authorize` is guarded and takes `authorize.lock`. The guide's list at lines 1023-1028 implies otherwise, and does not name `authorize.lock`. The source does not contradict "only this block takes `authorization.lock`".
- **`e2e/docs/agent-browser-usage.md:4-5` against CI.** CI is pinned to 0.45.1 (`e2e-web.yml:120`), so the page's "pinned to nothing / installs the latest" is wrong. Source wins. The 0.27.0 limits note may still be historical.
- **Install commands in `README.md`, `TESTING.md`, `e2e/AGENTS.md`, `e2e/README.md` and `scripts/e2e.sh` against CI.** They are unpinned. CI wins.
- **`server/docs/architecture.md:24` against `app.ts`.** The line reference is stale (89-96 against the actual 118-124), and the experiment exemption is absent from both docs. Source wins.

## Open questions
- The installed vitest version and default pool are unverified from `package.json`, because `server/node_modules` is absent in this worktree. I used the lockfile (2.1.9) and general knowledge that its default pool is `forks`. Running `pnpm install` would settle it.
- Where `run` is defined in the runbook test, and whether it is `promisify(execFile)`, was not confirmed. Look at the imports near the top of `hw2-settlement-runbook.test.ts`.
- `config.experiment` is where experiment mode is set. I did not trace its definition.
- I did not read all of `hw2-authorize-guard.test.ts`, so tests I did not read may cover further guards.
- I did not verify that the guide's example, X2 step 6 and Gate 4 step 6 actually call `cli.ts authorize`.
- Adjacent: `e2e/AGENTS.md` says seven of the fifteen flows enter at `{BASE}/`. I did not check this.

Key files, all under `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef/`:
- `server/src/experiments/hw2/cli.ts`
- `server/src/app.ts`
- `server/test/hw2-authorize-guard.test.ts`
- `server/test/hw2-settlement-runbook.test.ts`
- `server/test/llm-abort.test.ts`
- `server/vitest.config.ts`
- `docs/plans/HW2-experiment-operator-guide.md`
- `server/docs/architecture.md`
- `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`
- `.github/workflows/e2e-web.yml`
- `e2e/docs/agent-browser-usage.md`
