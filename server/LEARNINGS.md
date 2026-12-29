# Learnings — server

API and persistence guidance maintained by
[`engineering-insights`](../.claude/skills/engineering-insights/SKILL.md). Apply
it unless current source contradicts it; then trust the source and add a dated
correction. Repo-intel remains server-scoped;
`*/src/vendor/shared/**` belongs in [`../LEARNINGS.md`](../LEARNINGS.md).

---

## What Works

## What Doesn't Work

- **2026-09-17** — Persisted `jobs` rows do not make the queue recoverable. The
  table exists and rows are written, but execution is an in-process `p-queue`: a
  restart loses every queued job and leaves its row behind. Do not design on the
  assumption that a job survives a crash. Evidence:
  `server/src/db/schema/ops.ts:6` (`jobs`),
  `server/src/platform/jobs.ts:30` (`JobRunner`)

- **2026-10-23** — Settling HW2 spend from the ledgers an operator names does
  not work: a forgotten exploration stack silently drops out of the
  conservative total (a synthetic X3 left out undercharged by $0.0103), even
  with the `(stack_id, slot_id)` keys of the cross-stack entry under *Codebase
  Patterns*. Settle by enumerating
  `~/.devdigest/hw2-experiments/hw2f-*/ledger.jsonl` instead. A ledger exists
  only once its stack reserved a slot, so unpaid stacks add nothing. Print each
  stack's charge so the operator can confirm the list. Evidence:
  `docs/plans/HW2-experiment-operator-guide.md` ("If stack E stops
  unexpectedly", step 3), checked verbatim against the runner's
  `Ledger.slots()` + `spent()` in 8 scenarios, including a nested copy that
  must not count and the read-only real ledgers.

- **2026-10-23** — Correction to the entry above: discovery alone does not
  stop a ledger from being omitted. It trades one silent omission for
  another:
  - **Naming the ledgers** fails closed when a named stack's directory is
    gone, but silently skips a stack nobody named.
  - **Globbing them** finds every stack present, but a stack whose directory
    disappeared simply drops out, with exit 0. X's USD 0.01022896 vanished in
    a test.

  Do both: discover every ledger, and pin the closed stacks (here X and X2)
  with their recorded charges. Require every named open stack, and fail on any
  unreadable or malformed ledger line. Evidence: the step-3 script of "If
  stack E stops unexpectedly" in `docs/plans/HW2-experiment-operator-guide.md`;
  `server/test/hw2-settlement-runbook.test.ts`, which runs that script
  verbatim against the runner's `Ledger` + `spent()` (seven mutations each
  fail a test).

- **2026-10-23** — A fail-closed "every ledger must exist" check also locks
  out a stack's first use. The runner writes a ledger only when it reserves
  the first slot, so a fresh stack has none, and the proposed X3 check failed
  with "ledger missing" before X3's first authorization. The earlier test had
  hidden this by giving X3 an empty ledger file that the runner never writes.

  First use has to be declared and proven, not inferred from absence:
  - the stack's `--serve` directory exists, without a kept token from an
    earlier slot or a runner lock;
  - its live server has no run for any slot `run` could take.

  The capability of the lifecycle in progress is allowed, which a second check
  before dispatch would otherwise have refused. Evidence:
  `docs/plans/hw2-settle.py` (`SETTLE_NEW`), the X3 procedure in
  `docs/plans/HW2-experiment-operator-guide.md`, and
  `server/test/hw2-settlement-runbook.test.ts`, which runs the guide's blocks
  verbatim against the runner's `Ledger`, a mock stack API and a stub `pnpm`.
  Six mutations each fail a test.

- **2026-10-23** — A lock per stack does not protect a budget that the stacks
  share. The X3 lifecycle locked its own stack's directory, and the
  settlement read only ledgers. A capability exists before its slot reaches a
  ledger, so a lifecycle on another stack could not see it.
  - **Reproduced:** two lifecycles on different stacks, each fitting the
    USD 0.15 exploration envelope on its own, both authorized, for 0.15540788
    together.
  - **Fix:** take one lock that all stacks share for the whole lifecycle, and
    refuse to size a capability while any other stack holds a live
    `capability.json`.

  When a limit spans several resources, lock at the scope of the limit, and
  count the spend that has been granted but not yet recorded. Evidence:
  `docs/plans/hw2-settle.py` (`SETTLE_NEXT_STACK`), the X3 lifecycle in
  `docs/plans/HW2-experiment-operator-guide.md` (`authorization.lock`), and
  `server/test/hw2-settlement-runbook.test.ts` ("two concurrent lifecycles on
  different stacks"). Reverting to the per-stack lock fails that test.

- **2026-10-24** — The API's global rate limit (120 requests per minute per
  client) is off whenever `nodeEnv` is `test`, so no unit or DB-backed test
  can show a client tripping it. A real experiment stack runs in development
  mode. There, the X3 checks (about 17 calls each), the previews and the
  runner's 1/s polls reached 166 calls in 60 s:
  - 46 runner polls got 429;
  - in one run the pre-dispatch check got 429 and the lifecycle aborted.

  Every 429 failed closed. Exercise a client of this API end to end against a
  stack in development mode, not only through `inject()` under test. On an
  experiment stack, loopback is now exempt. Evidence: `server/src/app.ts`
  (`rateLimit` registration), `server/test/experiment-rate-limit.test.ts`, and
  the simulation logs in `~/.devdigest/hw2-experiments/integration-20261024b/sim/`.

