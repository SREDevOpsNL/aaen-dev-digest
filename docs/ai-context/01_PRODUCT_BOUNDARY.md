# DevDigest Product Boundary

> **Document role:** Canonical statement of what is operational, partially wired,
> or scaffolded in the current product.
> **Last verified:** 2026-12-24, by reading the source at `fef5cf4` and the HW2
> records (nothing was run): the PR-list preview, HW2 experiments, and schema
> rows. The remaining rows were last verified on 2026-10-11, or on the date of
> the evidence they link, against the integrated L01 (severity filters,
> review cost, findings previews) and L02 (skills, conventions) implementation
> on the L02 branch after `main` was merged into it. Package typechecks and
> lint, unit and Docker-backed persistence tests, and hermetic browser flows
> passed locally in WSL and in GitHub Actions; Git history identifies the exact
> commit.

This document prevents future-facing schemas, contracts, prompts, and UI mounts
from being mistaken for shipped capabilities. For the stable product definition,
read [`00_PRODUCT_IDENTITY.md`](./00_PRODUCT_IDENTITY.md). For implementation
flow, read
[`docs/architecture/00_ARCHITECTURE_OVERVIEW.md`](../architecture/00_ARCHITECTURE_OVERVIEW.md).

## Status vocabulary

| Status | Meaning |
| --- | --- |
| **Operational** | Reachable through the registered application and wired end to end through the required service and persistence layers. |
| **Partial** | Some useful runtime behavior exists, but the named product capability is incomplete or has a material limitation. |
| **Scaffolded** | Schema, contract, prompt slot, helper, or UI placeholder exists without a registered end-to-end feature. |
| **Not operational** | No current end-to-end product path was verified. |

## Operational product surface

