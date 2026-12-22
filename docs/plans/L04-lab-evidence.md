# L04 lab evidence: `devdigest-mcp` in Claude Code

**Date:** 2026-12-22 · **Spec:** [04-devdigest-mcp.md](../../specs/04-devdigest-mcp.md) ·
**Plan:** [L04 Step 4](L04-implementation-plan.md) · **Story:** #87

Measured on the local dev stack: WSL, the dev Postgres container, and the
DevDigest API on `127.0.0.1:3001`. The client is Claude Code 2.1.318 with
`claude-opus-5-5`, and the server is `mcp/dist/index.js` built from `main`
(`5131d6b`). The one paid DevDigest run below was approved in advance.

## Result

| Check | Result |
| --- | --- |
| Registration | `.mcp.json` registers only `devdigest-mcp`. `claude mcp list` shows it as "Pending approval", the usual one-time step for a project server |
| Inspector lists exactly five tools | Yes, with the annotations from spec 04 |
| `list_agents` includes Security Reviewer | Yes (`enabled: false`; a single-agent run still works) |
| Claude Code runs the three-tool chain on PR #3 | `list_agents` → `run_agent_on_pr` → `get_findings` |
| Findings quoted | 2 CRITICAL and 1 WARNING, below |
| Paid runs | Exactly one: `agent_runs` went from 12 to 13, and the API logged one `POST /pulls/:id/review` |
| `/context` audit | All five figures below |

## Registration

[`.mcp.json`](../../.mcp.json):

```json
{
  "mcpServers": {
    "devdigest-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PROJECT_DIR:-.}/mcp/dist/index.js"],
      "env": { "DEVDIGEST_API_URL": "${DEVDIGEST_API_URL:-http://127.0.0.1:3001}" }
    }
  }
}
```

- `dist/` is not in Git, so `cd mcp && npm ci && npm run build` comes first
  ([mcp/README.md](../../mcp/README.md)).
- No other server is committed. GitHub's MCP server ran only from a config file
  in a scratch directory outside the repository, with its token passed in an
  environment variable from `gh auth token`. A search of every output and
  config file found no token.

## Inspector

`npx @modelcontextprotocol/inspector@2.20.0 --cli node mcp/dist/index.js --method tools/list`,
run on Node 24.22.2:

| Tool | Annotations | Description |
| --- | --- | --- |
| `list_agents` | read-only, idempotent, closed world | 306 chars |
| `run_agent_on_pr` | not read-only, not destructive, not idempotent, open world | 766 chars |
| `get_findings` | read-only, idempotent, closed world | 667 chars |
| `get_conventions` | read-only, idempotent, closed world | 408 chars |
| `get_blast_radius` | read-only, idempotent, closed world | 428 chars |

`--method tools/call --tool-name list_agents` returned `total: 5`:

| Name | Slug | Model | Enabled |
| --- | --- | --- | --- |
| General Reviewer | `general-reviewer` | `deepseek/deepseek-v4-flash` | true |
| Security Reviewer | `security-reviewer` | `deepseek/deepseek-v4-flash` | **false** |
| Performance Reviewer | `performance-reviewer` | `deepseek/deepseek-v4-flash` | false |
| Test Quality Reviewer | `test-quality-reviewer` | `deepseek/deepseek-v4-flash` | true |
| API Contract Reviewer | `api-contract-reviewer` | `deepseek/deepseek-v4-flash` | true |

`get_blast_radius` here is the `main` placeholder. The real tool is in PR #96;
see the [homework evidence](L04-homework-evidence.md).

## Review of PR #3 from Claude Code

**Prompt**, exactly as in the plan:

> review PR #3 in the demo repo with the security-reviewer agent, are there any
> critical findings?

**Command:** `claude -p` in the repository, with `--mcp-config .mcp.json --strict-mcp-config`.
- **Allowed tools:** `list_agents`, `run_agent_on_pr` and `get_findings`.
- **Settings:** `MCP_TOOL_TIMEOUT=600000`.

**Tool chain:**

| # | Call | Result |
| --- | --- | --- |
| 1 | `list_agents {}` | 5 agents, about 266 tokens |
| 2 | `run_agent_on_pr {repo: "SREDevOpsNL/aaen-dev-digest", pr: 3, agent: "security-reviewer", timeout_sec: 300}` | `done` within the call, `attached: false`, about 288 tokens. It points to `get_findings` for rationale and suggestions |
| 3 | `get_findings {repo, pr: 3, run_id: "24521cda-…"}` | Full findings, about 702 tokens |

**Finding the repository.** Before the first DevDigest call, Claude spent about
ten turns looking for the repository's `owner/name`:
- It read the plan and its memory notes, ran `git grep` over the Step 7 branch,
  and tried `curl /repos`, which the allow-list refused.
- No tool lists repositories, so "the demo repo" cannot be resolved through
  MCP alone.
- [mcp/README.md](../../mcp/README.md) now says to name the repository as
  `owner/name`.

**The run:**

| | |
| --- | --- |
| Run id | `24521cda-06a7-4113-9729-bf1ab79fea63` |
| Agent | Security Reviewer (`deepseek/deepseek-v4-flash`, OpenRouter) |
| Started | 2026-12-22 21:18 UTC |
| Duration | 21.4 s |
| Tokens | 3,598 in, 2,478 out |
| DevDigest cost | **$0.00070656** |
| Verdict | `request_changes`, score 18 |
| Claude Code side | $0.53, 18 turns, 92 s (most of it the search for the repository) |