- **2026-12-28** — The `mkdir` command is not a portable lock; only the
  `mkdir(2)` call is. In uutils coreutils (Ubuntu 26.04 ships 0.8.0 to 0.10.0,
  and `ubuntu-latest` runners now use 26.04), `mkdir` without `-p` checks
  `exists()`, calls `mkdir(2)`, and then treats any error as success if the
  path is a directory. Two callers that both pass the first check both exit 0.
  Upstream 0.12.0 has the fix (`Err(_) if config.recursive && path.is_dir()`).
  - **Effect:** two X3 lifecycles held `authorization.lock` at once. It showed
    as a rare CI failure of both "two concurrent lifecycles" tests (runs
    51944114572 and 52378537186, first attempts), never on GNU coreutils.
  - **Reproduced:** with a stand-in `mkdir` that does the same three steps,
    the old block fails both tests with CI's `rmdir: failed to remove
    .../authorization.lock`.
  - **Fix:** the guide's block calls `os.mkdir` through `python3 -I`.

  A rerun that passes hides this kind of failure: a run's conclusion shows
  only its last attempt, so check the attempt count too. Evidence:
  `src/uu/mkdir/src/mkdir.rs` in uutils/coreutils at 0.10.0 and 0.12.0, the X3
  lifecycle in `docs/plans/HW2-experiment-operator-guide.md`, and
  `server/test/hw2-settlement-runbook.test.ts` ("the lock holds even where the
  mkdir command reports success").

## Codebase Patterns & Tool / Library Notes

- **2026-09-17** — `run-executor` fills only three of `assemblePrompt`'s optional
  slots — `callers`, `repoMap` and `prDescription`. `skills`, `memory` and `specs`
  are always null and the corresponding prompt sections are never emitted, so the
  trace showing them empty is correct, not a rendering bug. Evidence:
  `server/src/modules/reviews/run-executor.ts:198-205`
  (`ReviewRunExecutor.runOneAgent`),
  `server/src/modules/reviews/run-executor.ts:425`
  (`ReviewRunExecutor.traceFromBuffer`)

- **2026-09-18** — Drizzle's migrator (`drizzle-orm` 0.38.4) runs a
  `meta/_journal.json` entry only if its `when` is newer than the latest
  `created_at` in `drizzle.__drizzle_migrations`. It never compares the stored
  `hash`, and never reads a `.sql` the journal does
  not list. So an edit to an applied migration reaches only DBs that have not
  run it yet, and an entry older than a DB's latest (restored or merged from
  another branch) is silently skipped there — apply its DDL by hand. Evidence:
  `server/src/db/migrate.ts:30` (`runMigrations`); `migrate()` in
  `drizzle-orm/pg-core/dialect.js`; commit `2006964`.

- **2026-09-23** — Correction to the 2026-09-17 prompt-slot entry: the studio
  executor now resolves an agent's enabled linked skills in link order and
  passes them to `reviewer-core`; only memory and project specs remain unused
  optional slots. Preserve the workspace/effective-enabled filter when changing
  prompt inputs. Evidence: `server/src/modules/reviews/run-executor.ts:190`
  (`ReviewRunExecutor.runOneAgent`),
  `server/src/modules/agents/repository.ts:208`
  (`AgentsRepository.enabledSkillsForPrompt`).

- **2026-10-13** — `RunBus.isCancelled()` is not a reliable cancellation signal
  after any await: `cancelRun` calls `runBus.complete()` right after
  signalling, and `complete()` clears the flag. Check the durable
  `agent_runs.status = 'cancelled'` instead, and keep terminal writes
  compare-and-set from `running`. The persisted trace is built from the bus
  buffer (`RunLogger.logFor`), so events published after `complete()` must
  still be buffered even though they are no longer emitted. Evidence:
  `server/src/platform/sse.ts` (`RunBus.complete`, `RunBus.publish`),
  `server/src/platform/run-logger.ts:94` (`RunLogger.logFor`),
  `server/test/run-lifecycle.it.test.ts`.

- **2026-10-19** — `new MockGitClient()` returns a canned one-file diff
  (`src/config.ts` with a fake `sk_live_` key) from `diff()`, so in a test
  `loadDiff` takes it and never reaches the `pr_files` fallback: a test that
  means to review a seeded PR's stored patches silently reviews that canned
  diff instead. Pass `new MockGitClient({ diff: '' })` (no files → fallback)
  when the stored patches are what is under test. Evidence:
  `server/src/adapters/mocks.ts:284` (`MockGitClient.diff`),
  `server/src/modules/reviews/diff-loader.ts` (`loadDiff`); every slot in
  `server/test/experiments.it.test.ts` was refused for a diff-hash mismatch
  until the test used the empty diff.

- **2026-10-19** — Intent derivation resolves its own provider: the
  `review_intent` feature model defaults to **openai**, while the seeded
  reviewers use openrouter. A test that injects only an openrouter provider
  and asserts "no provider call" around an intent path passes without the
  intent call ever reaching `container.llm` (it stops at `skipped_no_key`). In
  PR #22 the experiment-mode intent guard test was vacuous until it injected
  an openai provider; a mutation that disabled the guard proved it. Inject the
  provider the path actually resolves (`resolveFeatureModel`), and confirm a
  "nothing was called" test with a mutation. Evidence:
  `server/src/vendor/shared/contracts/platform.ts` (`FEATURE_MODELS`,
  `review_intent.defaultProvider`), `server/src/modules/intent/service.ts`
  (`runDerivation`), `server/test/experiments.it.test.ts` (intent refusal).

- **2026-10-19** — `LocalSecretsProvider` reads its key file once per process
  and keeps the result, including an empty result when the file is missing or
  is not valid JSON. A key written after the API started is therefore invisible
  until a restart: an experiment stack started before its
  `~/.devdigest/hw2-experiments/secrets.json` existed reports
  `openrouter_key_configured: false`. Deleting the file does not remove a key
  from a running server either. Create the key file before starting the server,
  and to revoke a key, restart the server or revoke the key at the provider.
  Nothing checks the file's mode. Evidence:
  `server/src/adapters/secrets/local.ts:25,33` (`LocalSecretsProvider.load`),
  `server/src/platform/container.ts:87` (one provider per container).

- **2026-10-20** — In a single-table Drizzle select, column references inside
  a `sql` template are rendered **unqualified** (`"id"`, `"workspace_id"`).
  Inside a correlated subquery they then bind to the subquery's own tables, not
  to the outer row. The first linked-skill count for `GET /agents` rendered
  `… on "id" = "skill_id" and "workspace_id" = "workspace_id" where "agent_id" =
  "id"`, typechecked, and returned 0 for every agent. Build the subquery with
  the query builder (a joined select qualifies its own columns) and qualify the
  outer columns explicitly with
  `` sql`${table}.${sql.identifier(column.name)}` ``. Print the SQL with
  `new QueryBuilder()…toSQL()` to check it. Evidence:
  `server/src/modules/agents/repository.ts` (`AgentsRepository.list`),
  `server/test/agent-skill-count.it.test.ts` (four count tests failed on the
  unqualified version).

- **2026-10-20** — Two facts about the HW2 experiment runner bind a
  confirmatory run to one disposable stack.
  - **The manifest freezes `stack.database`,** and `scripts/e2e.sh --serve`
    creates a new `devdigest_hw2f_<nonce>` on every start. A manifest
    generated before a restart, or on another stack, can never match the one
    `run` recomputes, so `run` refuses (zero cost). Generate the manifest,
    commit the preregistration and run, all on one stack that is never
    restarted. A preregistration-only commit is safe: the implementation
    fingerprint ignores it.
  - **Spend accounting is per stack.** The server's budget is recomputed from
    that stack's database, and the runner's ledger lives in a per-stack
    directory. A replacement stack therefore starts from zero recorded spend.
    After a crash, settle the old ledgers offline with `charge()` and keep any
    new `authorize --budget` within the remainder.

  Evidence: `server/src/experiments/hw2/cli.ts` (`currentManifest`: `stack:
  { database: identity.database, … }`, and the `run` comparison
  `manifestFingerprint(current) !== manifestFingerprint(frozen)`),
  `scripts/e2e.sh` (`NONCE` → `PG_DB`),
  `server/src/experiments/hw2/budget.ts` (`charge`, `spent`),
  `server/test/hw2-manifest-identity.test.ts`.

- **2026-10-20** — "One `kind = 'review'` row per agent run" is a convention of
  the code, not a guarantee in the schema. Today `ReviewRunExecutor.runOneAgent` inserts
  exactly one review per run, and `runReview` creates a fresh run per agent per
  request. But `reviews.run_id` has no unique constraint and no foreign key, so
  any per-run aggregate read through `reviews` (such as PR-list cost) must
  deduplicate by run id. Otherwise it is counted once per review row. Evidence:
  `server/src/db/schema/reviews.ts:19` (`runId`),
  `server/src/db/migrations/0008_striped_lady_deathstrike.sql:1`,
  `server/src/modules/reviews/run-executor.ts:219` (single `insertReview`),
  `server/src/modules/pulls/routes.ts:176` (distinct-run guard), and
  `server/test/reviews.it.test.ts` ("counts a run's cost once…"), which fails
  against the earlier per-row sum (0.09 instead of 0.05).

- **2026-10-21** — A fake API that makes up its own hash can only show that
  a value exists, not that it is right. The HW2 runner's `FakePreviewApi`
  returned `sha256(canonicalJson(skill ids))` as the Skill fingerprint, while
  the server hashes the skills' prompt blocks (`toSkillPromptBlock`). So
  `conditionPreview` could only check "non-empty for `with`, empty for
  `without`", and a preview carrying the wrong skill would have passed Phase 0.
  Have the fake use the production formula. Recompute the expected value in
  the code under test from the real input (here the target skill's current
  body). Add one DB-backed assertion that the real server produces exactly
  that value, so fake and server cannot drift apart. Evidence:
  `server/src/experiments/hw2/cli.ts` (`expectedSkillFingerprint`,
  `phase0Problems`), `server/test/hw2-runner.test.ts` (the "wrong-skill" mode;
  disabling the check fails 5 tests), and `server/test/experiments.it.test.ts`
  ("a preview reflects the linked skills").

- **2026-10-22** — Extension of the 2026-10-20 "Spend accounting is per stack"
  entry above: when several stacks' ledgers are settled together, key each slot
  by `(stack_id, slot_id)`, never by `slot_id` alone. Slot ids are local to a
  stack: X and X2 both had an `x-18-without-1`. Under a fold keyed by slot id,
  "first terminal state wins" makes one stack's slot hide the other's, so the
  total silently depends on the order of the ledgers. The operator guide's
  offline settlement example did this. On the real X and X2 ledgers it charged
  $0.020229 or $0.010408, depending on the order, instead of $0.02040788. Both
  results are too low, which overstates the remaining budget.
  - Fix: take the stack id from the ledger's directory name.
  - Check the corrected block against the runner's own fold as an oracle: one
    `Ledger(dir).slots()` per stack, then `spent()`.

  Evidence: `docs/plans/HW2-experiment-operator-guide.md` ("If stack E stops
  unexpectedly", step 3), `server/src/experiments/hw2/ledger.ts`
  (`Ledger.slots`), and a hermetic check of 23 assertions over every ledger
  order. It ran on synthetic ledgers and on read-only copies of the real ones,
  outside the repository, in
  `~/.devdigest/hw2-experiments/settlement-audit-20261022T2215Z/`.

- **2026-10-22** — With OpenRouter as it behaved in HW2 Gate 3, the experiment
  eligibility rule cannot prove a single upstream attempt. `evaluateSlot`
  accepts one of two proofs:
  - router metadata with both `attempt` and `attemptsCount` equal to 1. But
    `attemptsCount` is `raw.attempts.length`, and OpenRouter's
    `openrouter_metadata` had `attempt: 1` and no `attempts` array in both
    completed slots;
  - a found generation record with one provider response. But the in-run
    lookup is fixed at 5 tries 1 s apart, about a 4 s window, while the record
    appeared 29–38 s after completion (see the 2026-10-21 lag entry in
    `reviewer-core/LEARNINGS.md`).

  So both completed Gate 3 slots evaluate as `unverified`, not counted, and a
  Gate 4 run under these conditions would be `incomplete` whatever it
  detects. The report reads the stored experiment block and does not look the
  generation up again.

  Before relying on a provenance rule, run it on a real completed slot. A
  passing fixture only shows that the rule accepts the fields it expects, not
  that the provider sends them.

  Evidence: `server/src/experiments/hw2/eligibility.ts` (`singleAttemptProven`),
  `reviewer-core/src/llm/openrouter-metadata.ts:39` (`attemptsCount`),
  `server/src/platform/config.ts:140` (`generationLookup`), and the
  `routerMetadataRaw` of the exported Gate 3 traces.

- **2026-10-23** — Extension of the eligibility entry above: the blocker had a
  second cause, which showed only when the rule ran on the generation records
  that Gate 3 read 29–38 s after each response. Even a found record was
  rejected. Eligibility compared the record's `model` with the *requested*
  slug, but OpenRouter's records name the dated served version:
  - the generation `model`, the router's selected model, and each provider
    response's `model_permaslug` were all `deepseek/deepseek-v4-flash-20260423`;
  - the chat response's `model` echoes `deepseek/deepseek-v4-flash`.

  That mismatch also blocked the single-attempt proof, so lengthening the
  lookup alone would not have unblocked Gate 4.

  The unit fixtures had hidden both causes. They were invented, not observed:
  - router metadata with `attempts: [{}]`;
  - a generation `model` equal to the requested slug.

  Build provenance fixtures from a real record's shape, and apply a new
  eligibility rule to preserved real records before trusting it.

  Evidence: `server/test/hw2-generation-lookup.test.ts` (Gate 3 shapes),
  `server/test/hw2-runner.test.ts` (fixtures corrected),
  `server/src/experiments/hw2/eligibility.ts` (`servedModel`), and the sealed
  records in `~/.devdigest/hw2-experiments/hw2f-f53ed971/gate3-slot1/` and
  `hw2f-39febf41/gate3-x-18-without-1/`.

- **2026-10-23** — Node's built-in `fetch` without a `signal` is not
  unbounded, but its only limit is undici's 300 s headers timeout. The HW2
  runner's stack client passed no signal. Against a loopback server that
  accepts and never answers, it gave up after 300.9 s (`TypeError: fetch
  failed`, cause `UND_ERR_HEADERS_TIMEOUT`).

  A deadline checked only between requests, as in `runSlot`'s poll loop,
  therefore holds only if every request is bounded below the deadline's
  margin. Give each request its own `AbortSignal.timeout`; it covers the body
  too. Evidence: `server/src/experiments/hw2/api.ts`
  (`API_REQUEST_TIMEOUT_MS`), `server/test/hw2-api-timeout.test.ts`, which
  fails when the signal is removed.

- **2026-12-20** — `@fastify/rate-limit` 11 copies the global options into
  every route that sets its own `config.rateLimit` (`mergeParams` is an
  `Object.assign` of the global and route options). A global `allowList`
  therefore lifts the per-route limits too, not only the global one. Correction
  to the 2026-10-24 rate-limit entry above: as first written, the
  experiment-mode loopback exemption also lifted the paid dispatch's 10 per
  minute (`POST /experiments/runs`). A probe route limited to 3 answered six
  200s from loopback, against three 200s and three 429s without the
  exemption. To exempt a client from the global limit alone, have `allowList`
  also check that `req.routeOptions.config?.rateLimit` is unset. Evidence:
  `server/src/app.ts` (`loopbackOnGlobalLimit`),
  `server/test/experiment-rate-limit.test.ts` (the two route-limit tests fail
  when the route check is removed).

- **2026-12-24** — Two js-tiktoken facts make `TiktokenTokenizer.count`
  unsafe on untrusted text, and both still apply to every caller except
  Project Context.
  - **Cost is quadratic in the length of one pre-tokenizer piece.** Measured on
    this host: `'a'.repeat(8000)` takes 7.7 s, 16,000 takes 28 s, and 32,000
    takes 107 s. A run of spaces behaves the same, while 32,000 characters of
    prose take 6 ms. A 256 KiB document made of 32-letter runs takes 989 ms.
    A byte cap therefore does not bound CPU time, and `encode` blocks the
    event loop synchronously.
  - **Special-token text throws, and the adapter then latches.** `encode`
    defaults to `disallowedSpecial = "all"`, so one count of text containing
    `<|endoftext|>` throws. The adapter's `catch` sets `broken = true`, and
    every later count in the process falls back to chars/4: the same prose
    counted 201 tokens before and 225 after. chars/4 also under-counts CJK and
    emoji, so a budget check on that estimate can be bypassed.

  Project Context guards only its own calls
  (`server/src/modules/project-context/tokens.ts`). It counts
  `replaceAll('<|', '< |')`, and it slices pieces over 16 UTF-8 bytes on code
  points. That puts the measured worst case for a 256 KiB document at about
  0.93 s, and sliced CJK counts match exact counts to 1.000. Slices smaller
  than 16 bytes are not faster, because each `encode` call has a fixed
  overhead. The proper fix belongs in the adapter: `encode(text, [], [])`,
  latching only a failed `getEncoding`, with the slicing moved behind the
  port. Evidence: `server/src/adapters/tokenizer/index.ts:31-41` and
  `server/test/project-context-tokens.test.ts`.

- **2026-12-24** — Three `SimpleGitClient` facts for commit-pinned reads.
  - **`raw` decodes output as UTF-8.** In `ls-tree -z` output, a file name
    that is not valid UTF-8 comes back with U+FFFD, so `git show <sha>:<path>`
    cannot read it back. Project Context discovery drops such entries.
  - **Git discovery climbs to the parent directory.** Without
    `--git-dir=<clone>/.git`, a clone directory that has no `.git` is answered
    by the enclosing repository. Under `./clones` that is the DevDigest
    checkout. `listFilesAt` passes the flag; `currentHead`, `diff` and
    `readFile` still do not.
  - **Every call builds a new `simpleGit` instance,** so simple-git's process
    limit never applies. Callers must bound their own concurrency (p-queue).

  Evidence: `server/src/adapters/git/simple-git.ts` (`listFilesAt`,
  `parseLsTree`), `server/src/modules/project-context/discovery.ts`, and
  `server/test/git-pinned-reads.test.ts` (the 0xE9 file name).

- **2026-12-24** — `POST /repos/:id/resync` cannot recover a failed or
  missing clone. `resyncRepo` returns `degraded` with `no_clone` when
  `repos.clone_path` is null, and a missing directory fails `git.sync`. In
  neither case does it re-clone or create a `clone` job. Only
  `POST /repos/:id/refresh` enqueues a new clone. This extends the
  2026-09-17 `jobs` entry above: nothing reaps `jobs` rows at boot, so a clone
  job that was `queued` or `running` across a restart keeps Project Context
  `cloning` until a new clone job is created. Evidence:
  `server/src/modules/repo-intel/service.ts:147-160`,
  `server/src/modules/repos/service.ts:113-120`, and
  `server/src/modules/project-context/service.ts` (`repoStatus`).

- **2026-12-25** — `maxRetries: 0` on `completeStructured` does not mean one HTTP
  request: it only turns off the JSON reprompt. The OpenAI and Anthropic adapters
  also wrap each call in `withRetry` (3 retries), and every provider's SDK client
  resends up to 2 more times by itself. `StructuredResult.attempts` counts
  reprompts only, so it can say 1 after several requests. On OpenRouter a
  per-request `timeoutMs` is retried by the SDK too, so only an overall `signal`
  bounds the total time. To prove "one request", count at the HTTP layer.
  Evidence: `server/src/adapters/llm/openai.ts`, `server/src/platform/resilience.ts`,
  `reviewer-core/src/llm/openrouter.ts` (`completeExperiment` is the one
  single-request path), `openai` 4.104.0 `core.js` (`makeRequest`).

- **2026-12-25** — Opening a PR (`GET /pulls/:id`) replaces its stored files,
  patches and description but not `pull_requests.head_sha`; only the list sync and
  polling write that. The stored files can therefore be newer than the stored SHA.
  The intent `contextHash` covers paths and +/- counts, not patch text, so a commit
  that keeps the counts goes unnoticed until the next list sync. The refresh is
  also a delete followed by an insert outside a transaction, so a concurrent
  reader can see no files. Evidence: `server/src/modules/pulls/routes.ts`,
  `server/src/modules/intent/helpers.ts`.

- **2026-12-26** — Correction to the 2026-12-24 tokenizer entry and to the
  2026-12-25 entry on `GET /pulls/:id`, both fixed by SPEC-07. (1) The tokenizer
  adapter now calls `encode(text, [], [])`, so special-token text is ordinary
  text, never throws, and never switches the process to estimates; only a failed
  encoder load does. (2) A detail refresh now replaces files, commits,
  description, statistics, `files_head_sha` and the head in one transaction, and
  only when GitHub reports the same head before and after the read. Evidence:
  `server/src/adapters/tokenizer/index.ts`, `server/src/modules/pulls/snapshot.ts`,
  `server/src/modules/pulls/repository.ts` (`saveSnapshot`).

- **2026-12-26** — Octokit runs its own retry plugin under our `withRetry`. An
  aborted request surfaces there as a retryable status-500 error, and the
  plugin's backoff (1, 4 and 9 s) ignores the signal. A cancellable read needs
  `request: { signal, retries: 0 }`, and a retry loop must check the signal
  before the error's status. Reads without a signal still nest both retry
  layers. Evidence: `cancellable` in `server/src/adapters/github/octokit.ts`;
  `server/test/github-pull.test.ts` (6 tests fail without `retries: 0`).

- **2026-12-26** — Text from GitHub or a model can hold characters Postgres
  refuses: `text` rejects NUL, and `jsonb` also rejects lone surrogates. One NUL
  in a patch made every refresh of that PR fail, which kept an old snapshot that
  looked current. Replace them one for one before the write, so line numbers
  stay. Evidence: `storableText` in `server/src/modules/pulls/repository.ts`,
  `storableJson` in `server/src/modules/brief/helpers.ts`.

- **2026-12-26** — `cl100k_base` counts add up exactly across a cut that comes
  after a newline and before a visible character. A budget fitter can therefore
  count segments once and reuse them. Counting the whole text again for each
  candidate took 6.5 s of blocked event loop for a hostile PR, and 0.8 s with
  segments. Evidence: `createMeter` in `reviewer-core/src/brief/request.ts`,
  `server/test/brief-request.test.ts` (the additivity and work-bound tests).

- **2026-12-25** — A PR list sync can call GitHub's detail endpoint to fill
  missing diff stats while leaving the stored file paths at an earlier head.
  A matching file count cannot establish freshness. In tests, measure GitHub
  calls around the read under test, since setup may perform this extra fetch.
  Evidence: `server/src/modules/pulls/routes.ts:120` (stats backfill) and
  `server/test/blast-route.it.test.ts:175` (same-count head change).

- **2026-12-28** — Regenerating a branch's migration after a merge strands every
  database that ran the earlier version. Drizzle compares only the last applied
  `created_at` with each journal `when`, so the renamed migration runs again,
  fails on the existing columns and rolls the whole batch back. Fix the database
  by hand (drop the columns, delete the row in `drizzle.__drizzle_migrations`),
  and never by resetting the volume. Evidence:
  `server/src/db/migrations/0015_grey_true_believers.sql` and the last amendment
  in `docs/plans/L05-pr-brief-plan.md`.

## Decisions

## Recurring Errors & Fixes

- **2026-09-21** — On Windows, `tsx src/db/migrate.ts` and
  `tsx src/db/seed.ts` can exit successfully without running because their CLI
  guards compare the canonical `import.meta.url` (`file:///D:/...`) with a
  non-canonical `file://${process.argv[1]}` value (`file://D:\\...`). Normalize
  `process.argv[1]` with `pathToFileURL(resolve(...)).href` before relying on
  these scripts on Windows; until then, invoke the exported functions
  explicitly. Evidence: `server/src/db/migrate.ts:37` and
  `server/src/db/seed.ts:227` (CLI entrypoint guards); the same path comparison
  evaluated to `false` on Windows while explicit imports applied migrations and
  seed data.

