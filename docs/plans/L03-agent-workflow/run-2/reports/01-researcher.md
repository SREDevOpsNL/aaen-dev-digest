## Question

The scope is five things. (1) The guards the current source applies when `cli.ts authorize` writes a capability, and whether that path takes the X3 lifecycle's `authorization.lock`. (2) The `x3(...)` helper and the two tests numbered "12." in the settlement runbook test. (3) What in `llm-abort.test.ts` could interact with parallel test files. (4) The rate-limit code and the doc sentences about it. (5) Every agent-browser install or version statement. Base commit is 11723c3.

## Findings

### Q1: hand-run `authorize`

The `authorize` case (`server/src/experiments/hw2/cli.ts:528-534`) calls `writeCapability(...)` at line 531. `writeCapability` is defined at lines 114-133, with the locked body in `writeCapabilityLocked` at lines 135-164.

- **Exclusive write with mode 0600: confirmed.** (source)
  - `writeExclusive` is `openSync(path, 'wx', 0o600)` at `cli.ts:76-84`.
  - It is used for `capability.json` (`cli.ts:153`), `capability.token` (`cli.ts:158`) and the lock file (`cli.ts:124`).
  - Test: `server/test/hw2-authorize-guard.test.ts:27-32` checks both files are mode 0600 and the lock is released. `server/test/hw2-runner.test.ts:591-597` also checks 0600.
- **Refusal of a symlink: confirmed.** (source)
  - `wx` is O_EXCL, so it fails on any existing path, a symlink included (`cli.ts:76` comment). The error reads "already exists (or is a symlink)" (`cli.ts:155`, `cli.ts:161`).
  - Test: `hw2-authorize-guard.test.ts:42-50` covers a symlinked `capability.json` and checks nothing is written through it.
  - The same file covers another stack's symlinked capability at `:61-68` (`it.each` with a symlink case).
  - Source: `otherLiveCapabilities` uses `lstatSync`, so a symlink counts (`cli.ts:86-99`).
- **Refusal while a live capability exists: confirmed, with two caveats.** (source)
  - For another stack, `otherLiveCapabilities` (`cli.ts:87-99`) matches stack directories named `hw2f-*` other than this one that hold a `capability.json`. `writeCapabilityLocked` then throws "Another stack holds a live capability" (`cli.ts:136-137`).
  - For the same stack, any existing `capability.json` is refused by the `wx` write ("a capability is never replaced", `cli.ts:155`). An existing `capability.token` is refused too (`cli.ts:161`).
  - Caveat 1: "live" means "a `capability.json` exists". There is no expiry check.
  - Caveat 2: the other-stack scan only looks at directories whose names start with `hw2f-` (`cli.ts:91`).
  - Tests: `hw2-authorize-guard.test.ts:34-40` (no replacement), `:52-59` (old token refused, no usable capability left), `:61-68` (other stack, file and symlink) and `:70-76` (a kept token or ledger on another stack does not block).
- **Taking `authorize.lock`: confirmed.** (source)
  - Location: `join(dir, '..', 'authorize.lock')`, which is `~/.devdigest/hw2-experiments/authorize.lock` and so shared across stacks (`cli.ts:122`).
  - Taken by `writeExclusive(lock, "<pid>\n")` (`cli.ts:124`). If that fails, it throws "Another authorize holds ... nothing was authorized" (`cli.ts:126`).
  - Released by `rmSync(lock, {force:true})` in a `finally` (`cli.ts:128-132`). A leftover lock from a killed process is refused, not stolen (`cli.ts:111-112`).
  - It is taken before the other-stack scan (`cli.ts:122-129`).
  - Tests: `hw2-authorize-guard.test.ts:78-84` (leftover lock refused) and `:86-97` (two real `tsx` processes on two stacks, exactly one capability afterwards).
- **Does a hand-run `authorize` take `authorization.lock`? No.** (source)
  - `cli.ts` has no reference to `authorization.lock`. The only matches are `server/test/hw2-settlement-runbook.test.ts:35` and `:159`, and the guide.
  - That lock is taken only by the X3 shell block via `mkdir` (guide line 1018, and the `LOCK=` assignment at guide line 1036).
  - The two locks are different files with different mechanisms: `authorize.lock` is a file made with O_EXCL, and `authorization.lock` is a directory made with `mkdir`.
  - An X3 lifecycle does not take `authorize.lock` itself. Its own `authorize` call goes through `cli.ts`, so it probably does, but I did not verify that.

**Guide `docs/plans/HW2-experiment-operator-guide.md:1015-1032` (curated/doc tier), verbatim:**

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

