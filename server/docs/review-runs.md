# Review runs

How one click on **Run Review** becomes persisted runs, reviews, findings, and
traces. The engine itself (prompt, LLM call, grounding, score) is
reviewer-core's; see
[`../../reviewer-core/docs/review-engine.md`](../../reviewer-core/docs/review-engine.md).
The full route list is in [`../README.md`](../README.md#api-map). How PR
intent is derived and cached is in the
[architecture overview](../../docs/architecture/00_ARCHITECTURE_OVERVIEW.md#prompt-construction-and-trust-model).

## Request path

`POST /pulls/:id/review` takes `{ agentId }` or `{ all: true }`
([`src/modules/reviews/routes.ts`](../src/modules/reviews/routes.ts)). It is
rate-limited to 10 per minute.

1. `ReviewService.resolveTargets` picks one agent, or every enabled agent
   (`service.ts:47`).
2. `ReviewService.runReview` (`service.ts:116`) creates one `agent_runs` row per
   target **up front**, with `status='running'` (`service.ts:135`,
   `repository/run.repo.ts:148`). The response therefore already carries every
   `run_id`, and the client can subscribe to SSE immediately.
3. It starts `ReviewRunExecutor.executeRuns` **fire-and-forget**
   (`service.ts:148`) and returns `{ pr_id, runs, reviews: [] }`. The HTTP
   request awaits nothing from the review itself.

## Execution

`executeRuns` lives in
[`src/modules/reviews/run-executor.ts`](../src/modules/reviews/run-executor.ts).

### Shared pre-work, once per batch

1. **Load the diff.** `loadDiff`
   ([`diff-loader.ts`](../src/modules/reviews/diff-loader.ts)) fetches the PR
   head and base branch into the clone and takes `git diff base...head`. If that
   fails or is empty, it rebuilds a unified diff from the persisted `pr_files`
   patches. The run log says which source was used, why it fell back, and which
   files have no patch text. Experiment runs use `pr_files` only; see
   [diff acquisition](../../docs/architecture/00_ARCHITECTURE_OVERVIEW.md#6-diff-acquisition).
2. **Resolve one PR intent for the whole batch** (`run-executor.ts:180`). A
   fresh cached intent is reused; a missing or stale one is derived once. If
   derivation fails, the batch reviews without intent; this step never throws.
   Experiment runs never derive, because derivation is a paid call. Nor does a
   batch whose diff comes from stored patches of an older head.

If the diff cannot be loaded, **every** queued run is marked `failed` and keeps
its buffered log (`failAll`).

### Per agent

The agents of a batch run **sequentially**, not in parallel. One agent's
failure is isolated and does not stop the others. For each agent:

1. **Resolve the provider.** A missing provider key surfaces as a failed run.
2. **Build the prompt input** (`buildPromptInput`, `run-executor.ts:488`):
   - The agent's **enabled linked skills**, in link order
     (`buildSkillBlocks`, `run-executor.ts:669`). A lookup failure degrades to
     no skills.
   - Optional **repo-intel context**: the callers digest, the repo map, and the
     rank note. These are skipped when the agent's `repo_intel` toggle is off,
     and they degrade silently when the repository is not indexed.
   - The **PR body** and the batch's **intent**, both of which reviewer-core
     treats as untrusted.
3. **Load project context**, except in experiment runs
   (`run-executor.ts:287`). See [Project context](#project-context).
4. **Call the engine.** `reviewPullRequest` runs with the agent's model and
   strategy, and with `checkCancelled` wired to `checkpoint(runId)`.
5. **Count blockers** deterministically: findings at or above the agent's
   `ci_fail_on` gate. This count, not the model's verdict, colors the
   Timeline.
6. **Persist atomically.** `finalizeRunSuccess` (`run-executor.ts:324`) writes,
   in **one transaction guarded on `status = 'running'`**:
   - the run moves to `done` with its duration, tokens, provider-reported cost,
     finding count, grounding, score, and blockers;
   - a `reviews` row with `agent_id` and `run_id`;
   - the grounded findings;
   - the PR's `last_reviewed_sha`, which drives the PR-list status.

   If a cancel landed after the model returned, nothing is written and the run
   stays `cancelled`.
7. **Save the trace and close the stream.** One `run_traces` JSON document is
   saved. It holds the prompt assembly with the Skills token count, the
   project-context record and an immutable copy of the intent this run used.
   Then `runBus.complete(runId)` ends the stream.

## Project context

`buildContextDocs` (`run-executor.ts:575`) puts the repository documents
attached to the agent into the prompt. The attachments, the routes and the
loading operation belong to the
[project-context module](../src/modules/project-context/README.md); the
acceptance criteria are in
[SPEC-06](../../specs/06-project-context.md).

```mermaid
flowchart TD
    EXP{"Experiment run?"} -->|yes| NONE["No context, no record"]
    EXP -->|no| CAND["Candidates: agent list,<br/>then enabled linked skills"]
    CAND --> ANY{"Any candidate?"}
    ANY -->|no| REC["Record with no documents"]
    ANY -->|yes| PIN["Pin the clone's HEAD once"]
    PIN -->|"cannot be read"| UNAV["Every candidate skipped<br/>as unavailable"]
    PIN --> LOAD["loadProjectContext:<br/>include whole or skip"]
    LOAD -->|"clone cannot be read"| UNAV
    LOAD --> SPECS["Included texts go to<br/>the specs slot"]
```

**Candidates** (`candidatesForRun` in `project-context/service.ts:248`,
`buildCandidates` in `project-context/candidates.ts:21`):

- only attachments for the PR's repository;
- first the agent's list, in list order;
- then each **globally enabled** linked skill's list, in skill link order
  (`enabledSkillsForPrompt`, `agents/repository.ts:245`);
- a path that appears again is dropped, so the first occurrence sets the
  source (`agent` or `skill:<id>`).

**Commit pin.** `git.currentHead` is read once per agent run, only when there is
at least one candidate (`run-executor.ts:599-606`). Every document is read at
that commit, so a resync during the run does not change the text. The run does
not look at clone job state: it reads whatever `HEAD` the clone has.

**Budget.** The configured values are `config.projectContext`
(`src/platform/config.ts:90-122`):

| Limit | Default | Environment variable |
| --- | --- | --- |
| All included documents together | 8,000 tokens | `DEVDIGEST_CONTEXT_TOTAL_TOKENS` |
| One document | 4,000 tokens | `DEVDIGEST_CONTEXT_DOC_TOKENS` |

An unset or empty variable means its default. If either value is not a positive
integer, or the per-document value is above the total, **both** fall back to the
defaults and the API logs one warning at startup (`src/app.ts:89`). This also
applies when only the total is set, below 4,000.

**Skip reasons.** Candidates are evaluated in order
(`project-context/loader.ts:63`, `project-context/budget.ts:29`). A document is
included whole or skipped, never truncated, and a skip does not stop later,
smaller documents.

| Reason | Meaning |
| --- | --- |
| `missing` | Not a document at the pinned commit (absent, excluded or not a regular `.md` file). |
| `too_large` | Over 256 KiB; not read. |
| `not_text` | Not valid UTF-8, or contains a NUL byte. |
| `empty` | 0 tokens. |
| `over_document_budget` | Over the per-document budget. |
| `over_total_budget` | Would take the included total past the total budget. |
| `unavailable` | The clone could not be read. Applies to every candidate; the review continues without context. |

Any other failure while loading (for example a database error) also lets the
review continue, but leaves **no record**; the log says
`project context: skipped` with the error name (`run-executor.ts:662-664`).

**Trace.** `project_context` (contract `ProjectContextRecord`) holds the two
budgets, the included and skipped token sums, `model_calls`, and one entry per
candidate: repository, path, commit, content SHA-256, tokens, source, status and
skip reason. SHA-256 and tokens are null for a document that was never read or
counted, and the commit is null when `HEAD` could not be pinned
(`run-executor.ts:620-648`). `specs_read` lists the included paths, and
`prompt_assembly.specs` holds the fenced text as sent.

- `model_calls` counts the engine's per-chunk `tool` events, one before each
  model call (`run-executor.ts:298-302`). In map-reduce every call gets the same
  documents. Repair retries inside one call are not counted.
- A run that fails or is cancelled after loading keeps the record. Its
  `prompt_assembly.specs` is filled only if at least one call was dispatched
  (`traceFromBuffer`, `run-executor.ts:774`). A pre-work failure has no record.
- A run with nothing attached still has a record, with no documents.

**Experiment runs** never load context, so their prompt is the same with or
without attachments and their trace has no record (`run-executor.ts:285-287`).

**Logs** carry counts, paths, skip reasons and content hashes, never document
bodies (`run-executor.ts:650-659`). The bodies are sent to the model provider
and stored in the run trace.

**Known limitation.** The studio knows no model context length on this path: it
passes `contextLength = null` to `effectiveTotalBudget`
(`run-executor.ts:584-594`, `project-context/budget.ts:10`), so the configured
total always applies. Nothing shrinks the budget for a model with a small
context window.

## Run states

```mermaid
stateDiagram-v2
  [*] --> running: POST /pulls/:id/review
  running --> done: one guarded transaction
  running --> failed: provider / LLM / pre-work error
  running --> cancelled: POST /runs/:id/cancel
  running --> failed: API restarted (reaped on boot)
```

- **Terminal writes compare and set from `running`** (`repository/run.repo.ts:196`).
  A late success or failure therefore never overwrites a cancel.
- **Failure and cancel** persist the status, the error text, `cost_usd = null`,
  and the log so far as a minimal trace, so the reason survives a reload.
- **Cancel** (`ReviewService.cancelRun`, `service.ts:86`):
  1. It checks ownership first: a run from another workspace gets a 404, and
     neither the stream nor the bus hears about it.
  2. It sets the in-memory flag on the bus.
  3. It moves the row from `running` to `cancelled`.
  4. It completes the stream.

  Cancelling therefore also works for an orphaned run.
- **Checkpoints** (`checkpoint`, `run-executor.ts:563`) run before every model
  call and before persisting. The bus flag is only a fast path: completing the
  stream clears it. The durable `agent_runs.status = 'cancelled'` is the
  authoritative signal.
- **Reaping:** on boot, every `running` row becomes `failed`
  (`repository/run.repo.ts:136`); see
  [architecture → boot sequence](architecture.md#boot-sequence).

## Live events and traces

`RunBus` ([`src/platform/sse.ts`](../src/platform/sse.ts)) keeps an in-memory
buffer of `RunEvent`s per run:

- **Replay first:** `GET /runs/:id/events` subscribes and replays the buffer
  before any live events, so a subscriber that arrives late, or after
  completion, still sees the whole log. The stream ends when the run completes.
- **Persisted log:** events published after completion are still buffered,
  because the persisted trace is built from the buffer.
- **After a restart:** the bus is process-local, so only the persisted trace
  remains, served by `GET /runs/:id/trace`.
- **Workspace scope:** both routes return 404 for a run in another workspace.

## Cost

`agent_runs.cost_usd` stores only the **provider-reported** USD cost from
reviewer-core (`outcome.providerCostUsd`). It is null whenever any model call
did not report one, and it is never a token-price estimate (see
[`../../reviewer-core/specs/01-provider-cost.md`](../../reviewer-core/specs/01-provider-cost.md)).
The PR list sums it across distinct successful runs; see
[PR list summary](pr-list-summary.md).

## Experiment runs

The HW2 experiment runner reuses this path with an `experiment` context
([`experiment-run.ts`](../src/modules/reviews/experiment-run.ts)). Before
dispatching, a slot checks the diff hash, the cached intent, the agent, the
clone, the endpoints, and the preflight. It records an `experiment` block in
the trace. The runner is opt-in; the plain studio flow never takes this path.

## Reading the results

| Route | Returns |
| --- | --- |
| `GET /pulls/:id/runs` | Every run of the PR (any status), newest first: the Timeline. |
| `GET /pulls/:id/runs/active` | Runs still `running`; the client polls this while any exist. |
| `GET /pulls/:id/reviews` | Persisted reviews with their findings and agent names: Review runs. |
| `DELETE /runs/:id`, `DELETE /reviews/:id` | Remove a run (with its trace) or a review (findings cascade). |
| `POST /findings/:id/accept\|dismiss` | Local finding disposition; nothing is posted to GitHub. |

## Tests

- `test/reviews.it.test.ts` (Docker) runs real review requests against
  `MockLLMProvider`. It covers grounding, provider cost, finding actions, SSE
  completion, "run all enabled agents", workspace-scoped run routes, and the
  PR-list matrix.
- `test/run-lifecycle.it.test.ts` covers cancellation and the guarded terminal
  writes.