| Capability | Status | Current behavior |
| --- | --- | --- |
| Local workspace | Operational | The MVP runs as one seeded user in one default workspace without a login flow. |
| Agent access over MCP | Operational | `devdigest-mcp` (`mcp/`, registered in `.mcp.json`) gives Claude Code five tools over stdio: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius`. It calls the local API over HTTP and holds no secret. Evidence: [`docs/plans/L04-lab-evidence.md`](../plans/L04-lab-evidence.md). |
| Provider and GitHub keys | Operational | Keys can be entered and tested in Settings; values are stored outside Postgres and are never returned by the API. |
| Repository registration | Operational | A GitHub URL is parsed, deduplicated in the workspace, persisted, and queued for cloning. |
| Local clone and refresh | Operational | Repositories are cloned/fetched through the Git adapter; private repositories can use the configured GitHub token. |
| Repository indexing | Operational | JS/TS-family source is indexed after clone and incrementally on refresh/resync. |
| Pull-request import | Operational | PR lists and details are fetched from GitHub and persisted; cached data remains readable when GitHub is unavailable. |
| PR browsing | Operational | The UI provides repository PR lists and PR overview, findings, and files-changed views. |
| Run-scoped severity filters | Operational | Each review run shows Critical, Warning, and Suggestion counters that filter its persisted findings; selecting the active severity clears the filter. Filtering is client-side and never calls a model. |
| PR-list review summary and findings previews | Operational | The PR list shows cost summed across successful review runs (empty when a PR has no successful review), plus severity counts and a read-only preview of the findings from each agent's latest successful review. Settled Timeline run tiles show the same counts and preview for their own run. |
| Agent management | Operational | Users can create, update, enable/disable, delete, and version reviewer configurations. |
| Reusable review Skills | Operational | Users can create, edit, version (diff a previous version against the current body and restore it as a new version), enable, delete, import local text (recorded with source `imported_file`), and reuse Skills across agents. Ordered globally enabled Skills are fenced as untrusted review criteria and persisted in prompt traces. URL/community import, Evals, Stats, and CI execution remain explicitly unavailable. |
| Conventions Extractor | Operational | Users can scan a bounded code-selected repository sample, triage mechanically grounded house-rule candidates, and turn accepted rules into an editable disabled Skill (default name `repo-conventions`) with source evidence, created and linked to a chosen agent in one request. An agent holds at most four Skills; the API enforces it. Extraction requires a configured external model. |
| HW2 controlled skill experiments | Scaffolded | Opt-in instrumentation (off by default; `DEVDIGEST_EXPERIMENT_*` on a disposable `scripts/e2e.sh --serve` stack only) and a runner exist: single-attempt requests pinned to one OpenRouter provider, provenance from OpenRouter metadata, fail-closed preflight and identity checks, a crash-safe ledger. Only Gate 3 exploration has run (2026-10-21 and 22): two completed requests, both for experiment 18, and two that failed with HTTP 429. Experiment 17 has no completed request, and the confirmatory runs (Gate 4) have not started, so no Skill effect is claimed. Status: [Gate 3 plan](../plans/HW2-gate3-plan.md#gate-3-status-and-remaining-work). |
| PR Intent Layer | Operational | Opening a PR generates its intent once through a rate-limited, workspace-scoped operation (reading never calls a model) and caches it in `pr_intent`. The classifier sees bounded two-tier evidence (file manifest with hunk headers, plus budgeted line excerpts) and a linked issue only when a closing keyword identifies exactly one; citations are checked for presence against the lines it was shown, and uncited statements are marked unverified. The PR Overview card shows purpose, author claim, scope, confidence, discrepancies and freshness; stale intent (new head, changed context or prompt version) offers a manual Recompute, and a failed Recompute keeps the previous intent. A review batch reuses fresh intent, refreshes stale intent once, or reviews without it on failure; reviewers get it as untrusted data under a trusted scope policy that never removes or downgrades real defects. Its effect on review quality is experimental: no improvement in significant-defect recall is claimed (see `docs/plans/L03-intent-evaluation.md`). Each run trace keeps an immutable copy; classifier cost is kept on the cache, outside run and PR-list totals. Requires a configured model for the `review_intent` feature (default unchanged). |
| Project context / specs | Operational | Users browse a cloned repository's Markdown documents (view-only, at the clone's `HEAD`), with token counts and "used by", and attach them in order to agents and skills. A review puts the attached documents of the PR's repository into the prompt as untrusted data, whole or not at all, and the run trace records what was included or skipped and the text sent. Limits: no editing or upload; the version is the clone's `HEAD`, not the PR branch; 500 listed documents, 256 KiB per document, 20 attachments per agent or skill; 8,000 tokens in total and 4,000 per document by default, not reduced for a model's context length; experiment runs get none. Details: [review runs](../../server/docs/review-runs.md#project-context). |
| One-agent review | Operational | A selected agent can review a PR even when that agent is disabled for “run all.” |
| Run-all selection | Operational | All enabled agents receive run rows and execute with failure isolation. They currently execute sequentially, not in parallel. |
| Structured model output | Operational | Review output is validated against the shared schema, with bounded repair/retry behavior. |
| Custom agent output schema | Partial | Agent records can store and version `output_schema`, but the current executor always asks `reviewer-core` for the shared `Review` schema and does not pass the custom schema. |
| Single-pass and map-reduce review | Operational | Agents can use single-pass, map-reduce, or automatic selection. Automatic mode maps by file only for multi-file diffs over 400 changed lines. |
| Prompt-injection boundary | Operational | PR prose, diff content, repo maps, caller context, and project-context slots are delimiter-wrapped and treated as untrusted data. |
| Citation grounding | Operational | Diff findings whose file/range does not intersect a real changed hunk are discarded. |
| Deterministic score | Operational | Score starts at 100 and subtracts 35/12/3 for grounded critical/warning/suggestion findings, with a floor of zero. |
| Review decision signals | Operational | The stored verdict remains model-generated, while score and blocker count are derived deterministically from grounded severities. These signals can disagree and are not normalized into one authority. |
| Live run progress | Operational | Run events are streamed through SSE from an in-process event bus. |
| Run history and trace | Operational | Run status, metrics, logs, prompt assembly, raw model output, and findings are persisted. Failure and cancellation traces are also retained. |
| Map-reduce prompt trace | Partial | A map-reduce trace stores chunk labels, joined raw outputs, and a whole-diff prompt-assembly representation; it does not persist every exact per-file message sent to the model. |
| Run cost attribution | Operational | Authoritative provider-reported USD cost is persisted per run and exposed through the APIs and all three UI surfaces. Missing provider cost remains `null`, and the engine's best-available estimated `costUsd` stays separate. Database-backed migration/persistence tests and the hermetic end-to-end regression gate passed against the verified implementation above. |
| Run cancellation | Partial | Cancellation is checked before each agent, before model chunks, and before persistence, against the durable run status. It cannot interrupt a model request already in flight; a cancel that lands during one is honoured when the request returns, so no review is persisted and the run stays cancelled. |
| Finding disposition | Operational | Findings can be accepted or dismissed locally. |
| Inline GitHub comments | Operational | Comments authored in the Files view are read from and posted directly to GitHub; they are not a local comment mirror. |
| Offline read degradation | Partial | Persisted repositories, PRs, and review history remain viewable, but cloning, fresh GitHub sync, comments, and LLM review require their external services. |
| PR Why + Risk Brief | Operational | The PR Overview tab generates on click, stores and shows one brief per PR: summary, up to 5 risks with files, and up to 8 Review focus items that open the line in Files changed. One generation sends at most one request to the `risk_brief` model, at most 8,000 input tokens, written from prepared facts and never from diff code; unknown files and lines in the answer are removed or moved. Staleness, missing and cut inputs are shown. Limits: only the stored files (at most 100); OpenAI and Anthropic briefs show cost unknown; a fenced or invalid answer fails with no second request. The quality of its advice has not been evaluated. Details and further limits: [PR Brief](../../server/docs/pr-brief.md). |
| Blast Radius | Operational | A card on the PR Overview tab, the API and MCP. `GET /pulls/:id/blast-radius` and the `devdigest-mcp` tool `get_blast_radius` report a PR's changed symbols, direct callers, endpoints and unindexed files from the `repo-intel` index only, with no LLM call. If the stored PR files do not match the PR's current head, it answers "could not tell" until the PR is refreshed from GitHub. Reviews still use only caller signatures, repo map and a high-rank note. Evidence: [`docs/plans/L04-homework-evidence.md`](../plans/L04-homework-evidence.md). |

## Partially wired or scaffolded capabilities

| Capability | Verified implementation state | Boundary conclusion |
| --- | --- | --- |
| Persistent memory / RAG | Tables, vector-oriented schema, embedder wiring, trace fields, and a prompt slot exist. The studio executor does not retrieve memory or pass it to `reviewer-core`. | Not operational. `EMBEDDINGS_ENABLED=true` alone does not make it operational. |
| Smart Diff and PR history | Contracts exist (`SmartDiff`, `PrHistory`), but no module, route or UI produces them. The PR Brief does not include them. | Scaffolded. |
| Onboarding generator | Schema and a system prompt exist, but no registered onboarding service/route/UI was verified. | Scaffolded. |
| Evaluation and conformance | Schema and contracts exist without a registered eval module or current UI workflow. | Scaffolded. |
| CI export / GitHub Action | CI tables and `reviewer-core` payload helpers exist, but this repository has no active CI runner/export product workflow. | Scaffolded. |
| Automatic reviews | A manual polling route and UI refresh behavior exist, but polling explicitly does not trigger review and the UI displays auto-trigger as off. | Not operational; reviews are manual. |
| Configurable/background PR polling | The `polling_interval_min` setting is stored, but no background scheduler consumes it. The current PR-list page uses a hard-coded 60-second refetch interval while open, plus refresh-on-focus and a manual poll endpoint. | Partial; there is page-driven synchronization, not scheduled background polling. |
| Composed multi-agent review | Selecting all enabled agents is operational, but each agent produces an independent review. The `multi_agent_runs`/composed-review model is not wired into the current run path. | Scaffolded beyond independent sequential runs. |
| Plugins | Installed-plugin schema exists without registered plugin import/export modules or UI. | Scaffolded. |
| Agent performance dashboard | Trace and run metrics provide raw inputs, but no performance dashboard route or primary UI is registered. | Not operational. |
| Weekly digest | A `digests` table exists, but no scheduler, digest module, generator, delivery path, or primary UI is registered. | Not operational. |
| Feature-model settings | Settings can store model choices for system features. Conventions, the PR Intent Layer and the PR Brief consume their configured models; the presence of choices for onboarding or conformance does not make those features operational. | Operational configuration surface for three operational and two scaffolded consumers. |

## Important boundaries and constraints

### Review publication

- Accepting a finding updates its local disposition only.
- Dismissing a finding updates its local disposition only.
- Writing an inline comment in the Files view calls GitHub immediately.
- The local studio does not automatically publish the entire AI review as a
  GitHub review event.
- `reviewer-core` can format a GitHub review payload, but that helper is not an
  end-to-end publishing workflow in the current studio.

### Language coverage

- LLM diff review is text-based and is not hard-limited to one programming
  language.
- Deep repository intelligence currently walks only `.ts`, `.tsx`, `.js`,
  `.jsx`, `.mjs`, and `.cjs` files.
- Repository-intelligence benefits therefore degrade for other languages.

### Local-first and external disclosure

- Local: database, repository clone, settings, run history, findings, and secret
  file.
- GitHub-bound: repository/PR reads, clone authentication, and inline comments.
- LLM-bound during review: diff, PR description, PR intent, agent prompt,
  enabled linked skill text, repository documents attached to the agent or those
  skills, and enabled repository-derived context.
- LLM-bound during a PR Brief generation: PR title and description, the linked
  issue's title and text, the cached intent, blast-radius data (symbol, file,
  endpoint and cron names, caller lines), changed file paths with line counts
  and usable line numbers, and the documents attached to enabled agents and
  their skills. No patch text and no review finding is sent.
- LLM-bound for other features: bounded PR evidence and at most one linked issue for
  PR intent, and the sampled source files for a Conventions scan.

### Runtime topology

- The current authentication adapter always resolves one local seeded user and
  workspace.
- The API assumes one process per database for stale-run reaping.
- Clone/index jobs execute in an in-process queue. The `jobs` table records
  status, but it is not a durable broker and queued work is not reconstructed on
  process restart.
- Live SSE buffers and the in-memory cancellation flag are process-local. The
  durable `cancelled` run status is authoritative; completed traces and run
  status are database-backed.
- On API startup, orphaned `running` review rows are reaped rather than resumed.

### Schema is not capability evidence

The database intentionally includes tables for later course stages. The
following table families must not be cited as proof of operational product
features without registered modules and an end-to-end path:

- `memory`;
- `code_chunks`, `onboarding`;
- `eval_*`, `conformance_checks`, `composed_reviews`;
- `ci_installations`, `ci_runs`;
- `multi_agent_runs`;
- `installed_plugins`, `digests`.

`symbols` and `references` are not on this list: repository intelligence fills
them, and Blast Radius reads them.

## Boundary maintenance rule

Move a capability from scaffolded/partial to operational only when all required
pieces are verified together:

1. the server module or equivalent runtime entry point is registered;
2. the service path performs the intended behavior;
3. required data is persisted or returned correctly;
4. the user-facing or automation entry point can reach it;
5. a test or direct runtime observation covers the end-to-end behavior.

Adding a schema, contract, prompt slot, navigation placeholder, or isolated
helper does not satisfy this rule.

## Verification anchors

- Active modules: [`server/src/modules/index.ts`](../../server/src/modules/index.ts)
- Primary navigation: [`client/src/vendor/ui/nav.ts`](../../client/src/vendor/ui/nav.ts)
- Studio review inputs: [`server/src/modules/reviews/run-executor.ts`](../../server/src/modules/reviews/run-executor.ts)
- Finding actions: [`server/src/modules/reviews/findings.ts`](../../server/src/modules/reviews/findings.ts)
- GitHub comments: [`server/src/modules/pulls/routes.ts`](../../server/src/modules/pulls/routes.ts)
- Complete schema: [`server/src/db/schema.ts`](../../server/src/db/schema.ts)
- In-process jobs: [`server/src/platform/jobs.ts`](../../server/src/platform/jobs.ts)
- In-process run bus: [`server/src/platform/sse.ts`](../../server/src/platform/sse.ts)