Statements that are accurate now:
- "Only this block takes [`authorization.lock`]" is still true.
- "Never run any of them while an X3 lifecycle may be running" is still reasonable advice. It is not shown to be inaccurate.

Statements that are inaccurate or stale:
- Lines 1023-1024, "the other `authorize` commands in this guide do not". They all end up in `cli.ts` `writeCapability`, which takes `authorize.lock`. They do not take `authorization.lock`, which is what the sentence means to say.
- Line 1028, "`cli.ts authorize` run by hand". It is not unguarded. It writes exclusively with mode 0600, refuses a symlink, refuses while another stack holds a capability.json, and takes `authorize.lock`. It does not take `authorization.lock`.
- The same applies to the example, X2 step 6 and Gate 4 step 6, if they call `cli.ts authorize`. I did not read them.
- I did not check whether the guide describes `authorize.lock` elsewhere.

### Q2: `x3(...)` helper

All from `server/test/hw2-settlement-runbook.test.ts` (source):

- Line 1 imports `execFile, execFileSync, spawn` from `node:child_process`. Line 22 has `const run = promisify(execFile);`.
- Signature, line 149: `async function x3(api: string, script: string, env: Record<string, string> = {}, stack = X3) {`
- Line 151: `const { stdout, stderr } = await run('bash', ['-c', ...], { cwd: join(REPO, 'server'), env: { PATH..., HOME: home, ...env } });`
- Success return, line 152: `return { code: 0, out: \`${stdout}${stderr}\` };`
- Failure return, lines 154-155: `const e = err as { code: number; stdout: string; stderr: string };` and `return { code: e.code, out: \`${e.stdout}${e.stderr}\` };`
- The returned fields are `{ code, out }` only. stdout and stderr are captured separately by `execFile` but merged into `out` as stdout followed by stderr, so they cannot be told apart in the result.
- The two tests numbered "12.":
  - Line 419: `'12. two concurrent lifecycles on one stack: exactly one authorizes'`. Its assertions are at 424-428 and it uses `x3(api, ...)` twice at line 423.
  - Line 431: `'12. two concurrent lifecycles on different stacks: one authorization lock, exactly one authorizes'`. Its assertions are at 438-442 and the `x3` calls at 437.
  - Both sort `[a, b]` by `code` and assert `results.map((r) => r.code)` equals `[0, 1]` (lines 425 and 439).
- A nearby helper, `signalled` (line 165), uses `spawn`. It is not used by the 12 tests.

### Q3: `llm-abort.test.ts`

All from `server/test/llm-abort.test.ts` (source):

- Process-wide mutation: `process.env[env] = ...` at line 77, for `OPENAI_BASE_URL` and `ANTHROPIC_BASE_URL`. `previous` is captured at describe time (line 68) and restored in `afterEach` (lines 70-71). The SDK reads it in the provider constructor, so the value is process-global between lines 77 and 71.
- Ports: `server.listen(0, '127.0.0.1')` at line 41, so an OS-assigned port. There is no collision risk, as the brief says.
- Timing: `timeoutMs: 100` (line 83). `withAbortableTimeout(..., 20)` at line 15. `vi.waitFor` uses vitest's default timeout of about 1s and an interval of 50ms (lines 84, 92, 95). Under CPU load, the 100ms timeout plus `waitFor` could be tight. I have not reproduced this.
- Global state: none beyond the env. There is no `vi.useFakeTimers` and no module mocks. `performance.now()` is used only for `closedAt`.
- Other test files: none set `OPENAI_BASE_URL` or `ANTHROPIC_BASE_URL`. A grep of `server/` (excluding `node_modules`) matches only `llm-abort.test.ts:64-65`.
- `server/vitest.config.ts:11-20` sets no `pool`, `poolOptions`, `isolate` or `fileParallelism`. It sets only `globals`, `environment`, `include`, `setupFiles`, `testTimeout` and `hookTimeout` (both 120_000).
- Vitest version: `server/package.json:48` declares `^2.1.8`, and `server/pnpm-lock.yaml:2528` resolves `vitest@2.1.9`. `server/node_modules` is not installed in this worktree, so I could not read the installed `package.json`.
  - From general knowledge (not verified in the repo), vitest 2.x defaults to `pool: 'forks'` with `isolate: true`. That means each test file runs in its own child process with its own `process.env`, so env mutation does not leak across files. Verify this with `pnpm install` and `node_modules/vitest/package.json`.
  - Tests within one file run sequentially, so the env mutation is safe inside the file.
