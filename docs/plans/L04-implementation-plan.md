# L04 implementation plan (v2): `devdigest-mcp` lab, then Blast Radius

**Status:** implemented by 2026-12-23. Written 2026-12-22 as the replacement for
the first plan. Current behaviour is in the
[`devdigest-mcp`](../../specs/04-devdigest-mcp.md) and
[Blast Radius](../../specs/05-blast-radius.md) specs.
**Checked against:** `origin/main` at `b5d2e44`, the local dev database (read
only), and the Claude Code and MCP SDK docs on 2026-12-22. No API route was
called live.
**Inputs (PR #85):** `docs/course-data/L04-mcp-servers-hybrid-patterns.md` and
`docs/plans/L04-devdigest-mcp-and-blast-radius.md`.

## Goal

1. **Lab.** A TypeScript MCP server over stdio wraps the Fastify API with exactly
   five tools: `list_agents`, `run_agent_on_pr`, `get_findings`,
   `get_conventions`, `get_blast_radius`. Claude Code reviews PR #3 with the
   Security Reviewer through `list_agents → run_agent_on_pr → get_findings` and
   quotes the findings. A `/context` token audit is recorded.
2. **Homework.** Blast Radius for a PR, read only from the `repo-intel` index,
   with zero LLM calls and a response under 200 ms, exposed by
   `get_blast_radius`.

## What changed from v1

| v1 | v2 |
| --- | --- |
| PR #3 used for both deliverables | PR #3 for the lab, **PR #4 for Blast Radius** |
| `list_agents` hides disabled agents | Lists all agents with `enabled` |
| Route maps `getBlastRadius` as it is | The facade is fixed first, in its own PR |
| Ripgrep fallback allowed on the route | The route reads the index only |
| `get_findings` says "no review, run one" | Checks run status first, so it never prompts a duplicate paid run |
| `tsc` output at `mcp/dist/index.js` | esbuild bundle; `tsc` only typechecks |
| `ENABLE_TOOL_SEARCH=auto` in the audit | Explicit `false` and `true` |
| Six PRs | Seven, called Steps here to avoid confusion with GitHub PR numbers |

## Facts that shape the design

**Reviews**
- `POST /pulls/:id/review` returns run ids at once with `reviews: []`; the work
  continues in the background (`reviews/service.ts:146-152`). It allows 10
  requests a minute. The global limit is 120 a minute.
- A single agent can review a PR even when it is disabled. In the dev database,
  Security Reviewer and Performance Reviewer are disabled.
- The 11 completed local runs took 3 to 153 s, except one of 1,847 s.
- `GET /repos/:id/pulls` syncs from GitHub and writes rows, so it is not a lookup.

**Blast Radius**
- PR #3 is one added file and was closed unmerged. It has no indexed symbols and
  never will.
- PR #4 changes 104 files. On the current index it has 82 changed symbols and 58
  call sites.
- `getBlastRadius` keeps 20 callers **in total** (`repo-intel/service.ts:386`),
  although the constant is named `MAX_CALLERS_PER_SYMBOL`.
- It loads endpoint facts for caller files only (`service.ts:376`). A PR that
  edits a route file therefore reports no endpoint for it.
- Endpoint facts contain **false positives**. The extractor also matches HTTP
  calls in tests (`server/test/reviews.it.test.ts`) and in client hooks
  (`client/src/lib/hooks/reviews.ts`). Of the 7 caller files with endpoints for
  PR #4, 5 are tests.
- A `partial` index is reported as `degraded: false`. If ranking was skipped,
  callers disappear, because the query inner-joins `file_rank`.
- Nothing in `server/src` calls `getBlastRadius` today, so changing it is safe.
- The indexer skips every `vendor` directory, so changes to
  `server/src/vendor/shared/` have no blast radius.
- `pr_files` is filled only when the PR detail is opened. 20 of the 24 imported
  PRs of this repository have none. The GitHub fetch reads one page of 100 files,
  so PR #4 has 100 of 104.

**Environment**
- The dev index is from 2026-09-27 (`ce3123ba`) and still reads as `full`.
- Its clone is in the `aaen-dev-digest-l01-feature` worktree. That worktree has no
  `server/.env`, and the main worktree uses the relative `./clones`, so neither
  finds the clone when its API starts.
- Node is installed only in WSL.

## Decisions

| # | Decision | Choice |
| --- | --- | --- |
| 1 | Package | New top-level npm package `mcp/`, with its own lockfile, `AGENTS.md` and CI workflow. It reaches DevDigest only over HTTP. |
| 2 | Arguments | Flat. `repo` is `owner/name` (case-insensitive) or a UUID. `pr` is the GitHub number. `agent` is a UUID, name or slug. An ambiguous name or slug is an error that lists the candidates. |
| 3 | SDK | `@modelcontextprotocol/sdk` pinned to `1.32.3`, with zod `3.25.x`. It matches the course example and the shared contracts. v2 is what the SDK now recommends for new servers, and v1 fixes are promised only until about late January 2027. Record both facts in `mcp/AGENTS.md`. |
| 4 | Build | `tsc --noEmit` for types and esbuild for `dist/index.js`, with the SDK and zod external. Tested with a shared contract: it runs from any directory. The `zod` path mapping from `reviewer-core/tsconfig.json` is required; without it, the typecheck failed with 12 errors when `server/` was not installed. |
| 5 | Waiting | Poll `GET /pulls/:id/runs` every 2 s. Default 240 s, maximum 600 s. |
| 6 | PR lookup | New database-only route `GET /repos/:id/pulls/:number`. |
| 7 | Blast route | `GET /pulls/:id/blast-radius`, index only: no ripgrep, no clone reads, no GitHub, no LLM. |
| 8 | Depth | Direct callers only. Endpoints behind two or more calls are not reported, and the spec says so. |
| 9 | Security | stdio only. `DEVDIGEST_API_URL` defaults to `http://127.0.0.1:3001`; a non-loopback host needs `DEVDIGEST_MCP_ALLOW_REMOTE=1`. Logs go to stderr and never contain secrets. Descriptions say that finding, convention and code text is untrusted data. |

## Tool behaviour

Read tools: `readOnlyHint: true, idempotentHint: true, openWorldHint: false`.
`run_agent_on_pr`: `readOnlyHint: false, destructiveHint: false,
idempotentHint: false, openWorldHint: true`. Descriptions stay well under 2 KB,
with the critical part first.

**`list_agents()`** returns `{id, name, slug, model, enabled}` for every agent.
The description says that `enabled` only controls "run all".

**`run_agent_on_pr(repo, pr, agent, timeout_sec?)`**
1. Resolve the repo, PR and agent.
2. Read `GET /pulls/:id/runs/active`. If this agent is already running on the PR,
   attach to that run (`attached: true`) instead of paying for another.
3. Otherwise send the POST **once**. Never retry it automatically: if the response
   is lost, the error says to check `get_findings`.
4. Poll until the run ends. Each request has its own 10 s limit. A 429 or network
   error is retried until the deadline.
5. Return `{run_id, status, verdict, score, severity_counts, findings_total,
   findings[{severity, title, file, start_line}], next}`. `next` points to
   `get_findings(run_id)` for rationale and suggestions, which gives the lab chain
   a real reason for the third call.
6. On timeout, return `status: "running"`, the `run_id` and the same `next`. If the
   client cancels, stop polling but leave the run alone.

**`get_findings(repo, pr, run_id?, agent?)`**

| State | Result |
| --- | --- |
| Run `running` | Status and "call again shortly". Never "run a review". |
| Run `failed` or `cancelled` | Status and the stored error |
| Run `done` | Full findings: the fields above plus `end_line`, `rationale`, `suggestion`, `dismissed` |
| `run_id` not on this PR | "run not found on PR #n" |
| No `run_id` | Newest `kind: "review"`, optionally for one agent, naming the agent. An active run is mentioned. |
| No review and no active run | "no review yet, call `run_agent_on_pr`" |

**Caps for both.** Sort by CRITICAL, WARNING, SUGGESTION **before** cutting to 20.
Always return `findings_total` and `severity_counts` from the full set. Cut
rationale and suggestion to 400 characters.

**`get_conventions(repo)`** returns up to 30 `{status, category, rule,
evidence_path}`, accepted first, with the total. The dev database has 9 pending
and none accepted, so `status` must be visible.

**`get_blast_radius(repo, pr)`** returns the route response, with at most 50
callers across all symbols and the real totals.

**Errors** name the next step:
- Unknown agent: call `list_agents`.
- Unknown repo: add it in the studio.
- Unknown PR: import it in the studio, or check the number with `gh pr list`.
- API down: start it with `./scripts/dev.sh`.
- 404: `error.code: "not_found"` means the PR is missing. Fastify's own 404 has no
  such envelope and means the route is missing on this server version.

## Blast Radius contract

`BlastRadiusResponse` extends the existing `BlastRadius`
(`contracts/brief.ts:161`), first in `server/src/vendor/shared/`, then in the
client mirror.

| Field | Meaning |
| --- | --- |
| `downstream[].file` | Declaring file, so equal names in two files stay separate |
| `downstream[].callers_total` | Callers before the cap |
| `endpoints_affected` | Endpoints in direct caller files |
| `endpoints_in_changed_files` | Endpoints declared in changed files. This is file-level: the handler itself may be unchanged. |
| `totals` | Symbols, callers, test callers, caller files and endpoints, all before caps |
| `truncated` | A cap removed something |
| `files_not_indexed` | Changed source files with no index entry (added, vendored or skipped) |
| `pr_files_incomplete` | The PR has more files than `pr_files` stores |
| `index` | `{status, sha, updated_at}` |
| `degraded`, `reason` | See below |
| `elapsed_ms` | Server time |

`reason` is `flag_off`, `no_data` (never indexed), `index_failed`,
`index_partial` (data returned, but incomplete) or `no_pr_files` ("open the PR in
the studio once"). The template `summary` uses the totals and mentions unindexed
files. "No impact found" must never look like "could not tell".

## Work order

Work in WSL, one new worktree and one PR per step, from fresh `origin/main`. Leave the
uncommitted changes in `aaen-dev-digest-l01-feature` alone. Step 5 depends only on
Step 1 and can run alongside Steps 2 to 4.

### Step 1: specs (docs only)
- `specs/04-devdigest-mcp.md` and `specs/05-blast-radius.md`, from the sections
  above, including direct callers only, the `vendor` gap and file-level endpoints.
- Link both from `specs/README.md`. Mark the brief "decisions resolved, see specs".
- GitHub issues for L04 only if you ask for them.

### Step 2: PR lookup route
- `GET /repos/:id/pulls/:number` in `modules/pulls/routes.ts`, workspace-scoped,
  no GitHub call. Returns `PrLookup {id, number, title, status, head_sha,
  files_count}`, or 404 `not_found`.
- Contract in shared, then the client mirror. Update the `server/README.md` routes.
- Tests: hermetic parameter validation; DB-backed found, missing and other
  workspace; a GitHub client that fails the test if called.

### Step 3: the `mcp/` package
- `src/index.ts`, `api.ts`, `resolve.ts`, `format.ts`, and `tools/` with one file
  per tool.
- **First commit:** a server with only `list_agents`, bundled and started from both
  the repo root and `/`. This proves the packaging before more is built on it.
- Until Step 7, `get_blast_radius` answers "not available on this server version".
- Hermetic tests with a mocked `fetch`:
  - resolution, including a disabled agent and an ambiguous slug
  - poll success, failure, cancellation, timeout, and 429 then success
  - attaching to an active run, and exactly one POST after a lost response
  - every row of the `get_findings` table
  - 25 findings with the only CRITICAL last: it must be returned first
  - both kinds of 404
  - the loopback guard
- One test drives the server through the SDK client and asserts exactly five tools
  and their annotations. Another starts the built file and asserts that stdout
  carries only protocol frames.
- Repo wiring:
  - `mcp/AGENTS.md` linking `../AGENTS.md`, plus the `CLAUDE.md` symlink
  - `packageInstructions` **and** `discoveryCases` in
    `scripts/verify-agent-instructions.mjs`
  - root `AGENTS.md`: repo map, commands, validation routing, the "five
    `AGENTS.md` files" text and the npm package lists
  - `.github/workflows/mcp.yml`, triggered by `mcp/**`, the shared contracts and
    itself: `npm ci`, typecheck, test, build
  - `TESTING.md`: sixth suite, and its "five canonical" `AGENTS.md` count
- Run `security-reviewer`.

### Step 4: registration and lab evidence
- `.mcp.json` with only `devdigest-mcp`: `command: "node"`,
  `args: ["${CLAUDE_PROJECT_DIR:-.}/mcp/dist/index.js"]`. `dist/` is ignored by
  Git, so document `npm ci && npm run build` as the first step.
- GitHub MCP goes in local or user scope, never committed, with its token from the
  environment.
- Preparation, in WSL:
  - Use Node 24.22.2. The current Inspector rejects the installed 22.23.2.
  - Confirm that PR #3 is still in the dev database. It cannot be re-imported
    easily, because the sync reads only the 50 most recently updated PRs.
- **Paid step, with your go-ahead:** one Security Reviewer run on PR #3.
- `docs/plans/L04-lab-evidence.md` records:
  - Inspector showing five tools and the `list_agents` output
  - the prompt "review PR #3 in the demo repo with the security-reviewer agent, are
    there any critical findings?", the tool chain, the quoted findings, the run id
    and its cost
  - the `/context` audit below, with schema bloat versus result bloat explained

| Step | GitHub MCP | `ENABLE_TOOL_SEARCH` |
| --- | --- | --- |
| Baseline, `devdigest-mcp` only | off | `false` |
| Add GitHub MCP | all toolsets | `false` |
| Trim | `GITHUB_TOOLSETS="pull_requests,repos"`, `GITHUB_READ_ONLY=1` | `false` |
| Tool Search | all toolsets | `true` |
| Tool Search on our server | off | `true` |

Tool Search is on by default, so the first three steps need `false` to show the
bloat. `auto` defers tools only once they reach 10% of the context window, which
five small tools never do.

- Set the README L04 row to "Lab done" and update the product boundary.
- Optional: a `devdigest-pr-review` skill that sets the tool order and output
  format.

### Step 5: make `getBlastRadius` complete and honest
In `modules/repo-intel/` only:
- Apply the cap per symbol and return totals from before the cap.
- Select `decl_file` with each caller and group by file and name.
- Left-join `file_rank`, so callers without a rank survive.
- Load facts for the changed files as well as the caller files.
- Ignore endpoints from test files and any path containing `${`. A static client
  call such as `api.get('/agents')` can still slip through; list it in the spec
  instead of changing the extractor and forcing a reindex.
- Put non-test callers first and count test callers separately.
- Add an index-only option that never reaches ripgrep.
- Return unindexed files, index status, SHA and date. Report `index_partial`.
- Tests: each point above, with DB-backed cases for the SQL. Two symbols with 25
  callers each must both keep 20 and report 25.

### Step 6: Blast Radius route
- New `modules/blast/` with routes, service and a pure mapper, registered in
  `modules/index.ts`. The service uses `container.repoIntel` and the existing
  `ReviewRepository` methods `getPull` and `getPrFiles`; there is no pulls
  repository.
- Contract as above. Log one `blast_radius` line with `elapsed_ms`, `degraded` and
  `reason`.
- Tests:
  - mapper: grouping, totals, summary wording, each `reason`
  - DB-backed: response shape, workspace scoping, no `pr_files`, an added file only
  - an LLM provider, a `codeIndex` and a GitHub client that record calls: all zero,
    with a positive control showing that each recorder works
- Do not assert 200 ms in CI, where timing is unreliable. Step 7 measures it.
- Run `architecture-reviewer` and `security-reviewer`.

### Step 7: `get_blast_radius` and homework evidence
- Replace the placeholder tool with the real projection.
- Preparation:
  - Set `DEVDIGEST_CLONE_DIR` to the absolute path
    `/home/dmitri/projects/aaen-dev-digest-l01-feature/server/clones`.
  - Call `POST /repos/:id/resync`, wait for `/index-state` to show the new SHA and
    `full`, and record both. If it stays `partial`, record why.
  - Open PR #4 once so that `pr_files` is current.
- `mcp/scripts/measure-blast-radius.mjs`: 20 calls each for the route and the tool,
  reporting p50 and p95. It fails if the response is degraded, has zero callers, or
  p95 is 200 ms or more. Pace it under 120 requests a minute, since each tool call
  makes three.
- Zero-LLM evidence: no new `agent_runs` rows and no provider log lines in the
  window. Show that the same log search does catch the Step 4 review run.
- `docs/plans/L04-homework-evidence.md` records:
  - timings, index SHA and the zero-LLM check
  - Claude's answer to "what might PR #4 break?"
  - the PR #3 result, as the example of an honest "file not indexed"
- Compare three reported callers with the source by hand.
- Mark Blast Radius operational via API and MCP (no UI) in the product boundary.
  Update the architecture overview, the `repo-intel` README and the README L04 row.

## Done when

- [ ] Inspector lists exactly five tools, and `list_agents` includes Security
      Reviewer.
- [ ] Claude Code runs the three-tool chain on PR #3 and quotes the findings.
- [ ] All five `/context` figures are recorded and explained.
- [ ] Blast Radius on PR #4: `degraded: false`, more than zero callers, p95 under
      200 ms, zero LLM calls.
- [ ] Blast Radius on PR #3 says that its file is not indexed.
- [ ] Every PR passes the root `AGENTS.md` validation routing, and `plan-verifier`
      passes against its spec.
- [ ] Findings worth keeping are captured in `LEARNINGS.md` or `INSIGHTS.md`.

## Risks

- **Index quality after the resync.** Moving three months forward may give a
  `partial` index. Do this early, not on the day of Step 7.
- **Duplicate runs.** The active-run check is not atomic, so two simultaneous calls
  can still start two runs. Acceptable for one local user.
- **Claude may skip `get_findings`** if the short result already answers the
  question. If so, improve the descriptions or add the optional skill. Do not stage
  the transcript.
- **Long calls.** Claude Code moves an MCP call to the background after two
  minutes. The run continues, but the transcript will look different.

## Needs your decision

1. Approve one paid Security Reviewer run on PR #3, when Step 4 is ready.
2. PR #85 published a translation of the course notes and decks in this public
   repository. Decide whether it should stay before adding more course text. This
   plan adds none.
