# devdigest-mcp

A stdio [MCP](https://modelcontextprotocol.io) server that lets an agent in
Claude Code (or any MCP client) use DevDigest: list the review agents, run one
on a pull request, read its findings and the repository's conventions. It talks
to a running DevDigest API over HTTP and holds no secret.

Behaviour and acceptance: [spec 04](../specs/04-devdigest-mcp.md).

## Tools

| Tool | Does | Cost |
| --- | --- | --- |
| `list_agents()` | Every agent: `{id, name, slug, model, enabled}` | free |
| `run_agent_on_pr(repo, pr, agent, timeout_sec?)` | Starts one review (or attaches to a running one), waits, returns verdict, score and up to 20 short findings | **one LLM run** |
| `get_findings(repo, pr, run_id?, agent?)` | Full findings of a run, or of the newest review | free |
| `get_conventions(repo)` | Up to 30 conventions, accepted first | free |
| `get_blast_radius(repo, pr)` | What a PR may break, from the code index: changed symbols, up to 50 direct callers, endpoints, unindexed files, real totals ([spec 05](../specs/05-blast-radius.md)) | free, no LLM |

`repo` is `owner/name` or a repo id, `pr` the GitHub number, `agent` a slug
(`security-reviewer`), exact name or id.

## Run it

```sh
./scripts/dev.sh                # the DevDigest API on :3001
cd mcp && npm ci && npm run build
npx @modelcontextprotocol/inspector node mcp/dist/index.js   # optional: browse the tools
```

Measure Blast Radius latency on a running stack (20 paced calls each to the
route and the tool; fails on a degraded answer, zero callers, or p95 ≥ 200 ms):

```sh
node mcp/scripts/measure-blast-radius.mjs --repo owner/name --pr 4
```

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | DevDigest API base URL |
| `DEVDIGEST_MCP_ALLOW_REMOTE` | unset | `1` allows a non-loopback API host |

Logs are JSON lines on stderr. stdout carries only MCP frames.

## Use it from Claude Code

The repository's [`.mcp.json`](../.mcp.json) registers `devdigest-mcp` for this
project. `dist/` is not in Git, so build it first:

```sh
cd mcp && npm ci && npm run build
```

Then start `claude` in the repository and approve `devdigest-mcp` once
(`claude mcp list` shows "Pending approval" until then). Ask, for example:
"review PR #3 in SREDevOpsNL/aaen-dev-digest with the security-reviewer agent,
are there any critical findings?" Name the repository as `owner/name`: no tool
lists repositories, so "the demo repo" makes Claude search for the name first.

`.mcp.json` holds only `devdigest-mcp`. Add other servers, such as GitHub's MCP
server, in local or user scope (`claude mcp add --scope local|user`), with
their tokens from the environment, never in this file.

The MCP Inspector needs Node 24 or newer.

## Layout

| Path | What |
| --- | --- |
| `src/index.ts` | Entry: config, server, stdio transport |
| `src/server.ts` | Registers the five tools |
| `src/api.ts` | HTTP client: per-request timeout, error classes, contract parsing |
| `src/resolve.ts` | `owner/name`, PR number and agent slug → DevDigest ids |
| `src/format.ts` | Severity sort, caps and truncation |
| `src/tools/` | One file per tool |
| `scripts/build.mjs` | esbuild bundle to `dist/index.js` |
| `scripts/measure-blast-radius.mjs` | Blast Radius latency check on a running stack |
| `scripts/smoke-live.mjs` | Live smoke of the built server against a seeded API (run in the e2e lane) |