- The realistic parallel interaction is CPU and loopback contention from many suites, which affects the 100ms timeout and the `waitFor` limits. It is not shared state.

### Q4: rate limit

- `server/src/app.ts:42`: `const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);`
- `server/src/app.ts:44-53` (source):
  ```
   * Exempts an experiment stack's own loopback clients from the global limit
   * only. @fastify/rate-limit copies the global options, `allowList` included,
   * into every route that sets its own `config.rateLimit`, so a plain loopback
   * check would also lift those limits, among them the paid dispatch's 10 per
   * minute (`POST /experiments/runs`). A route with its own limit keeps it.
   */
  function loopbackOnGlobalLimit(req: FastifyRequest): boolean {
    return LOOPBACK.has(req.ip) && req.routeOptions.config?.rateLimit == null;
  }
  ```
- Registration, `app.ts:118-124`: `if (config.nodeEnv !== 'test') { await app.register(rateLimit, { max: 120, timeWindow: '1 minute', ...(config.experiment ? { allowList: loopbackOnGlobalLimit } : {}), }); }`
- Comment at `app.ts:112-117` explains the reason.
- `/health` and `/health/ready` set `config: { rateLimit: false }` (`app.ts:127`, `app.ts:131`). I did not trace how `config.experiment` is derived.
- Scope, confirmed against source: the exemption applies only when `config.experiment` is set, only to loopback IPs, and only to routes with no `config.rateLimit`. The test environment skips the limit entirely.
- `server/docs/architecture.md:22-24` (module docs tier): "Registers helmet, CORS (origin = `http://localhost:${WEB_PORT}`), the SSE plugin, and the global 120/min rate limit, which is skipped when `NODE_ENV=test` (`src/app.ts:89-96`)." The `src/app.ts:89-96` line references are stale. The code is now at lines 118-124.
- `docs/architecture/00_ARCHITECTURE_OVERVIEW.md:534-535`: "- a global request rate limit outside tests;" and "- tighter rate limits on expensive review and connection-test endpoints;". The security list starts at line 529 ("The API currently applies:").
- The overview also has a mermaid node at line 120 ("Helmet · CORS · rate limit · SSE") and an intent-route sentence at line 483.

### Q5: agent-browser

- `.github/workflows/e2e-web.yml:114-121`: line 115 is `- name: Install agent-browser`. Lines 117-119 are a comment: "Pinned: an unpinned install picked up 0.45.1 (2026-12-15), whose hidden scrollbars and stricter clicks broke flows 07a, 10 and 11 on an unchanged main. Upgrade on purpose, after a full hermetic run with the new version." Line 120 is `npm i -g agent-browser@0.45.1`. Line 121 is `agent-browser install --with-deps`.
  - The comment's wording is odd for a pin to the version it says broke the flows. This is for the caller to check. It is not in the scoped questions.
