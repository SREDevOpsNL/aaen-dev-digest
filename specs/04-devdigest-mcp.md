# `devdigest-mcp` — DevDigest as MCP tools (L04 lab)

**Status:** operational (L04; [lab evidence](../docs/plans/L04-lab-evidence.md))\
**Packages touched:** new `mcp/` package, server, shared contracts, client contract mirror, repository tooling and CI\
**Related:** [Blast Radius](05-blast-radius.md) ·
[L04 implementation plan](../docs/plans/L04-implementation-plan.md) ·
[L04 brief](../docs/plans/L04-devdigest-mcp-and-blast-radius.md) ·
[L04 course notes](../docs/course-data/L04-mcp-servers-hybrid-patterns.md)

## Problem

A review can be started only from the studio UI. An agent in Claude Code cannot
list the configured reviewers, run one on a pull request, or read its findings
without scraping the REST API, whose routes take internal UUIDs and return raw
records. L04 asks for a small MCP server that turns the API into a few
task-shaped tools.

## Scope

**In**

- A TypeScript MCP server in a new top-level npm package `mcp/`, over the
  **stdio** transport only, registered in the project `.mcp.json`.
- Exactly five tools: `list_agents`, `run_agent_on_pr`, `get_findings`,
  `get_conventions`, `get_blast_radius`.
- One new server route, `GET /repos/:id/pulls/:number`, to resolve a PR number
  without a GitHub call.
- Lab evidence: MCP Inspector, the Claude Code review of PR #3, and the
  `/context` token audit.

**Out**

- `list_repos` and `list_prs`, because `gh pr list` already covers them.
- Resources, prompts, the Streamable HTTP transport, and OAuth.
- Any tool that publishes, deletes, or changes agent or repository
  configuration.
- The Blast Radius computation itself; that is [spec 05](05-blast-radius.md).
- Any studio UI change.

## Package

- `mcp/` is a top-level npm package with its own lockfile, `AGENTS.md` (with a
  `CLAUDE.md` symlink), and a GitHub Actions workflow filtered on `mcp/**`, the
  shared contracts, and the workflow itself. It reaches DevDigest **only over
  HTTP**: it imports no server module, database client, or adapter.
- Contract types come from `server/src/vendor/shared` through a tsconfig path
  alias, as in `reviewer-core/tsconfig.json`, including its `zod` mapping.
- `@modelcontextprotocol/sdk` is pinned exactly to `1.32.3`, with zod `3.25.x`.
  `mcp/AGENTS.md` records why: the version matches the course example and the
  shared zod 3 contracts. It also records that SDK v2 is now the recommended
  line for new servers and that v1 fixes are promised only until about late
  January 2027.
- Types are checked with `tsc --noEmit`; `dist/index.js` is an esbuild bundle
  with the SDK and zod kept external. It must start from any working directory.
- The repository's instruction tooling counts the new package:
  `scripts/verify-agent-instructions.mjs` (`packageInstructions` and
  `discoveryCases`), the root `AGENTS.md` repository map, commands, validation
  routing and package-manager lists, and `TESTING.md`.

## Configuration and security

- `DEVDIGEST_API_URL` defaults to `http://127.0.0.1:3001`. A host other than
  loopback is refused at startup unless `DEVDIGEST_MCP_ALLOW_REMOTE=1`.
- The server needs no secret and never logs one. All logging goes to
  **stderr**; stdout carries only protocol frames.
- Every argument is validated against its schema before any API call.
- Finding, convention, and code text is PR-derived and untrusted. The tool
  descriptions say so, and the server never interprets that text.
- Annotations are hints, not the control. The real restriction is that the
  server's code can make only the API calls this spec lists.

## Tools

All arguments are flat:

- `repo` is `owner/name` (matched case-insensitively against `full_name` from
  `GET /repos`) or a repo UUID.
- `pr` is the GitHub pull-request number.
- `agent` is an agent UUID, its exact name, or its slug, where `Security
  Reviewer` matches `security-reviewer` ignoring case and separators. An
  ambiguous name or slug is an error that lists the candidates.

Read tools carry `readOnlyHint: true, idempotentHint: true, openWorldHint:
false`. `run_agent_on_pr` carries `readOnlyHint: false, destructiveHint: false,
idempotentHint: false, openWorldHint: true`, because it calls an LLM provider.
Each description says when to call the tool, which arguments to pass, and what
comes back, with the critical part first. Each stays well under 2 KB.

### `list_agents()`

Returns `{id, name, slug, model, enabled}` for **every** agent. A single agent
can review a PR even when it is disabled; the description says that `enabled`
only controls "run all".

### `run_agent_on_pr(repo, pr, agent, timeout_sec?)`

1. Resolve the repo, PR (through `GET /repos/:id/pulls/:number`) and agent.
2. Read `GET /pulls/:id/runs/active`. If the same agent is already running on
   the PR, attach to that run and report `attached: true` instead of starting
   another paid run.
3. Otherwise send `POST /pulls/:id/review {agentId}` **once**. It is never
   retried automatically. If its response is lost, the error says to check
   `get_findings`.
