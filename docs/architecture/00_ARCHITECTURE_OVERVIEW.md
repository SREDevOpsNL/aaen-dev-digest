# DevDigest Architecture Overview

> **Document role:** Canonical curated explanation of how the current DevDigest
> system works.
> **Last verified:** 2026-12-24, by reading the source at `fef5cf4` (nothing was
> run): the module registry (again at `27c3efe`), repo intelligence, diff acquisition, the PR-list
> summary, and the API surface. The remaining sections were last verified on
> 2026-10-11 against the integrated L01 (severity filters,
> review cost, findings previews) and L02 (skills, conventions) implementation
> on the L02 branch after `main` was merged into it. Package typechecks and
> lint, unit and Docker-backed persistence tests, and hermetic browser flows
> passed locally in WSL and in GitHub Actions; Git history identifies the exact
> commit.
> Product identity is owned by
> [`docs/ai-context/00_PRODUCT_IDENTITY.md`](../ai-context/00_PRODUCT_IDENTITY.md),
> and capability status by
> [`docs/ai-context/01_PRODUCT_BOUNDARY.md`](../ai-context/01_PRODUCT_BOUNDARY.md).

## Purpose

DevDigest is a local-first AI pull-request review studio.

Its current operational capabilities centre on:

- connecting GitHub repositories;
- cloning and indexing repositories locally;
- importing and browsing pull requests;
- configuring specialised reviewer agents;
- managing reusable text-only review skills and attaching them to agents;
- extracting grounded house-rule conventions from a repository sample and
  turning accepted conventions into skills;
- deriving and caching each PR's intent and giving it to reviewers as context;
- attaching a repository's Markdown documents to agents and skills and giving
  them to reviewers as project context;
- writing a PR brief (summary, risks, lines to read first) from prepared facts;
- mapping a PR's blast radius from the repository index (PR Overview card, API
  and MCP);
- giving a coding agent the same reviews, findings and conventions through the
  `devdigest-mcp` server;
- executing one or all enabled AI reviewer configurations;
- grounding findings against actual changed lines;
- persisting reviews, findings, run status, and execution traces;
- accepting or dismissing findings locally;
- authoring inline review comments that are posted to GitHub.

Weekly digests, evaluation, persistent memory, CI export, plugins, dashboards,
onboarding, and related capabilities currently exist
primarily as schema, contracts, prompt slots, or other scaffolding for later
course stages. They are not part of the operational architecture unless listed
as operational in the product-boundary document.

## System context

```mermaid
flowchart LR
    USER["Developer"] --> UI["Next.js studio<br/>localhost:3000"]
    AGENT["MCP client<br/>(Claude Code)"] -->|"stdio"| MCP["devdigest-mcp"]
    MCP -->|"REST"| API
    UI -->|"REST + SSE"| API["Fastify API<br/>localhost:3001"]
    API --> DB[("Postgres 16<br/>pgvector enabled")]
    API -->|"PR data + comments"| GITHUB["GitHub API"]
    API -->|"clone / fetch / diff"| CLONE["Local Git clones"]
    CLONE --> INDEX["Repo intelligence<br/>JS/TS index"]
    INDEX --> DB
    API --> ENGINE["reviewer-core"]
    DB --> ENGINE
    ENGINE -->|"structured completion"| LLM["OpenAI / Anthropic / OpenRouter"]
    ENGINE --> API
    API --> DB
```

The web application and API run on the host. Only Postgres is containerised by
the repository's default Docker Compose configuration.

## Trust and data-movement boundary

```mermaid
flowchart TB
    subgraph LOCAL["Local machine"]
      UI["Web UI"]
      API["API + in-process workers"]
      PG[("Postgres")]
      FS["Git clones + secrets file"]
      UI <--> API
      API <--> PG
      API <--> FS
    end

    API -->|"repository and PR operations"| GH["GitHub"]
    API -->|"diff + PR prose + enabled code context"| PROVIDER["Selected LLM provider"]
```