- `README.md:220` and `:223`: `npm i -g agent-browser && agent-browser install   # CLI + Chrome for Testing`. Unpinned.
- `TESTING.md:77`: `npm i -g agent-browser && agent-browser install`. Unpinned.
- `e2e/AGENTS.md:16`: `npm i -g agent-browser && agent-browser install   # once — downloads Chrome for Testing`. Unpinned.
- `e2e/README.md:52-53`: line 52 is the comment "# 1. install the agent-browser CLI once (downloads Chrome for Testing)". Line 53 is `npm i -g agent-browser && agent-browser install`. Unpinned.
- `scripts/e2e.sh:93-94`: `command -v agent-browser >/dev/null || \` followed by `warn "agent-browser not found — install once: npm i -g agent-browser && agent-browser install"`. Unpinned.
- `e2e/docs/agent-browser-usage.md:4-8`: "The suite is pinned to nothing: CI installs the latest `agent-browser`, and local runs use whatever is installed (`agent-browser --version`). Limits found with **0.27.0** are recorded in [`../LEARNINGS.md`](../LEARNINGS.md)". This is now wrong, because CI pins 0.45.1. The 0.27.0 sentence is a separate historical statement.

## Conflicts

- **Operator guide against `cli.ts`:** the code wins. The guide (1023-1028) implies `authorize` run by hand is unguarded, but `cli.ts:114-164` enforces the guards listed under Q1.
- **`server/docs/architecture.md:24` against `app.ts`:** the line references `src/app.ts:89-96` are stale (the code is at 118-124). The doc also omits the experiment-mode loopback exemption. The code wins.
- **`e2e/docs/agent-browser-usage.md:4-5` against the CI workflow:** "pinned to nothing / latest" is contradicted by `e2e-web.yml:120`. The workflow wins.
- **Workflow comment against pin version:** the comment says 0.45.1 caused the breakage, and the pin is also 0.45.1. The brief says to pin 0.45.1 as CI does, so follow the file. This is flagged under Open questions.

## Open questions

- Vitest's installed version and default pool could not be read, because `server/node_modules` is absent. Run `cd server && pnpm install` and read `node_modules/vitest/package.json`, or `pnpm exec vitest --version`. The lockfile says 2.1.9.
- Does an X3 lifecycle's `authorize` call go through `cli.ts`, and so take `authorize.lock` as well as `authorization.lock`? The stub in the runbook test (`STUB_AUTHORIZE_DELAY`, the `pnpm.log` check) probably replaces pnpm and `cli.ts`. I did not read the guide's X3 block (line 1040 onward) or the stub.
- I did not check whether the guide's other `authorize` examples (the "Authorizing a paid phase" section, X2 step 6, Gate 4 step 6) call `cli.ts` or something else.
- The workflow comment at `e2e-web.yml:117` says 0.45.1 broke flows, yet the pin is 0.45.1. The caller should look at this.
- No other mention of the HW2 `authorize` guards was checked in `server/docs/`, `server/LEARNINGS.md` or `INSIGHTS.md`. I also did not read the root `LEARNINGS.md` or `INSIGHTS.md`, the module `LEARNINGS.md` or `INSIGHTS.md`, or `docs/ai-context/01_PRODUCT_BOUNDARY.md`. None of the questions turned on capability status.
- I did not look at git history for PR #50 or #51.

## Context pack

### `docs/plans/HW2-experiment-operator-guide.md` (edit target)
Lines 1015-1032 are quoted in full under Q1. The edit targets are lines 1023-1028 (the "What the lock does not cover" bullet and its four sub-bullets, with line 1030 "Never run any of them...").

### `server/src/experiments/hw2/cli.ts` (rely on; do not edit)
```
76  /** Create `path` exclusively (mode 0600): fails if anything, a symlink included, is already there. */
78    const fd = openSync(path, 'wx', 0o600);
86  /** Stacks other than `stackId` whose directory holds a `capability.json` (a symlink counts). */
106 * Enforced on every authorization path, not only the guide's X3 block:
107 * - never replaces anything: an existing `capability.json` or
108 *   `capability.token` (or a symlink at either path) is refused;
109 * - refused while another stack holds a live `capability.json`, because what
110 *   it spends is in no ledger yet;
111 * - one `authorize` at a time across all stacks (`authorize.lock`, created
112 *   exclusively and removed afterwards; a leftover one is refused, not stolen).
122   const lock = join(dir, '..', 'authorize.lock');
124     writeExclusive(lock, `${process.pid}\n`);
126     throw new Error(`Another authorize holds ${lock} (or it was left behind): nothing was authorized; remove it by hand only when no authorize runs`);
131     rmSync(lock, { force: true });
137   if (others.length > 0) throw new Error(`Another stack holds a live capability (${others.join(', ')}): its spend is in no ledger yet; nothing was authorized`);
155     throw new Error(`${capPath} already exists (or is a symlink): a capability is never replaced; revoke it and investigate`);
528   case 'authorize': {
531       const capability = writeCapability({ stackId: stack.stackId, phase, budgetUsd: Number(need(flags, 'budget')), hours: Number(flags.hours ?? 12) });
```
No occurrence of `authorization.lock` in this file (grep over `server/`: only `hw2-settlement-runbook.test.ts:35,159`).

### `server/test/hw2-authorize-guard.test.ts` (coverage)
```
27  it('writes both files exclusively with mode 0600 and releases its lock', () => {
42  it('refuses a symlinked capability path and writes nothing through it', () => {
61  it.each([['a file', false], ['a symlink', true]])("refuses while another stack holds a live capability (%s)", ...
78  it('a leftover authorize.lock is refused, not stolen', () => {
86  it('two authorize processes on two stacks at once: exactly one capability afterwards', async () => {
```

### `server/test/hw2-settlement-runbook.test.ts` (Part A edit target)
```
22  const run = promisify(execFile);
149 async function x3(api: string, script: string, env: Record<string, string> = {}, stack = X3) {
151     const { stdout, stderr } = await run('bash', ['-c', `${prelude(api, stack)}\n${script}`], { cwd: join(REPO, 'server'), env: { PATH: process.env.PATH ?? '', HOME: home, ...env } });
152     return { code: 0, out: `${stdout}${stderr}` };
154     const e = err as { code: number; stdout: string; stderr: string };
155     return { code: e.code, out: `${e.stdout}${e.stderr}` };
419 it('12. two concurrent lifecycles on one stack: exactly one authorizes', async () => {
423   const [a, b] = await Promise.all([x3(api, script, { STUB_AUTHORIZE_DELAY: '1' }), x3(api, script, { STUB_AUTHORIZE_DELAY: '1' })]);
424   const results = [a, b].sort((p, q) => p.code - q.code);
425   expect(results.map((r) => r.code)).toEqual([0, 1]);
426   expect(results[1]!.out).toContain('another lifecycle holds');
427   expect(pnpmLog().match(/ authorize /g)).toHaveLength(1);
428   expect(existsSync(authorizationLock())).toBe(false);
429 }, 30_000);
431 it('12. two concurrent lifecycles on different stacks: one authorization lock, exactly one authorizes', async () => {
437   const [a, b] = await Promise.all([x3(await stackApi(), script, env), x3(await stackApi({}, {}, X4), script, env, X4)]);
438   const results = [a, b].sort((p, q) => p.code - q.code);
439   expect(results.map((r) => r.code)).toEqual([0, 1]);
440   expect(results[1]!.out).toContain('another lifecycle holds');
441   expect(pnpmLog().match(/ authorize /g)).toHaveLength(1);
442   expect(existsSync(authorizationLock())).toBe(false);
443 }, 30_000);
```
Note that `out` merges stdout and stderr. Per-lifecycle stdout and stderr are not separately available from `x3` today, and `x3` is used by about 25 other call sites that destructure `{ code, out }` (lines 285-515). I did not verify this count exactly.

### `server/test/llm-abort.test.ts` and `server/vitest.config.ts` (Part B)
```
llm-abort.test.ts:41  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
llm-abort.test.ts:68  const previous = process.env[env];
llm-abort.test.ts:77  process.env[env] = `${srv.url}${path}`; // read by the SDK constructor
llm-abort.test.ts:83  await expect(llm.completeStructured(structured({ timeoutMs: 100 }))).rejects.toBeInstanceOf(TimeoutError);
vitest.config.ts:11-20  test: { globals, environment, include, setupFiles: ['test/setup/isolate-database.ts'], testTimeout: 120_000, hookTimeout: 120_000 }  (no pool/isolate keys)
package.json:48  "vitest": "^2.1.8"      pnpm-lock.yaml:2528  vitest@2.1.9
```
Pool default is not verified in the repo (see Open questions).

### `server/src/app.ts` (relied on, do not edit)
Lines 42, 44-53 and 118-124 are quoted under Q4 (the `LOOPBACK` set, the `loopbackOnGlobalLimit` comment and function, and the registration with `...(config.experiment ? { allowList: loopbackOnGlobalLimit } : {})`).

### `server/docs/architecture.md` (edit target)
```
22  5. Registers helmet, CORS (origin = `http://localhost:${WEB_PORT}`), the SSE
23     plugin, and the global 120/min rate limit, which is skipped when
24     `NODE_ENV=test` (`src/app.ts:89-96`).
```
The `src/app.ts:89-96` reference is stale. Other line references in this doc, such as `src/app.ts:67`, `:81` and `:100-104`, may be stale too. I did not check them.

### `docs/architecture/00_ARCHITECTURE_OVERVIEW.md` (edit target)
```
529 The API currently applies:
534 - a global request rate limit outside tests;
535 - tighter rate limits on expensive review and connection-test endpoints;
```

### agent-browser lines (edit targets, all unpinned)
```
.github/workflows/e2e-web.yml:120   npm i -g agent-browser@0.45.1
.github/workflows/e2e-web.yml:121   agent-browser install --with-deps
README.md:223        npm i -g agent-browser && agent-browser install   # CLI + Chrome for Testing
TESTING.md:77        npm i -g agent-browser && agent-browser install
e2e/AGENTS.md:16     npm i -g agent-browser && agent-browser install   # once — downloads Chrome for Testing
e2e/README.md:53     npm i -g agent-browser && agent-browser install
scripts/e2e.sh:94    warn "agent-browser not found — install once: npm i -g agent-browser && agent-browser install"
e2e/docs/agent-browser-usage.md:4-8  The suite is pinned to nothing:
                     CI installs the latest `agent-browser`, and local runs use whatever is
                     installed (`agent-browser --version`). Limits found with **0.27.0** are
                     recorded in [`../LEARNINGS.md`](../LEARNINGS.md); this page links to them
                     rather than repeating them.
```
`README.md:220` is the sentence "drive the `agent-browser` CLI:" preceding the code line. I did not read the full context of those lines beyond what the grep showed.
