# DevDigest

Local-first AI pull-request review. DevDigest started as the **course starter
template**: a minimal-but-working tool that does one thing end to end — **import
a PR and run an agent review on it** — and every course lesson adds one feature
back (see [_What you build in the course_](#what-you-build-in-the-course)). This
fork has built L01, L02, the Intent half of L03, L04, and L05's Project Context
and PR Brief on top of the starter. The
[product boundary](docs/ai-context/01_PRODUCT_BOUNDARY.md) is the authority on
what is operational and what is only scaffolded.

Several standalone packages (no monorepo workspace — each has its own
`package.json` and lockfile; cross-package code is shared through tsconfig path
aliases, not published modules):

| Folder           | Package                     | What it is                                            | Port |
|------------------|-----------------------------|-------------------------------------------------------|------|
| `server/`        | `@devdigest/api`            | Fastify API + Drizzle/Postgres (pgvector)             | 3001 |
| `client/`        | `@devdigest/web`            | Next.js 15 web app (the studio)                       | 3000 |
| `reviewer-core/` | `@devdigest/reviewer-core`  | Pure review engine: diff → prompt → LLM → findings    | —    |
| `e2e/`           | `@devdigest/e2e`            | Deterministic browser e2e (agent-browser)             | —    |
| `mcp/`           | `@devdigest/mcp`            | `devdigest-mcp`: stdio MCP server over the HTTP API   | —    |
| `server/src/vendor/shared` | `@devdigest/shared` | Zod contracts shared across every package             | —    |

`repo-intel` (the codebase indexer that powers the **Indexed** badge and feeds
project context into reviews) lives inside the server at
[`server/src/modules/repo-intel`](server/src/modules/repo-intel). Only
**Postgres** runs in Docker; the API and web app run on the host via `pnpm dev`.

**Repository guide:** [agent and contributor rules](AGENTS.md) ·
[product identity, boundary and agent environment](docs/ai-context/) ·
[architecture overview](docs/architecture/00_ARCHITECTURE_OVERVIEW.md) ·
[testing strategy](TESTING.md) ·
[built-in agent prompts](docs/agent-prompts/README.md) ·
[plans and evaluations](docs/plans/).

## Architecture

```mermaid
flowchart LR
  subgraph Studio["Local studio (your machine)"]
    WEB["client/<br/>Next.js · :3000"]
    API["server/<br/>Fastify · :3001"]
    PG[("Postgres<br/>pgvector")]
    WEB -->|"REST /repos /pulls /agents /runs /skills /conventions /intent …"| API
    API --> PG
  end

  CLONE["git clone (add repo)"] --> INDEX["repo-intel<br/>index symbols + import graph<br/>→ repo map"]
  API --> CLONE
  INDEX -->|"repo map = review context"| ENGINE

  SKILLS["Skills<br/>(enabled per agent)"] -->|"untrusted review criteria"| ENGINE
  INTENT["PR intent<br/>(cached per PR)"] -->|"untrusted data"| ENGINE

  ENGINE["reviewer-core/<br/>diff + repo map → prompt → LLM<br/>→ structured findings → grounding gate"]
  LLM["LLM<br/>OpenRouter (seeded agents) · OpenAI · Anthropic"]
  API -->|"run review"| ENGINE
  AGENT["Claude Code<br/>(any MCP client)"] -->|"stdio"| MCP["mcp/<br/>devdigest-mcp"]
  MCP -->|"REST"| API
  ENGINE --> LLM

  SHARED["@devdigest/shared<br/>Zod contracts"]
  SHARED -.->|"one schema, every package"| WEB
  SHARED -.-> API
  SHARED -.-> ENGINE
```

The review flow end to end: **add a repo** → server clones it and `repo-intel`
indexes it (the **Indexed** badge) → **import PRs** from GitHub → **open a PR**,
which derives its intent once and caches it → **Review** → `reviewer-core`
assembles a prompt from the diff, the repo map, the agent's enabled Skills and
the PR intent, calls the LLM, validates every finding against the diff (the
**grounding gate** drops hallucinated line references), and persists structured
findings with a severity, a score, and the run's provider-reported cost.

All local: the only outbound calls are to GitHub (PR data, clones, inline
comments) and to the configured LLM provider. The seeded agents use OpenRouter;
OpenAI and Anthropic adapters are also wired. Embeddings are off by default
(`EMBEDDINGS_ENABLED=false`).

Each package has its own README with deeper diagrams:
[`client`](client/README.md) (UI route map) ·
[`server`](server/README.md) (API map) ·
[`reviewer-core`](reviewer-core/README.md) (review pipeline) ·
[`e2e`](e2e/README.md) ·
[`mcp`](mcp/README.md) (tools and configuration).

## What works today

Starter baseline:

- **Local launch** — one command brings up Postgres (Docker) + API + web.
- **Settings** — store OpenAI, Anthropic and OpenRouter API keys and a GitHub
  token (kept in `~/.devdigest/secrets.json`, never in the database or returned
  by the API), and choose models for system features under **Feature Models**.
- **Add repository** — paste a repo URL; the server clones and indexes it.
- **Import pull requests** — pull open PRs and their diff, commits and body.
- **View diff** — GitHub-like diff in the browser, with inline comments posted
  directly to GitHub.
- **Agents** — five built-in reviewers (General, Security, Performance, Test
  Quality, API Contract), all enabled and seeded on OpenRouter with
  `deepseek/deepseek-v4-flash`; create/edit your own (model + system prompt).
- **Run a review** — one agent, or **Run all** enabled agents (sequentially,
  with failure isolation); structured findings with severity and score, the
  grounding gate and repo-map context, live progress, run history and trace,
  and local accept/dismiss of findings.

Added in this fork:

- **L01** — provider-reported USD cost per run (shown in run history and on
  each run in PR detail), run-scoped severity filters, and per-agent findings
  previews in the PR list. The PR list's Cost column is a **total**: the sum
  of the provider-reported cost of every successful review run of that PR,
  shown as unknown (`—`) if any of those runs has no reported cost — see
  [PR-list summary](server/docs/pr-list-summary.md#3-score-cost-and-findings).
- **L02** — reusable review **Skills** (create, version, import, attach to
  agents) and the **Conventions Extractor**, which turns accepted house rules
  into a Skill.
- **L03** — the **PR Intent Layer**: purpose, scope, discrepancies and
  freshness on the PR Overview, passed to reviewers as untrusted data. Its
  effect on review quality is experimental — see
  [L03 intent evaluation](docs/plans/L03-intent-evaluation.md).
- **L04** — **`devdigest-mcp`**, a stdio MCP server that lets Claude Code list
  the agents, run a review, and read findings, conventions and the blast radius
  ([setup](mcp/README.md)); and **Blast Radius**, a PR's direct callers and
  affected endpoints from the repository index, with no LLM call. Blast Radius
  has an API route, an MCP tool and a card on the PR Overview tab.

Not operational: automatic reviews (reviews are started manually) and
publishing the AI review to GitHub as a review event. The
[product boundary](docs/ai-context/01_PRODUCT_BOUNDARY.md) lists every partial
and scaffolded capability.

HW2 skill-experiment tooling is opt-in and off by default; it runs only on a
disposable stack — see the
[operator guide](docs/plans/HW2-experiment-operator-guide.md).

## What you build in the course

These are intentionally **not** in the starter — each lesson adds one back. The
status column shows this fork's progress.

| Lesson | You build | Status in this fork |
|--------|-----------|---------------------|
| L01 | Run cost badge · severity filter on findings | Done |
| L02 | Skills in the product · Conventions extractor | Done |
| L03 | Intent layer · Smart Diff | Intent done · Smart Diff not built |
| L04 | `devdigest-mcp` server · Blast Radius (reads `repo-intel`) | Done (Blast Radius via API and MCP; its Overview card came with the PR Brief in L05) |
| L05 | Project Context Folder · Onboarding generator · PR Brief card | Project Context done ([evidence](docs/plans/L05-lab-evidence.md)) · PR Why + Risk Brief done ([spec](specs/07-pr-brief.md)) · Onboarding not built |
| L06 | Eval pipeline · Secret/Phantom gates · Plan Verifier · Export to CI | Not started |
| L07 | Multi-agent review · Run Trace / Live Log · Persistent memory · per-agent stats | Not started |
| L08 | Plugin export/import · Agent performance dashboard · weekly digest | Not started |

## Prerequisites

- **Node** ≥ 22 · **pnpm** ≥ 10 (`npm i -g pnpm`) · **Docker** (for Postgres)

## Quick start (from zero)

```sh
./scripts/dev.sh
```

This script:
1. starts Postgres (`docker compose up -d`) and waits until it's healthy,
2. creates `server/.env` and `client/.env` from `.env.example` if missing,
3. installs deps in `server/` and `client/` (pnpm) and `reviewer-core/`
   (`npm ci`), only when `node_modules` is absent — the API imports
   `reviewer-core` source at runtime,
4. applies DB migrations and seeds demo data,
5. launches the API (`:3001`) and the web app (`:3000`).

Open **http://localhost:3000**. Press **Ctrl-C** to stop the dev servers —
Postgres keeps running (`docker compose down` to stop it).

Flags: `--no-seed` · `--no-client` · `--db-only` · `--help`.

> Add your keys in `server/.env` (`OPENROUTER_API_KEY`, `OPENAI_API_KEY`,
> `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`) or via the Settings UI at runtime. The
> seeded agents need `OPENROUTER_API_KEY` to run a review. PR intent and the
> Conventions Extractor default to OpenAI models (`gpt-4.1` and `gpt-5.4`),
> so with `OPENAI_API_KEY` set they work as-is; with only an OpenRouter key,
> choose an OpenRouter model for each under **Settings → Feature Models**.

## Manual steps (what the script does)

```sh
docker compose up -d                                   # Postgres + pgvector

cd reviewer-core && npm ci && cd ..   # API imports this source at runtime

cd server && pnpm install
pnpm db:migrate          # apply migrations (NOT run automatically on boot)
pnpm db:seed             # idempotent demo data (optional)
pnpm dev                 # API on :3001

cd ../client && pnpm install && pnpm dev               # web on :3000
```

## Useful scripts

- `server/`: `dev` · `build` · `start` · `db:migrate` · `db:seed` · `db:generate` · `test` · `typecheck`
  (unit/integration split: `pnpm exec vitest run --exclude '**/*.it.test.ts'` / `pnpm exec vitest run .it.test`)
- `client/`: `dev` · `build` · `start` · `lint` · `test` · `typecheck`
- `reviewer-core/` (npm): `test` · `typecheck`
- `e2e/` (npm): `test` · `e2e:hermetic` · `typecheck`
- `mcp/` (npm): `build` · `start` · `test` · `typecheck`
- root: `./scripts/e2e.sh` (hermetic browser run) ·
  `node scripts/verify-agent-instructions.mjs` (agent instruction files)

## Testing & CI

One test suite per package, each gated by its own GitHub Actions workflow with a
path filter — full strategy in **[`TESTING.md`](TESTING.md)**.

| Suite | Workflow | Needs Docker |
|-------|----------|--------------|
| client (lint + vitest + jsdom) | `client.yml` | no |
| server unit (hermetic) | `server-unit.yml` | no |
| server integration (real Postgres) | `server-integration.yml` | yes |
| reviewer-core (engine) | `reviewer-core.yml` | no |
| web e2e (agent-browser, real stack) | `e2e-web.yml` | yes |
| mcp (unit + built server over stdio) | `mcp.yml` | no |
| agent instruction files | `agent-instructions.yml` | no |

Server tests split by filename: `*.it.test.ts` are DB-backed (testcontainers
Postgres); everything else is hermetic. The browser e2e flows live in
[`e2e/`](e2e/README.md) and run deterministically (no LLM). To run them
locally, install the prerequisites once — the runner installs `server/`,
`client/` and `reviewer-core/` dependencies but not `e2e/`'s, and the flows
drive the `agent-browser` CLI:

```sh
npm i -g agent-browser@0.45.1 && agent-browser install   # CLI + Chrome for Testing
cd e2e && npm install
```

Then run `npm run e2e:hermetic` in `e2e/` (or `./scripts/e2e.sh` from the
root). It starts an isolated, freshly seeded stack on alternate ports with a
throwaway Postgres, so it never touches your dev database and can run next to
a dev stack. Details: [e2e/README.md](e2e/README.md#run-locally).

## Troubleshooting

- **`relation ... does not exist` / API errors on first run** — migrations weren't
  applied. The server does **not** migrate on boot: run `cd server && pnpm db:migrate`.
- **API crashes at boot with `ERR_MODULE_NOT_FOUND`, or `server` typecheck fails
  with `TS2322` in `src/adapters/llm/` on a fresh worktree** — `reviewer-core`
  dependencies are missing: run `cd reviewer-core && npm ci`.
- **Port 5432 already in use** — another Postgres is running. Stop it, or change the
  host port in `docker-compose.yml`.
- **Can't reach Postgres from another machine or the WSL IP** — by design: it is
  published on `127.0.0.1` only. In WSL2, Windows tools still reach it at
  `localhost:5432` through WSL's localhost forwarding.
- **`vector` type errors** — the pgvector extension is enabled by migration `0000`;
  make sure migrations ran against the Dockerized DB, not a different one.
- **Where clones go** — `DEVDIGEST_CLONE_DIR` (`./clones` in `.env.example`)
  resolves against the server's working directory, so clones normally land in
  `server/clones/`; unset, they go to `~/.devdigest/workspace`. Treat them as
  runtime data, never as source.
- **Reset everything** — `docker compose down -v` drops the `devdigest_pgdata`
  volume, and with it **every imported repo and review**; then re-run
  `./scripts/dev.sh`. It is a deliberate full reset, not a troubleshooting
  step — for e2e use the hermetic runner instead.