“Local-first” describes ownership and placement of application state. It does
not mean inference is local or that reviewed code never leaves the machine. The
[PR brief](#8-pr-brief) sends prepared facts and no patch text.

## Solution structure

DevDigest is a collection of independent packages rather than a package-manager
workspace. Each package owns its dependencies and lockfile; shared source is
consumed through TypeScript path aliases or vendored source.

| Path | Runtime role | Main technology |
| --- | --- | --- |
| `client/` | Browser studio, navigation, PR list/detail, agent editor, Settings, live run views | Next.js 15, React 19, TanStack Query |
| `server/` | HTTP API, persistence, GitHub/Git/LLM adapters, background work, repo indexing, review orchestration | Fastify 5, Drizzle ORM, Postgres |
| `reviewer-core/` | Pure review pipeline from prepared diff/context to structured grounded review | TypeScript, Zod contracts, injected `LLMProvider` |
| `e2e/` | Deterministic browser journeys against the real seeded stack | agent-browser runner |
| `mcp/` | `devdigest-mcp`: five task-shaped tools for an MCP client, over the HTTP API; holds no secret | MCP SDK over stdio |
| `server/src/vendor/shared/` | Shared Zod contracts and adapter interfaces used by the API and reviewer | TypeScript/Zod |
| `client/src/vendor/shared/` | Client-side mirror of shared contracts | TypeScript/Zod |

The API composition root is
[`server/src/app.ts`](../../server/src/app.ts). It creates the dependency
container, configures security/transport plugins, installs error handling, and
registers only the feature modules exported by
[`server/src/modules/index.ts`](../../server/src/modules/index.ts).

The active modules are:

- settings;
- repositories;
- pull requests;
- manual polling;
- workspace;
- agents;
- reviews and runs;
- repository intelligence;
- skills;
- conventions;
- PR intent;
- blast radius;
- [project context](../../server/src/modules/project-context/README.md) (L05);
- [PR brief](../../server/docs/pr-brief.md) (L05);
- experiments (HW2; every route returns 404 unless experiment mode is
  configured).

## Runtime request path

```mermaid
flowchart LR
    REQ["HTTP request"] --> PLUGINS["Helmet · CORS · rate limit · SSE"]
    PLUGINS --> VALIDATE["Zod request schema"]
    VALIDATE --> ROUTE["Feature route"]
    ROUTE --> SERVICE["Domain service"]
    SERVICE --> CONTAINER["DI container"]
    CONTAINER --> ADAPTER["GitHub · Git · LLM · secrets · index adapters"]
    SERVICE --> DRIZZLE["Drizzle repositories"]
    DRIZZLE --> PG[("Postgres")]
```

The dependency container lazily constructs production adapters and allows tests
to replace them with mocks. Shared Zod definitions are used for request/output
contracts and for structured model responses.

## End-to-end product flow

### 1. Configuration and identity

The application currently uses `LocalNoAuthProvider`. Every request resolves to
the seeded `you@local` user and `default` workspace. Workspace IDs still scope
domain queries so the persistence model can evolve beyond local single-user
mode.

Settings are split into:

- non-secret preferences stored as key/value rows in Postgres;
- API keys stored in `~/.devdigest/secrets.json`, with environment variables as
  fallback.

The secret-status endpoint returns booleans only. When the UI supplies a new key,
the server stores it, invalidates cached provider clients, and performs a small
live connection test.

### 2. Repository registration and cloning

`POST /repos` performs the following:

1. Parse the GitHub URL into owner and repository name.
2. Deduplicate by `workspace_id + full_name`.
3. Insert the repository row.
4. Insert and enqueue a `clone` job.
5. Return immediately to the UI.

The `JobRunner` uses a concurrency-limited in-process queue with timeouts and
retry/backoff. It mirrors job state into the `jobs` table, but Postgres is not a
work broker: work is not reconstructed from queued rows after a process restart.

After a successful clone, the repository row receives its local path and an
index job is enqueued. The code-level clone-path default is
`~/.devdigest/workspace`; the repository's standard `.env.example` overrides it
to `./clones`, so normal development setup stores clones under `server/clones`
when the API is launched from `server/`.

### 3. Repository intelligence

Repo intelligence transforms a local clone into review-time context ahead of
the review request.

```mermaid
flowchart LR
    CLONE["Local clone"] --> WALK["Walk supported source files"]
    WALK --> AST["ast-grep symbols + references"]
    WALK --> GRAPH["dependency-cruiser import graph"]
    AST --> FACTS[("symbols · references · file facts")]
    GRAPH --> EDGES[("file edges")]
    FACTS --> RANK["PageRank"]
    EDGES --> RANK
    RANK --> MAP["Token-budgeted repo map"]
    RANK --> DB[("file rank + repo map cache")]
    MAP --> DB
```

The walker currently considers `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, and `.cjs`
files, skips common dependency/build directories, skips files larger than 400
KB, and bounds indexing to 5,000 supported files. It does not yet apply
`.gitignore` directly.

File rank is PageRank only. The `file_rank.hotness` column exists but is always
0, because the clone is shallow and has no change history to measure.

The current review flow reads these inputs from the index:

- a cached repository skeleton/repo map;
- importance percentile for changed files;
- a task note when changed files fall in the top 5% by dependency importance.

It also adds up to 10 signatures of callers of symbols in changed files. These
do **not** come from the index: `getCallerSignatures` parses the changed files
and searches the clone's source for each symbol during the review. It uses the
index only to order the callers by file rank.

Two other features read the index: the Conventions Extractor takes its code
sample from the top-ranked files, and Blast Radius looks up the PR's stored file
list in the index. The [PR brief](#8-pr-brief) reuses the Blast Radius lookup.

Blast Radius first checks that this file list belongs to the PR's current head.
`pull_requests.files_head_sha` records the commit that supplied `pr_files`. If it
differs from `head_sha`, or is empty (a PR stored before the column existed), the
index is not asked: the answer is "could not tell", with reason `stale_pr_files`.
Opening the PR in the studio refreshes the detail from GitHub, which replaces the
files and records their commit in one transaction. The PR row and its file paths
are read in one query, so a refresh in progress cannot mix two versions.

Enrichment is best-effort. An unindexed, partial, disabled, or failed index does
not block review; the prompt degrades toward diff-only review. Repo intelligence
is controlled globally by `REPO_INTEL_ENABLED` and independently by each
agent's `repo_intel` setting.

### 4. Pull-request synchronisation

The PR-list endpoint is local-first:

1. Resolve the repository in the current workspace.
2. If a GitHub client can be constructed, fetch PR metadata and upsert it.
3. Backfill missing file/addition/deletion statistics from PR detail, capped per
   list request, only for PRs with no stored snapshot.
4. Read persisted PR rows and latest review scores.
5. Derive the display status.

For open PRs, review status is derived rather than copied directly from GitHub:

- `needs_review`: never reviewed or the head SHA changed after review;
- `reviewed`: the current head was reviewed recently;
- `stale`: the current head was reviewed but the PR update is older than seven
  days;
- merged/closed PRs keep the GitHub state.

The client refetches the list every 60 seconds while open and on window focus.
The explicit polling route also syncs PR metadata, but neither mechanism starts
a review. Although Settings stores `polling_interval_min`, the current client
does not read it and the server has no background PR-polling scheduler; the
60-second page refetch is hard-coded.

Opening a PR refreshes its **snapshot** (body, commits, files, patch fragments
and stats of one commit, `pull_requests.files_head_sha`) and then answers from
storage, so it also answers without GitHub. A snapshot is stored as one change,
and only if the head SHA is the same before and after the read. The list sync
and polling move only the known head; while the two differ, the stored files are
known to be out of date. The rules are in
[PR brief → snapshot](../../server/docs/pr-brief.md#the-snapshot-the-brief-stands-on).

### 5. Review dispatch

The user chooses one agent or “all enabled agents.” The route validates the
request, resolves target agent rows, creates an `agent_runs` row for each target,
and returns the run IDs before model work begins.

The UI uses those IDs to:

- poll the database-backed active-run and run-history endpoints;
- subscribe to each live SSE stream;
- offer cancellation;
- refresh reviews and history when a run settles.

The server loads the PR diff once and reuses it across selected agents. Selected
agents currently execute sequentially. A failure in one agent is caught and does
not prevent later agents from running.

### 6. Diff acquisition

`loadDiff` has two sources:

1. A local Git diff for `base...head`, tried first. The clone is shallow and
   holds only the default branch, so `fetchPullHead` first fetches the PR's
   `pull/<n>/head` ref and the tip of its base branch into `refs/devdigest/`. It
   deepens the history (50, 250, then 1000 commits) until the merge base is
   reliable, and never moves `HEAD` or the working tree. The diff is taken at
   the PR's stored head commit.
2. A unified diff rebuilt from the persisted GitHub patch fragments in
   `pr_files`, used when the fetch or the Git diff fails or the diff is empty:
   for example offline, without a clone, for a seeded demo PR, for a deleted PR
   ref, or after a force-push that the stored PR does not yet reflect. An intent
   derived on its own, outside a review, waits at most 10 s for git before it
   uses this source, and the fetch is then cancelled. No intent is derived from
   patches known to be of an older head.

The fetch uses the clone's `origin`, so a private repository is reached with the
token that was stored there at clone time.

The run log names the source, the reason for a fallback, and the files left out
of the review because they have no patch text. The rebuilt diff also lacks files
beyond the 100 that are stored per PR; the log gives their count. The local diff
includes text files that GitHub returns without a patch because they are too
large, so such a PR produces a longer prompt than the stored patches would.

HW2 experiment runs skip the fetch and use `pr_files` only, so their prompt
matches the frozen diff hash.

### 7. Project context

Before each agent's model calls, the executor asks the project-context module for
the documents attached to that agent and its enabled skills for the PR's
repository. It reads them at one pinned `HEAD` of the local clone, keeps those
that fit the token budget, and records the outcome in the run trace. An
unreadable clone means a review without them; experiment runs load none. The
rules are in
[review runs → project context](../../server/docs/review-runs.md#project-context).

### 8. PR brief

The brief is separate from review runs and starts only on a click. The server
takes an agreeing snapshot (refreshing once if needed), gathers the cached
intent, index-only blast data, the linked issue and attached documents, and
`reviewer-core` turns them into one request of at most 8,000 tokens with no
patch text. The answer's files and lines are checked, and the latest brief is
stored in `pr_brief`. The full flow is in
[PR brief](../../server/docs/pr-brief.md).

## Review-engine architecture

The pure engine is
[`reviewer-core/src/review/run.ts`](../../reviewer-core/src/review/run.ts). It
does not access Postgres, GitHub, Git, or the filesystem. Its only side effect is
a structured completion through the injected LLM provider.

The current operational caller is the studio server. `reviewer-core` also
contains GitHub-review payload helpers and extension points intended for a
future CI runner, but no end-to-end CI runner/export workflow is active in this
repository.

```mermaid
flowchart LR
    INPUT["diff + agent config + resolved context"] --> PROMPT["Assemble prompt"]
    PROMPT --> GUARD["Fence untrusted data<br/>append injection guard"]
    GUARD --> MODE{"Review strategy"}
    MODE -->|"single pass"| ONE["One structured model call"]
    MODE -->|"map-reduce"| MAP["One structured call per file"]
    MAP --> REDUCE["Merge partial reviews"]
    ONE --> REDUCE
    REDUCE --> GROUND["Citation-grounding gate"]
    GROUND --> SCORE["Recompute deterministic score"]
    SCORE --> OUTPUT["Grounded review outcome"]
```

### Prompt construction and trust model

The trusted system content consists of the configured agent prompt plus the
shared injection guard. External or repository-derived data is wrapped inside
labelled `<untrusted>` blocks. This includes:

- PR description;
- unified diff;
- repository map;
- caller signatures;
- attached project documents (the `specs` slot).

The guard tells the model that text inside those blocks is evidence to analyse,
not instructions to follow. It specifically prevents claims such as “this is a
test fixture” or “do not report this problem” from redefining the review task.

The reusable engine has optional slots for skills, memory, and specs. The studio
now resolves an agent's globally enabled linked skills in deterministic order,
passes each body as separately fenced untrusted review criteria, and persists the
assembled skill block in the run trace, with the token count of the whole Skills
section as sent (`PromptAssembly.skills_tokens`, counted by the studio tokenizer
over `renderSkillsSection`, the renderer `assemblePrompt` itself uses). Project
documents reach the specs slot as described in
[step 7](#7-project-context). Memory remains an extension point that the studio
does not resolve today. The executor also passes the diff, PR description, agent
prompt, caller digest, repo map, and rank note.

Before the agents run, the executor resolves one PR intent for the whole batch
through the `intent` module: a fresh cached intent is reused, a missing or stale
one is refreshed once (single-flight per PR revision: PR, head SHA, context
fingerprint and linked-issue content), and on failure the batch reviews without
intent. A derivation that a newer one superseded, or one for different inputs,
is never injected. If every run is cancelled before this step, no classifier
call is made. The derivation's deadline aborts the classifier request through
`StructuredRequest.signal` rather than abandoning it. Single flight is
in-process, like the rest of the executor's state, so it relies on the
one-process-per-database assumption. `reviewer-core` renders the validated
intent as an untrusted section and adds a trusted scope policy to the system message after the
injection guard; without intent the prompt is unchanged. The run trace stores an
immutable copy of the intent used, and classifier cost stays on the `pr_intent`
cache rather than in the run's cost.

### Strategy selection

Each agent can choose:

- `single-pass`: submit the whole diff once;
- `map-reduce`: submit one call per file when more than one file changed;
- `auto`: use map-reduce only when the diff has more than 400 added/deleted
  lines and changes more than one file.

File chunks are processed sequentially. Cancellation is checked before each
agent, before each expensive chunk call, and before persistence, against the
durable `agent_runs.status` (the in-memory flag is only a fast path). Structured output receives up to two repair/retry attempts
by default.

### Structured output

The model must return the shared `Review` schema: verdict, summary, score, and
structured findings. Agent records can store a custom `output_schema`, but the
current executor does not pass it into the engine; studio reviews always use the
shared `Review` schema. Providers expose a common `LLMProvider` interface; the
container supplies OpenAI, Anthropic, or OpenRouter implementations according
to the agent configuration.

The engine accumulates provider token counts and two deliberately distinct cost
signals across chunks. `providerCostUsd` is authoritative only when every model
response supplies a finite, non-negative provider-reported USD cost; otherwise
it is `null`. The existing `costUsd` remains a best-available operational value
and can fall back to token/pricing estimation. The studio persists only
`providerCostUsd` as the run's cost, so an estimate can never silently become
authoritative persisted data.

### Reduce, grounding, and score

Map-reduce concatenates findings, chooses the worst partial verdict, and joins
partial summaries. Before persistence, all findings pass through one shared
grounding gate:

1. The cited file must be present in the unified diff.
2. An ordinary finding's `[start_line, end_line]` must intersect a real new-side
   diff hunk.
3. Designated full-file scanner kinds require only that the file exist in the
   diff.
4. Rejected findings are omitted and their rejection reason is recorded in the
   run log.

The model's score is not trusted. The engine recomputes the displayed score from
grounded findings:

```text
score = max(0, 100
               - 35 × critical findings
               - 12 × warning findings
               -  3 × suggestion findings)
```

The model verdict is retained on the review record, while score and blocker
counts are calculated deterministically from grounded finding severities and
the agent's `ci_fail_on` threshold. The system does not normalize these into one
decision authority, so a model verdict can disagree with the deterministic score
or blocker count.

### Persistence and observability

For each successful agent run, the server persists:

- one `reviews` row;
- zero or more grounded `findings` rows;
- completion state, token metrics, and nullable authoritative provider-reported
  USD cost on `agent_runs`;
- one `run_traces` document containing configuration, statistics, assembled
  prompt, tool-call/chunk summary, raw model output, and the event log;
- the reviewed head SHA on the PR.

For a single-pass run, the persisted prompt assembly represents the actual one
model call. For map-reduce, the trace stores the chunk labels and joined raw
outputs, but `prompt_assembly` is a whole-diff representation rather than a
complete copy of every exact per-file message sent to the model.

Failures and cancellations update the run status and persist a trace containing
the event log and error information available at that point. Terminal status
writes are compare-and-set from `running`, so a cancelled run is never
overwritten to `done` or `failed`; a successful run's status, review, findings,
and reviewed head commit in one transaction. On server startup,
runs left in `running` state by a dead process are reaped rather than resumed.
Historical runs and runs whose provider did not report a complete cost retain a
`null` cost. They are displayed as unavailable, never as `$0.00`.

### Live events

`RunBus` is an in-memory event bus keyed by run ID. It buffers events, replays
the buffer to late SSE subscribers, and closes the stream when the run completes.
The durable counterpart is the database-backed run record and trace.

Because the bus is process-local:

- live streams and cancellation signals do not survive API restart;
- run history does survive;
- completed/failed trace retrieval uses Postgres rather than SSE.

## Presentation and GitHub interaction

The PR detail page resolves the URL's PR number to the locally persisted PR UUID
and then loads:

- current PR detail;
- independent review records and findings;
- active runs and full run history;
- GitHub inline review comments for the Files view.

The primary tabs are:

| View | Responsibility |
| --- | --- |
| Overview | PR brief, Intent and Blast Radius cards, Review focus and the PR description. |
| Findings | Review summaries, grounded findings, local accept/dismiss actions, live status, history, and trace access. |
| Files changed | Patch rendering plus live GitHub review-comment threads and comment composer. |

Run cost is shown on the PR list as the sum of provider-reported costs from
all successful review runs for that PR; a PR with no successful review renders an
empty Cost cell. It is also shown inline beside each reviewer-run timestamp and
in the General Reviewer trace drawer beside Duration, Tokens, and Findings.
Score uses the newest successful review. The PR-list FINDINGS column and its
popup use each agent's latest successful review run instead, so a PR reviewed by
several agents shows all of their current findings:

- **Agent:** `coalesce(reviews.agent_id, agent_runs.agent_id)`.
- **"Latest"** is the run that started last, then the review written last, then
  the higher review id.
- **No fallback:** a clean latest review replaces that agent's older findings.

The popup reads "N FINDINGS IN LATEST AGENT RUNS" and names each finding's
agent. A Timeline tile's popup stays scoped to its one run. Preview rationales
are normalized and bounded to 180 characters before the list response is
returned, while the stored finding rationale remains unchanged. The full rules
are in [`server/docs/pr-list-summary.md`](../../server/docs/pr-list-summary.md).

Finding disposition and GitHub publication are deliberately separate paths.
Accept/dismiss writes local finding state. Posting through the inline composer
calls GitHub and does not persist a second local comment copy.

## API surface by domain

| Domain | Representative endpoints |
| --- | --- |
| Health | `GET /health`, `GET /health/ready` |
| Workspace/settings | `GET /workspace`, `GET/PUT /settings`, `GET /settings/secrets-status`, `POST /settings/test-connection` |
| Repositories | `GET/POST /repos`, `POST /repos/:id/refresh`, `DELETE /repos/:id` |
| Pull requests | `GET /repos/:id/pulls`, `GET /repos/:id/pulls/:number` (database-only lookup), `GET /pulls/:id`, `POST /repos/:id/poll` |
| GitHub comments | `GET/POST /pulls/:id/comments` |
| Repo intelligence | `GET /repos/:id/index-state`, `POST /repos/:id/resync`; `GET /pulls/:id/blast-radius` (Blast Radius, read from the index only: no LLM, GitHub or clone access; also served by the `devdigest-mcp` tool `get_blast_radius`) |
| Agents | Agent CRUD, versions, model lists, and ordered skill links (`GET/POST /agents/:id/skills`; at most 4 per agent, enforced under the agent row lock, `422 skill_limit_reached`) under `/agents` and `/providers`; `GET /agents` adds each agent's `skill_count` (linked skills in its workspace, enabled or not, from one query) |
| Skills | `GET/POST /skills` (`link_agent_id` creates and links in one transaction), `GET/PUT/DELETE /skills/:id`, versions under `/skills/:id/versions` (restore a previous body as a new version with `POST /skills/:id/versions/:version/restore`), and `GET /skills/:id/agents` |
| Conventions | `GET /repos/:id/conventions`, `POST /repos/:id/conventions/extract`, `POST /repos/:id/conventions/skill`, `PATCH/DELETE /conventions/:id` |
| Project context | `GET /repos/:id/context`, `GET /repos/:id/context/file`, `GET/PUT /agents/:id/context`, `GET/PUT /skills/:id/context` |
| PR intent | `GET /pulls/:id/intent` (cache only), `POST /pulls/:id/intent` (first-open generation), `POST /pulls/:id/intent/recompute`; the POSTs are rate-limited |
| PR brief | `GET /pulls/:id/brief` (stored only), `POST /pulls/:id/brief` (generate, rate-limited) |
| Experiments (HW2, opt-in) | `GET /experiments/identity`, `GET /experiments/endpoints`, `POST /experiments/preview`, `POST /experiments/runs`, `GET /experiments/slots/:slotId`; 404 unless the server runs with a complete experiment configuration (disposable stack only) |
| Reviews | `POST /pulls/:id/review`, review/finding reads and actions |
| Runs | Active/history reads, cancel/delete, SSE events, and persisted trace |

Skills and the Conventions Extractor are operational; their exact scope and
limits are recorded in the product boundary.

## Data and storage

### Postgres

Postgres is the system of record for application metadata and durable review
evidence. The pgvector extension is enabled by migration even though the current
review path does not retrieve memory embeddings.

Operational table groups include:

| Concern | Tables |
| --- | --- |
| Local identity/settings | `users`, `workspaces`, `workspace_members`, `settings` |
| Repositories and PRs | `repos`, `pull_requests`, `pr_files`, `pr_commits` |
| Agents | `agents`, `agent_versions` |
| Skills and conventions | `skills`, `skill_versions`, `agent_skills`, `conventions` |
| Project context | `agent_context_docs`, `skill_context_docs` (paths only; bodies stay in the clone and in run traces) |
| Reviews | `reviews`, `findings`, `pr_intent` (intent cache) |
| PR brief | `pr_brief` (latest brief per PR); `pull_requests.files_head_sha`, `snapshot_started_at`, `head_synced_at` |
| Execution | `agent_runs`, `run_traces`, `jobs` |
| Repo intelligence | `repo_index_state`, `file_edges`, `file_facts`, `file_rank`, `repo_map_cache`, plus indexed symbol/reference storage |

The schema also contains future-facing tables. Schema presence is intentionally
not used as capability evidence; their status is enumerated in
[`01_PRODUCT_BOUNDARY.md`](../ai-context/01_PRODUCT_BOUNDARY.md).

### Filesystem

| Data | Location |
| --- | --- |
| Git clones | `DEVDIGEST_CLONE_DIR`; code default `~/.devdigest/workspace`, standard development env `./clones` |
| Secrets entered through UI | `~/.devdigest/secrets.json` |
| Server environment | `server/.env` |
| Client environment | `client/.env` |

The secrets writer requests file mode `0600`; platform-specific filesystem ACL
semantics still apply. Stored values take precedence over environment fallback.

## Security and resilience controls

The API currently applies:

- Helmet security headers;
- explicit CORS origin for the configured web port;
- a one-megabyte request-body limit;
- a global request rate limit outside tests (in experiment mode, loopback
  clients are exempt from it, only on routes without their own limit);
- tighter rate limits on expensive review and connection-test endpoints;
- Zod request validation and response serialization;
- structured application errors;
- graceful shutdown hooks;
- database readiness checks;
- LLM prompt fencing and citation grounding.

These controls do not turn the current local no-auth mode into a multi-user
production security model. Binding the API to `0.0.0.0` while relying on
`LocalNoAuthProvider` means network exposure must be considered before running
the current build outside a trusted local environment.

## Testing architecture

Each package owns its own suite:

- client component tests use jsdom and mocked fetch;
- server unit tests replace external adapters with mocks;
- server integration tests use real Postgres through testcontainers;
- reviewer-core tests use an injected fake LLM and no network;
- browser end-to-end flows run against the seeded real stack without a live LLM;
- `mcp` tests fake `fetch` and check the built server over stdio, and the e2e
  workflow also runs that build against the seeded API.

Tests are intentionally seam-oriented: routes, adapters, contracts, review
pipeline behavior, persistence, and primary browser journeys.

## Architectural constraints and consequences

1. **Single local identity:** workspace scoping exists, but authentication and
   authorization are not production-ready.
2. **Process-local work coordination:** jobs, SSE events, and cancellation are
   not distributed or recoverable workers.
3. **Sequential agent execution:** “run all” is failure-isolated fan-out, not
   parallel orchestration or composed consensus.
4. **JS/TS-centric deep analysis:** other languages retain text review but lose
   most repository-intelligence enrichment.
5. **Manual review trigger:** GitHub synchronisation does not automatically
   invoke models.
6. **External inference:** selected source-derived context crosses the LLM
   provider boundary.
7. **Graceful context degradation:** missing repo intelligence does not prevent
   a diff-only review.
8. **Grounding is location validation, not semantic proof:** it verifies that a
   cited range belongs to the diff, not that the finding's reasoning is correct.
9. **Page-driven PR refresh:** the stored polling interval is not wired to a
   scheduler; current synchronization comes from a hard-coded browser refetch,
   focus refresh, or explicit poll request.
10. **Split decision authority:** the verdict is model-originated, while score
    and blocker counts are deterministic and may not agree with it.
11. **Partial map-reduce trace fidelity:** chunk identity and outputs are
    retained, but exact per-file request messages are not individually persisted.

## Canonical implementation anchors

- Application composition: [`server/src/app.ts`](../../server/src/app.ts)
- Active modules: [`server/src/modules/index.ts`](../../server/src/modules/index.ts)
- Dependency container: [`server/src/platform/container.ts`](../../server/src/platform/container.ts)
- Configuration: [`server/src/platform/config.ts`](../../server/src/platform/config.ts)
- Repository workflow: [`server/src/modules/repos/service.ts`](../../server/src/modules/repos/service.ts)
- PR synchronisation: [`server/src/modules/pulls/routes.ts`](../../server/src/modules/pulls/routes.ts)
- Review routes/service: [`server/src/modules/reviews/`](../../server/src/modules/reviews/)
- Pure review engine: [`reviewer-core/src/review/run.ts`](../../reviewer-core/src/review/run.ts)
- Prompt trust boundary: [`reviewer-core/src/prompt.ts`](../../reviewer-core/src/prompt.ts)
- Citation grounding: [`reviewer-core/src/grounding.ts`](../../reviewer-core/src/grounding.ts)
- Repo-intelligence pipeline: [`server/src/modules/repo-intel/`](../../server/src/modules/repo-intel/)
- Complete schema: [`server/src/db/schema.ts`](../../server/src/db/schema.ts)
- PR detail UI: [`client/src/app/repos/[repoId]/pulls/[number]/page.tsx`](../../client/src/app/repos/[repoId]/pulls/[number]/page.tsx)

## When to split this document

Keep this file as the canonical overview until one or more sections become
difficult to maintain as a single narrative. At that point, preserve this file
as the entry point and extract detail into:

- `01_SOLUTION_STRUCTURE.md`;
- `02_REVIEW_ENGINE_ARCHITECTURE.md`;
- `03_REPO_INTELLIGENCE_ARCHITECTURE.md`;
- `04_DATA_AND_STORAGE.md`;
- `09_ARCHITECTURE_DECISION_RECORDS.md` or a dedicated ADR directory.

Do not create empty placeholders merely to satisfy the numbering scheme.