4. Poll `GET /pulls/:id/runs` every 2 s until the run leaves `running`. Each
   request has its own 10 s limit. A 429 or network error is retried until the
   deadline. `timeout_sec` defaults to 240 and is capped at 600.
5. Return `{run_id, status, verdict, score, severity_counts, findings_total,
   findings[{severity, title, file, start_line}], next}`, where `next` points to
   `get_findings` with this `run_id` for rationale and suggestions.
6. On timeout, return `status: "running"`, the `run_id`, and the same `next`. If
   the client cancels the call, polling stops and the run is left alone.

### `get_findings(repo, pr, run_id?, agent?)`

| State | Result |
| --- | --- |
| The run is `running` | Its status and "call again shortly". Never "run a review". |
| The run is `failed` or `cancelled` | Its status and the stored error |
| The run is `done` | Full findings: the `run_agent_on_pr` fields plus `end_line`, `rationale`, `suggestion`, `dismissed` |
| `run_id` is not a run of this PR | "run not found on PR #n" |
| No `run_id` given | The newest review of kind `review`, optionally for one `agent`, naming its agent. An active run is mentioned. |
| No review and no active run | "no review yet, call `run_agent_on_pr`" |

### Finding caps (both review tools)

Findings are sorted CRITICAL, WARNING, SUGGESTION **before** the list is cut to
20. `findings_total` and `severity_counts` always describe the full set.
`rationale` and `suggestion` are cut to 400 characters.

### `get_conventions(repo)`

Returns up to 30 `{status, category, rule, evidence_path}`, accepted first, plus
the total. `status` is always present, because a repository may have only
pending candidates. When there are none, the result says to run conventions
extraction in the studio.

### `get_blast_radius(repo, pr)`

Returns the [Blast Radius](05-blast-radius.md) response with at most 50 callers
across all symbols, shared out one caller per symbol per pass so a symbol with
many callers cannot crowd out the others, and the real totals. At most 50
symbols and 30 unindexed files are listed, with their real counts. A server
without the route (Fastify's own 404) gets "not available on this server
version", never "no impact".

### Errors that name the next step

| Cause | Message points to |
| --- | --- |
| Unknown agent | `list_agents` |
| Unknown repo | adding the repository in the studio |
| Unknown PR | importing it in the studio, or checking the number with `gh pr list` |
| API unreachable | starting it with `./scripts/dev.sh` |
| 404 with `error.code: "not_found"` | the named resource is missing |
| 404 without that envelope (Fastify's own) | the route is missing on this server version |

## Contract changes

- `PrLookup {id, number, title, status, head_sha, files_count}` in
  `server/src/vendor/shared/contracts/`, then in the client mirror.
- `GET /repos/:id/pulls/:number` is workspace-scoped, reads the database only,
  never calls GitHub, and answers 404 `not_found` when the PR is not imported.
  It is listed in `server/README.md`.

## Acceptance criteria

- [x] MCP Inspector lists exactly five tools with their descriptions, and
      `list_agents` includes Security Reviewer.
- [x] In Claude Code, "review PR #3 in the demo repo with the security-reviewer
      agent, are there any critical findings?" runs `list_agents →
      run_agent_on_pr → get_findings`, and the answer quotes the findings. The
      run id and its cost are recorded. This is a paid run and needs the
      owner's go-ahead.
- [x] `/context` figures are recorded for: baseline with `devdigest-mcp` only →
      add GitHub MCP with all toolsets → trimmed (`GITHUB_TOOLSETS="pull_requests,repos"`,
      `GITHUB_READ_ONLY=1`) → Tool Search on → Tool Search with only our server.
      The first three use `ENABLE_TOOL_SEARCH=false` and the last two `true`,
      because Tool Search is on by default and `auto` defers tools only above
      10% of the context window. The write-up explains schema bloat against
      result bloat.
- [x] GitHub MCP is registered at local or user scope with its token from the
      environment; the committed `.mcp.json` holds only `devdigest-mcp`.
      *For the audit it ran from a config file outside the repository
      (`--mcp-config`), with the token in an environment variable.*
- [x] Hermetic `mcp/` tests cover:
  - resolution, including a disabled agent and an ambiguous slug
  - poll success, failure, cancellation, timeout, and a 429 followed by success
  - attaching to an active run, and exactly one POST after a lost response
  - every row of the `get_findings` table
  - 25 findings whose only CRITICAL is last, which must be returned first
  - both kinds of 404
  - the loopback guard
- [x] An SDK-client test asserts exactly five tools and their annotations. A
      test of the built file asserts that stdout carries only protocol frames.
- [x] The new route has hermetic parameter tests and DB-backed tests for found,
      missing, and another workspace's PR, with a GitHub client that fails the
      test if called.
- [x] `node scripts/verify-agent-instructions.mjs` passes with the sixth
      `AGENTS.md`, and the `mcp` workflow runs `npm ci`, typecheck, test, and
      build.

## Known limits

- The active-run check is not atomic, so two simultaneous calls can still
  start two runs. This is accepted for one local user.
- Claude Code moves an MCP call that lasts over two minutes to the background.
  The run continues; only the transcript looks different.
- The model may skip `get_findings` when the short result already answers the
  question. Fix this with clearer descriptions or an optional ordering skill,
  never by staging the transcript.
