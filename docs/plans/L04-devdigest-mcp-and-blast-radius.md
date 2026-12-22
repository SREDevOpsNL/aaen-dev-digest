# L04 pre-development brief — `devdigest-mcp` and Blast Radius

**Status:** historical brief, written before any L04 code (2026-12-21).
**Decisions resolved (2026-12-22), see the specs:**
[`devdigest-mcp`](../../specs/04-devdigest-mcp.md) ·
[Blast Radius](../../specs/05-blast-radius.md), and the
[L04 implementation plan](L04-implementation-plan.md). Where this brief and the
specs differ, the specs win.
**Course source:** [L04 course notes](../course-data/L04-mcp-servers-hybrid-patterns.md)
(English translation of the lesson's key concepts, lecture deck and lab deck).
**Baseline:** `main` at `77953ab`.

This brief records what Lesson 4 asks for, what the codebase already has for it,
and the decisions to make before development starts. When a decision is made,
move the acceptance behaviour into a spec under [`specs/`](../../specs/README.md)
and keep this file as the historical brief.

## What L04 asks for

Two deliverables, per the [roadmap in the README](../../README.md#what-you-build-in-the-course)
and the lab deck:

1. **Lab — `devdigest-mcp`.** A TypeScript MCP server over the **stdio**
   transport that wraps the DevDigest Fastify API, so that an agent in Claude
   Code can run a review and quote its findings. Exactly five tools
   ([lab 10–12](../course-data/L04-mcp-servers-hybrid-patterns.md#10-5-tools--unique-to-devdigest)):

   | Tool | Kind | What the course wants |
   | --- | --- | --- |
   | `list_agents` | read | Configured reviewer agents; where the agent gets a valid id. |
   | `run_agent_on_pr` | write (the only one) | Start a review, wait, return `{verdict, findings[]}`. |
   | `get_findings` | read | Concise verdict and findings for a run already done. |
   | `get_conventions` | read | The repository conventions from L02. |
   | `get_blast_radius` | read | The PR's impact map; finished in the homework. |

   No `list_repos` or `list_prs` — `gh pr list` already covers them.
2. **Homework — Blast Radius.** A PR impact map: changed symbols, the callers
   that reach them, and the affected endpoints. Read only from the ready
   `repo-intel` index; **no LLM call**, response **under 200 ms**
   ([lab 16](../course-data/L04-mcp-servers-hybrid-patterns.md#16-next--the-homework-blast-radius)).
   The archive holds only this one slide for the homework; the full homework
   statement was not recovered.

Design rules the course attaches to every tool
([lab 11](../course-data/L04-mcp-servers-hybrid-patterns.md#11-every-tool--by-the-4-design-principles),
[key concepts](../course-data/L04-mcp-servers-hybrid-patterns.md#how-to-design-tools)):
result not operation; flat arguments; concise structured output; errors that
name the next tool. Read tools carry `readOnlyHint: true`; the real restriction
lives in server code, not in annotations. Descriptions say when to call, which
arguments, and what returns, with the critical part in the first 2 KB.

## What the codebase already has

Checked against source on `main` at `77953ab`:

| Need | Exists today | Gap |
| --- | --- | --- |
| Any MCP code or dependency | None — no `@modelcontextprotocol/*` in any `package.json`, no `.mcp.json`. | The whole server, its package home, and its registration. |
| `list_agents` | `GET /agents` (`server/src/modules/agents/routes.ts`). Seeded agents are named `General Reviewer`, `Security Reviewer`, `Performance Reviewer`, `Test Quality Reviewer`, `API Contract Reviewer` (`server/src/db/seed.ts:341-385`). | The lab says "`security-reviewer` agent"; the product has a display name, not that slug. |
| `run_agent_on_pr` | `POST /pulls/:id/review` with `{ agentId?, all? }`, rate-limited to 10/min (`server/src/modules/reviews/routes.ts:27`); live progress on `GET /runs/:id/events` (SSE). | The route takes an internal PR **UUID**, not `repo` + PR number; the tool must resolve one and then wait for completion. |
| `get_findings` | `GET /pulls/:id/reviews`, `GET /pulls/:id/runs`. | A compact `{verdict, findings[]}` projection. |
| `get_conventions` | `GET /repos/:id/conventions` (L02). | Repo UUID resolution from a human repo reference. |
| `get_blast_radius` | `RepoIntel.getBlastRadius(repoId, changedFiles)` returns `changedSymbols`, `callers`, `impactedEndpoints`, optional `factsByFile`, and a `degraded` flag (`server/src/modules/repo-intel/types.ts:53-147`, `service.ts:220`). The indexer uses `@ast-grep/napi` and `dependency-cruiser` (`server/package.json`). | **No HTTP route** exposes it, and the [product boundary](../ai-context/01_PRODUCT_BOUNDARY.md) lists Blast Radius as "partial infrastructure, not an operational user feature". |
| UI | The `blast` i18n namespace is scaffolded in `client/messages/en/`. | Scaffolding is not proof of a feature (root `LEARNINGS.md`, 2026-09-17). |

## Decisions to make before coding

1. **Package home.** The repo is not a workspace and each package owns its
   lockfile. A new top-level package (for example `mcp/`, npm) needs its own
   `AGENTS.md`, CI workflow with a path filter, and a row in the root
   repository map; a module inside `server/` avoids that but couples the MCP
   process to the API's dependencies.
2. **Tool argument shape.** The two decks disagree: `(repoId, prNumber,
   agentName)` versus `(repo, pr, agent)`. Choose one flat shape, and decide
   whether `repo` is `owner/name`, a repo UUID, or both, and whether `agent` is
   an id or a name.
3. **SDK version.** The course says the 2026-07-28 specification is current and
   warns not to upgrade an existing pin without reason. There is no pin yet, so
   record the chosen `@modelcontextprotocol/sdk` version and why.
4. **Waiting for the run.** `run_agent_on_pr` must block until the run ends. Pick
   SSE versus polling `GET /pulls/:id/runs`, a timeout, and what is returned on
   timeout (run id plus "call `get_findings`").
5. **Blast Radius route.** Add a read route over `getBlastRadius` (and decide
   where `changedFiles` comes from — the stored PR diff), then measure the
   200 ms and zero-LLM-call targets on the seeded demo repo. Decide whether the
   homework includes a UI surface.
6. **Contracts.** Any new response shape goes into `server/src/vendor/shared/`
   first, then the client mirror, per root `AGENTS.md`.
7. **Security.** stdio only; API base URL and any credentials from config, never
   logged; PR content returned by tools is untrusted data. Run the
   `security-reviewer` subagent on the server and tool code.

## Acceptance evidence the lab expects

From the [exit checklist](../course-data/L04-mcp-servers-hybrid-patterns.md#15-check-yourself--the-exit-checklist):

- MCP Inspector lists all five tools with descriptions, and `list_agents`
  returns the configured agents.
- In Claude Code, "review PR #3 in the demo repo with the security reviewer —
  are there any critical findings?" produces the discovery chain
  `list_agents → run_agent_on_pr → get_findings`, and the answer quotes the
  findings.
- `/context` figures recorded for: baseline → +GitHub MCP → trimmed
  (`GITHUB_TOOLSETS="pull_requests,repos"`, `GITHUB_READ_ONLY=1`) → Tool Search →
  Tool Search on `devdigest-mcp`, with the trim-versus-Tool-Search difference
  explained.
- Homework: a Blast Radius response under 200 ms with zero LLM calls in the logs.

## Out of scope for L04

Resources and prompts (the course says add them only with a real scenario),
HTTP transport and OAuth, `list_repos` / `list_prs`, any publish or delete tool,
and the PR Brief card (L05).