- **2026-09-21** — Scope correction to the preceding Windows CLI-entrypoint
  entry: Windows is not a supported project-development environment for this
  checkout. Run database scripts and all other project tooling in Ubuntu 24.04
  WSL2; do not install Node or related development tools on the Windows host.
  Evidence: `pnpm db:migrate` and `pnpm db:seed` both executed their CLI paths
  successfully during `npm run e2e:hermetic` in WSL, followed by 7/7 passing
  browser flows.

- **2026-09-25** — When Drizzle replaces a boolean scaffold column with several
  semantically related columns, its interactive rename inference can generate a
  syntactically valid migration that drops the old value after adding defaults.
  Choose “create column” for each new field, then add an explicit data-copy
  statement before the generated drop; for conventions this preserves
  `accepted = true` as `status = 'accepted'`. Evidence:
  `server/src/db/migrations/0011_add_convention_evidence.sql:7` (status backfill).

- **2026-10-14** — In tests, `waitForPrRuns` does not mean the executor has
  finished for a run cancelled through the API: `cancelRun` writes `cancelled`
  immediately, so the poll returns while the executor is still in its catch
  path. Assertions such as "no review persisted" can then pass vacuously, and
  trace assertions fail intermittently. Wait for the run's trace (the
  executor's last step) with `vi.waitFor` before asserting. Evidence:
  `server/test/run-lifecycle.it.test.ts` failed once (`expected undefined to
  be defined` on the trace), then passed in 5 of 5 runs after the fix.