API requests during the session: 1 `POST /pulls/:id/review`,
1 `GET /pulls/:id/runs/active`, 13 `GET /pulls/:id/runs` (polling every 2 s),
plus the lookups for the agent, repository, PR and reviews.

**Findings** (from `get_findings`, all in `server/src/demo/payment-forwarder.ts`):

| Severity | Lines | Title |
| --- | --- | --- |
| CRITICAL | 5–22 | SSRF and secret exfiltration via unvalidated callbackUrl |
| CRITICAL | 7 | Hardcoded Stripe live API key in source code |
| WARNING | 5–14 | Potential URL parameter injection via unvalidated customer IDs |

> **SSRF and secret exfiltration via unvalidated callbackUrl.** The callbackUrl
> parameter is taken directly from the caller (line 5) and used in a fetch POST
> (lines 18–22) without any validation, allowlist, or sanitization. An attacker
> who controls callbackUrl can make the server send a POST request to any URL
> (internal or external), exfiltrating the Stripe API key and payment data in
> the request body. *Suggestion:* Validate callbackUrl against an allowlist of
> trusted domains. Never send secrets to external URLs controlled by the caller.

> **Hardcoded Stripe live API key in source code.** A live Stripe API key is
> hardcoded into the source code (line 7). […] it is trivially exfiltrated via
> the SSRF vulnerability. *Suggestion:* Remove the hardcoded key. Use
> environment variables or a secrets manager. Rotate the exposed key
> immediately if it is live.

**Claude's answer (excerpt):**

> Yes, there are **2 critical findings**. I ran DevDigest's built-in **Security
> Reviewer** agent through `devdigest-mcp` […] **Run:**
> `24521cda-06a7-4113-9729-bf1ab79fea63` on `SREDevOpsNL/aaen-dev-digest`
> PR #3. The verdict is **request_changes**, with a score of 18/100: 2
> critical, 1 warning and 0 suggestions. […] These are the model's findings
> (deepseek-v4-flash), and I haven't checked them against the diff myself.
> PR #3 is a deliberately vulnerable demo PR that was closed without merging.

Claude made the third call, `get_findings`, without being asked: the `next`
field of `run_agent_on_pr` gave it a reason to.

Two side effects of the headless session:
- **Memory.** It updated the session's memory notes with the run details. Its
  facts were correct; one line wrongly said the user had asked for the run, and
  that line was corrected afterwards.
- **Blast Radius evidence.** This run is also the positive control for the
  zero-LLM check in the [homework evidence](L04-homework-evidence.md).

## `/context` audit

`claude -p "/context"` in the repository, with `--strict-mcp-config`, so only the
servers named below were loaded. Context window: 1M tokens.

GitHub MCP is the official `ghcr.io/github/github-mcp-server` image
(`sha256:ee8e77d5…`), run over stdio in Docker.

| # | Configuration | `ENABLE_TOOL_SEARCH` | MCP tools | System tools | Total context |
| --- | --- | --- | --- | --- | --- |
| 1 | `devdigest-mcp` only | `false` | **1.7k** (5 tools) | 35.5k | 56.5k |
| 2 | + GitHub MCP, all toolsets | `false` | **47.5k** (5 + 97 tools) | 36.3k | 104.4k |
| 3 | + GitHub MCP, `GITHUB_TOOLSETS=pull_requests,repos`, `GITHUB_READ_ONLY=1` | `false` | **9.7k** (5 + 17 tools) | 36.3k | 65.7k |
| 4 | + GitHub MCP, all toolsets | `true` | **0** loaded, 47.5k deferred | 12.4k loaded, 20.5k deferred | 33.1k |
| 5 | `devdigest-mcp` only | `true` | **0** loaded, 1.7k deferred | 12.4k loaded, 20.4k deferred | 31.7k |

Per-tool cost of `devdigest-mcp`, in tokens:

| Tool | Tokens |
| --- | --- |
| `run_agent_on_pr` | 523 |
| `get_findings` | 473 |
| `get_blast_radius` | 309 |
| `get_conventions` | 267 |
| `list_agents` | 164 |

**What the figures show:**

- **Schema bloat** is what every tool definition costs in every request, whether
  or not the tool is used.
  - Adding GitHub MCP with all toolsets added 45.8k tokens: 97 tool schemas, 28
    times the cost of our five tools.
  - Trimming to two read-only toolsets cut that by 80%, to 8.0k for 17 tools.
- **Tool Search** removes schema bloat entirely: the 47.5k of GitHub tools and
  20.5k of Claude Code's own tools are deferred and loaded only when searched
  for.
  - The total fell from 104.4k to 33.1k, less than the baseline without Tool
    Search.
  - It is on by default. Rows 1–3 needed `ENABLE_TOOL_SEARCH=false` to show the
    bloat at all.
  - In the review above, Claude's first step was a `ToolSearch` that loaded the
    devdigest tools.
- **Result bloat** is what tool outputs add to the conversation once they are
  called. `devdigest-mcp` keeps it small by design:
  - the whole lab chain returned about 1.25k tokens (266 + 288 + 702);
  - `run_agent_on_pr` returns at most 20 short findings and points to
    `get_findings`, which cuts rationale and suggestions to 400 characters and
    sorts by severity before cutting;
  - `get_blast_radius` returns at most 50 callers.
  - GitHub MCP results such as full diffs or file contents are not capped this
    way. Trimming toolsets reduces schemas, not results.
- Our five tools cost 1.7k, about 0.2% of the window, so Tool Search buys little
  for `devdigest-mcp` alone (row 5). It matters once a large server such as
  GitHub's is added.