- **2026-10-14** — Extension of the 2026-10-14 `waitForPrRuns` entry: the
  race is not limited to API-cancelled runs. A successful run's status also
  commits (in its finalize transaction) before its trace is saved, so any test
  that reads `/runs/:id/trace` right after `waitForPrRuns` can get a 404. Call
  `waitForRunTrace(db, runId)` first. Evidence: `server/test/helpers/runs.ts`
  (`waitForRunTrace`); `reviews.it.test.ts` "runs a review: map-reduce …"
  failed in CI with `Cannot read properties of undefined (reading 'model')`.

- **2026-10-14** — The git adapter finds a clone at
  `<cloneDir>/<owner>/<name>`, computed at runtime. It never reads the stored
  `repos.clone_path`, which is only a presence check. A relative
  `DEVDIGEST_CLONE_DIR` (the `.env.example` value is `./clones`) resolves
  against the API process's working directory, so clones belong to the
  worktree they were imported from. **Reproduction:** several worktrees share
  one dev database; a repo is imported while the API runs from worktree A;
  the API is later started from worktree B. B then looks under its own
  `server/clones/`, finds nothing, and:
  - Conventions extraction fails with `422 Nothing to sample — clone and index
    the repository before running the scan`, although `/index-state` reports
    `full`.
  - Review and intent diffs silently fall back to the stored `pr_files`
    patches (`loadDiff`).

  **Fix:** set `DEVDIGEST_CLONE_DIR` to the same absolute path in every
  worktree's `server/.env`. Recloning is not automatically required:
  - **Reuse existing clones:** point it at the directory that already holds
    `<owner>/<name>` (here the absolute path of the importing worktree's
    `server/clones`). That is how the smoke test below recovered. Such a root
    disappears if that worktree is removed.
  - **Root independent of any worktree**, for example
    `/home/<user>/.devdigest/workspace` (the default when the variable is
    unset): repos must then be cloned or moved there.

  Evidence:
  `server/src/platform/config.ts:66-68` (`cloneDir` resolved against
  `process.cwd()`), `server/src/adapters/git/simple-git.ts:37-38`
  (`clonePathFor`), `server/src/adapters/git/simple-git.ts:129-130`
  (`readFile`), `server/src/modules/repo-intel/service.ts:146`
  (`clonePath` as presence check), `server/src/modules/conventions/service.ts:63-66`,
  `server/src/modules/reviews/diff-loader.ts:19-29`. Observed on the dev
  database: the API from `main` returned the 422 for a repo cloned from the
  `l01-feature` worktree, and extracted 9 candidates once
  `DEVDIGEST_CLONE_DIR` pointed to that worktree's `server/clones`.

- **2026-10-20** — On this WSL2 host, `git status` and `git add` can miss a
  rewrite that keeps the file's size. Two facts combine:
  - **The stat cache counts whole seconds.** The installed git 2.55 compares
    mtime and ctime only to the second, and trusts an entry's cached stat
    once the index is newer than the file.
  - **The wall clock is not monotonic.** About every 5.5 s it jumps ahead
    ~5.9 s, then back ~6.4 s some 12–16 ms later. dmesg shows thousands of
    journald `Time jumped backwards` lines.

  So an index written inside that window looks newer than a same-size
  rewrite made in the same second after the jump back. The rewrite then looks
  clean. This was the flake in `hw2-source.test.ts` ("a committed
  implementation change…"): its helper's `git add -A` staged nothing, and
  `git commit` threw `nothing to commit`. A replay of that sequence failed in
  23–32 of 18,000 iterations. It also let the experiment guards accept
  uncommitted same-size edits. Do not trust `git status` alone where a
  guarantee is needed: re-hash the committed files against HEAD
  (`ls-tree -z` + `hash-object --stdin-paths`). In a test, stage by content
  with `git read-tree --empty` before `git add -A`. Do not use sleeps or
  retries. Evidence: `server/src/experiments/hw2/source.ts:37`
  (`uncommittedChanges`), `server/test/hw2-source.test.ts:20` (`commit`), and
  `server/test/hw2-source.test.ts:75`, which fails on the status-only guard.
  After the fix, the replay showed 0 commit failures and 0 guard misses in
  18,000 iterations. A shim that dates every index write into the window
  failed the old test file in 24 of 30 runs and the fixed one in 0 of 30.

- **2026-10-21** — Extension of the 2026-10-20 WSL2 clock entry: the backward
  steps also broke the Intent Layer's supersession guard. The guard keeps the
  derivation that *started* last, and stamped the start with `new Date()`.
  Measured on 2026-10-21: about every 5.4 s, the wall clock jumps +7.0 s for
  about 88 ms, then −7.5 s. A derivation that starts inside that window, or up
  to ~0.5 s before it while the next one starts just after the jump back, gets
  a later stamp than the one started after it. Its result then overwrites the
  newer cache row, and a review batch injects intent derived from the outdated
  linked issue (or the older head).
  Every failure of "a review batch never injects intent derived from an
  outdated linked issue" coincided with such an inversion:
  - **Before the fix:** 1 in 150 runs alone, 3 in 150 under the full
    DB-backed suite.
  - **After the fix:** 0 in 300 under load, although 3 iterations straddled a
    step.

  The test is not timing-flaky: its gates order every step. Anything persisted
  as "newest wins" must not be ordered by raw wall-clock time. Use a stamp that
  never runs backwards (`derivationStartedAt`: `max(Date.now(), last + 1)`,
  per process), or a database sequence when several processes write. To test
  it, fake only `Date` (`vi.useFakeTimers({ toFake: ['Date'] })`) and step it
  back between the two starts. Evidence: `server/src/modules/intent/helpers.ts:83`
  (`derivationStartedAt`), `server/src/modules/intent/repository.ts`
  (`saveSuccess` `setWhere`), `server/test/intent.it.test.ts:511` (fails with
  `source: 'derived'`, `claimed_purpose: 'from issue v1'` without the fix).

- **2026-10-23** — The server's "hermetic" unit tests could write to the
  development database.
  - **Mechanism:** `buildApp` without an injected `db` connects to
    `config.databaseUrl` and runs the stale-run reaper before listening
    (`UPDATE agent_runs SET status = 'failed' WHERE status = 'running'`).
    `routes-smoke.test.ts` booted the app five times with
    `loadConfig(process.env)`. `import 'dotenv/config'` filled `DATABASE_URL`
    from `server/.env` (the dev database, `localhost:5432`). A worktree without
    `.env` falls back to the default URL, which is that same database. CI sets
    no `DATABASE_URL`, so it never showed there.
  - **Proof:** a decoy listener named as the dev database got a connection from
    the unit suite on `main` (`d4c1be5`), and none with the fix.
  - **Fix:** `test/setup/isolate-database.ts` (vitest `setupFiles`) points
    dotenv at `/dev/null` and `DATABASE_URL` at a closed, disposable endpoint.
    `buildApp` calls `assertTestDatabaseIsolated`: in a test run (`NODE_ENV=test`,
    or `VITEST` set), without an injected `db`, it refuses any non-disposable
    database name before connecting.
  - **Testing a guard like this:** check its refusal with a pure call, or
    against a decoy that stops listening after the first connection. Never use
    the real default URL, which a regressed guard would connect to. A decoy
    that only drops connections made the postgres client retry until the test
    timed out.

  Evidence: `server/src/db/disposable.ts` (`assertTestDatabaseIsolated`),
  `server/src/app.ts`, `server/test/test-database-isolation.test.ts`.

- **2026-10-23** — Extension of the entry above: a disposable *name* is not
  provenance. The first guard accepted any URL whose database was called
  `devdigest_test`, so a test naming that database on the developer's server
  would still have reached it. It accepted an injected `db` unchecked, too.
  Now:
  - without an injected `db`, only the exact closed test URL;
  - with one, a read-only check that `current_database()` is disposable and
    has a marker table, which only the testcontainers helper creates, before
    anything writes;
  - an unmarked `devdigest_e2e` on the same throwaway server is refused, and
    its `running` row is left alone.

  The same tests also loaded the real HW2 experiment key into memory.
  `/experiments/identity` reads the dedicated key file, and other paths read
  `~/.devdigest/secrets.json` plus shell variables. In a test run, secrets now
  come from an empty test-owned file and key variables are removed. Six
  mutations each fail a test.

  Evidence: `server/src/db/disposable.ts` (`assertInjectedTestDatabase`,
  `DISPOSABLE_MARKER_TABLE`), `server/test/test-database-provenance.it.test.ts`,
  and a whole-suite run with a `.env` naming a decoy `devdigest_test` server
  plus fake keys (0 connections).

- **2026-10-24** — Extension of the 2026-10-20 WSL2 clock entry above: the
  jumps also bias durations, not only `git` stat checks. On this host the
  wall clock under-reads elapsed time. Over one minute, `Date.now()` advanced
  58,343 ms while `process.hrtime` measured 60,063 ms, a ratio of 0.9714.

  An experiment request ended by the 360 s `AbortSignal.timeout` (a monotonic
  timer) was recorded with `durationMs` 341,045. Durations and throughput
  computed from wall-clock timestamps on this host therefore run about 3–5%
  short and optimistic. That applies to `durationMs`, ledger `at` fields, and
  tokens/s from them. It also affects Gate 3's 8.8–14.4 tokens/s and the
  tokens a deadline covers. Measure with a monotonic clock
  (`performance.now()`, `process.hrtime`), or allow for the bias. Evidence:
  `~/.devdigest/hw2-experiments/integration-20261024b/logs/clock-drift-probe.txt`,
  and the `fstall` simulation run's trace (`failureReason` "request exceeded
  its 360 s deadline", `durationMs` 341045).

- **2026-12-22** — An incremental index run (`POST /repos/:id/resync`) over a
  diff that deletes files left the index `partial` for good. `git diff
  --name-only` lists deleted files; reading them failed with ENOENT, which
  `pipeline/incremental.ts` recorded as a parse failure, and an incremental run
  keeps `full` only when the previous state was `full`, so no later resync
  could recover. Since L04 Step 5, `getBlastRadius` reports a partial index as
  degraded (`index_partial`), so Blast Radius turned "could not tell" for every
  PR. Fixed in L04 Step 7: ENOENT counts as a deletion (rows are cleared by
  `deleteForFiles`), any other read error still degrades. To recover an index
  that is already stuck, run a full reindex inline:
  `new RepoIntelService(app.container).indexRepo(repoId)` after `buildApp()`,
  from a `.mts` file under `pnpm exec tsx` (a `.ts` file outside the package is
  compiled as CommonJS and rejects top-level `await`). Also, `filesIndexed`
  from incremental runs only ever adds: 607 after the resync versus 509 after
  the full reindex of the same SHA.

- **2026-12-23** — The repo-intel facade (`container.repoIntel`) takes a bare
  repo id and checks no tenancy, so every route in front of it must check
  ownership itself. `GET /repos/:id/index-state` and `POST /repos/:id/resync`
  only called `getContext` and passed the id through: any workspace could read
  another's index state or queue a fetch and reindex of its clone. Found by
  mapping all 63 registered routes to the URLs the tests inject (12 were never
  called). Both now 404 a repo outside the workspace
  (`test/routes-smoke.it.test.ts`). `blast` checks via `getPull`.

- **2026-12-24** — Even with a healthy clone, `loadDiff` cannot use the local
  Git diff for an open PR, so reviews run on the stored `pr_files` patches. The
  clone is depth 1 of the default branch, `sync()` fetches only that branch, and
  `fetchPullHead` has no caller, so the head SHA is missing and `git diff
  base...head` fails with `Invalid symmetric difference expression`. `loadDiff`
  swallows the error, and `diffFromPrFiles` skips a file without a patch; neither
  is logged. This is a different cause from the missing-clone entry above.
  **Not fixed yet.** Evidence: `SimpleGitClient` against a throwaway repository
  failed after `clone({ depth: 1 })` and after `sync()`, and succeeded after
  `fetchPullHead`. Not observed in a running app.

- **2026-12-24** — A wall-clock latency assertion inside a DB-backed test
  fails under the full parallel suite. `project-context-routes.it.test.ts`
  asserts that a cold listing of 500 documents takes under 3 s. Run alone, it
  took 2,223–2,331 ms in three runs. Run with all 24 `*.it.test.ts` files, it
  took 4,065 ms and failed. Measure NFR latency in a serial run, or keep the
  bound in a separate benchmark, rather than in the parallel suite. Evidence:
  run-plan logs for PR 6a (`server-it.log`, `routes-alone-{1,2,3}.log`).

- **2026-12-24** — Two test designs that stop vacuous passes (PR 6a
  test-writer, each proven by a mutation):
  - To show that overlapping saves are serialised, use two lists with **no
    shared path**, plus a temporary `pg_sleep` insert trigger to force the
    overlap. With a shared path, a merged write fails on the unique index
    instead, which hides the merge.
  - To show that configured budgets reach a run, use **non-default values**
    (for example 100 / 60). Hard-coded defaults pass a default-valued test.

  Evidence: `server/test/project-context-acs.it.test.ts` (AC-38, AC-55).

- **2026-12-25** — Follow-up to the 2026-12-24 latency entry above: the bound now
  lives in its own test, `it.runIf(process.env.DEVDIGEST_LATENCY_BENCH === '1')`,
  in `server/test/project-context-routes.it.test.ts`. The functional checks stay
  in the parallel suite. Under the parallel suite the cold listing took 4,612 ms,
  so the bound would still fail there. Serially it took 2,185 and 2,168 ms, both
  passes. The env var passes through `test/setup/isolate-database.ts`, which
  removes only secret keys. Run it with
  `DEVDIGEST_LATENCY_BENCH=1 pnpm exec vitest run test/project-context-routes.it.test.ts -t 'within 3 s'`.

- **2026-12-26** — Two adjacent whitespace quantifiers around an optional
  character (`\s*:?\s+`) backtrack quadratically: the closing-keyword expression
  took 11 s on `fix`, 65,000 spaces and `x`, on every intent read. Write
  `(?:\s*:)?\s+`. Vitest 2.1.9 does not fail a synchronous test that passes its
  time limit, so a guard for this must yield before and after the call.
  Evidence: `CLOSING_REF` in `server/src/modules/intent/helpers.ts`,
  `server/test/intent-helpers.test.ts`.

- **2026-12-29** — Correction to the 2026-12-24 `loadDiff` entry ("Not fixed
  yet"): it is fixed. `loadDiff` calls `fetchPullHead` before the local diff. In
  a shallow clone the fetch alone is not enough: at a small depth git can find
  no merge base, or an older one than the real one, which puts base-branch
  changes into `base...head`. `fetchPullHead` accepts a merge base only when no
  commit between the two tips and it is listed in `.git/shallow`, and deepens
  otherwise. `git fetch --depth` can also shorten history fetched earlier, so
  its first depth is not below `sync()`'s. Experiment runs now read `pr_files`
  without trying git, so the `MockGitClient` note above no longer affects them;
  it still applies to other runs. Evidence: `server/test/diff-loader.test.ts`;
  forcing the merge base to be trusted fails its older-merge-base case. Not
  observed in a running app.

- **2026-12-29** — `parseUnifiedDiff` dropped every deleted file from real
  `git diff` output: `+++ /dev/null` left the file without a path, and files
  without a path are filtered out. It stayed hidden because the `pr_files`
  rebuild writes `+++ b/<path>` for every file, and the local diff never
  succeeded. When a dormant code path goes live, test it against real tool
  output for added, deleted, renamed and binary files. Evidence:
  `server/src/adapters/git/diff-parser.ts`, `server/test/diff-loader.test.ts`
  (PR 7 deletes `old.txt`).

- **2026-12-29** — A change inside a shared loader can break a time limit in
  another module. `loadDiff` became a GitHub fetch in #115, and the intent
  derivation called it *before* its 35 s deadline started, although SPEC-03
  gives that limit to the whole derivation. "Waiting for intent…" could then
  last minutes on a slow network, and no test failed. Put the loading inside
  the deadline, and give a loader that has a fallback its own shorter limit, or
  a slow source uses up the time of the work after it. That limit must cancel
  the work, not only stop waiting: an abandoned fetch kept the per-clone lock, and
  each retry queued another one behind it. Evidence:
  `runDerivation` in `server/src/modules/intent/service.ts`,
  `gitTimeoutMs` in `server/src/modules/reviews/diff-loader.ts`,
  `server/test/intent-timeout.it.test.ts` ("derives from the stored patches").

## Session Notes

## Open Questions

- **2026-12-25** — The global rate limit (120 a minute per client) also limits
  the e2e browser suite, which runs every flow from one client address. A local
  `scripts/e2e.sh` run (Next.js `next dev`, slow page loads) stays under it; CI
  serves a production build, fast enough that adding flow 15 pushed the suite
  past it and the agent page showed "Rate limit exceeded" (PR #109, run
  51756877399). Both e2e stacks now set `DEVDIGEST_RATE_LIMIT_MAX=1000`; the
  default and per-route limits are unchanged. A flow that passes locally can
  still hit this in CI, so read the failure screenshot before suspecting the
  flow. Evidence: `server/src/platform/config.ts` (`loadRateLimitMax`),
  `server/test/experiment-rate-limit.test.ts`, `.github/workflows/e2e-web.yml`.
