# Testing & CI strategy

DevDigest is five independent packages (no workspace), so testing is organised
as **one suite per package** (two for `server/`), each with its own CI workflow, runner, and path
filter. A package's suite runs only when that package (or a package it depends
on at type-check time) changes.

## Philosophy — typological, not exhaustive

We do **not** chase line coverage. Each suite covers the *kinds* of things that
can break in that layer — one happy path plus the edge that actually matters per
workflow — and deliberately skips the rest. Concretely:

- **Test behaviour at the seams**, not implementation details. Routes, adapters,
  contracts, the review pipeline, the rendered component.
- **Mock the outside world.** LLMs, GitHub, and git are stubbed via
  `server/src/adapters/mocks.ts` so unit tests are hermetic and key-free.
- **One real integration per data-backed workflow**, against a real Postgres —
  not a mock DB — because the bugs there live in SQL, migrations, and wiring.
  That Postgres is always a disposable, marked container. Server tests never
  read `server/.env` or the developer's key files. In a test run, `buildApp`
  accepts only the closed test URL or a marked testcontainers database
  (`server/test/setup/isolate-database.ts`, `server/src/db/disposable.ts`).
- **A few end-to-end browser flows** over the *main* user journeys, on seeded
  data, with no LLM in the loop.

If a test wouldn't catch a class of regression we care about, we don't write it.

## Suite map

| Suite | Package | Kind | Runner | Workflow | Docker? |
|-------|---------|------|--------|----------|---------|
| client | `client/` | component / unit (jsdom) | vitest | `client.yml` | no |
| server-unit | `server/` | unit (hermetic) | vitest | `server-unit.yml` | no |
| server-integration | `server/` | integration (real Postgres) | vitest | `server-integration.yml` | **yes** |
| reviewer-core | `reviewer-core/` | unit (engine) | vitest | `reviewer-core.yml` | no |
| e2e web | `e2e/` | browser e2e (deterministic) | agent-browser + `run.ts` | `e2e-web.yml` | yes (stack) |
| mcp | `mcp/` | unit (hermetic) + built-file stdio check | vitest | `mcp.yml` | no |

## What each suite covers

**client** — components render and react to interaction (React Testing Library
+ jsdom). `fetch` is mocked; no API, DB, or browser. Covers the PR-review
surface (list, diff, findings, run controls) and the agent editor.

**server-unit** — the DB-free majority: adapters, prompt assembly, grounding,
repo-intel ranking & indexing, pricing, route smoke. The `typecheck` job also
runs on Windows, which doubles as the `@ast-grep/napi` prebuilt gate (install
fails there if the win32 prebuilt is missing).

**server-integration** — the `*.it.test.ts` files. Each starts a real Postgres
(pgvector) via testcontainers, builds the Fastify app, migrates + seeds, and
drives routes end-to-end: reviews + run lifecycle (incl. grounding), agents CRUD,
repo-intel symbol clamping, pulls comments, settings models. `routes-smoke.it.test.ts`
gives every route no other test calls one happy path plus its workspace-scoping
edge. They self-skip when Docker is unavailable.

**reviewer-core** — the pure engine: `toReview` selection, prompt construction,
and a `run` with a stubbed model → grounded findings. No DB / GitHub / FS.

**mcp** — `devdigest-mcp` with `fetch` faked: argument resolution, run
polling (success, failure, timeout, cancellation, 429), the single `POST`
rule, every `get_findings` state, finding caps, both kinds of 404, and the
loopback guard. One test drives the five tools through the SDK client; another
builds `dist/index.js`, starts it from `/`, and checks that stdout carries only
protocol frames. No API, DB, or key.

**e2e web** — see `e2e/README.md`. Deterministic agent-browser flows over the
main journeys (boot → PR list → PR detail; agents; Project Context) against a
real seeded stack. No `chat`, no model key. The Project Context flow reads a
fixture clone built by `scripts/e2e-fixture-clone.sh`, and is the one flow that
writes (to the disposable database). The same job runs `mcp/scripts/smoke-live.mjs` once the
API is up: the built `devdigest-mcp` against the seeded API, cross-checking
`get_findings` with the API's own answer, so contract drift that the faked-`fetch`
unit tests cannot see fails CI. It starts no review and calls no LLM.

## Running locally

```sh
# per package
cd client        && pnpm test           # + pnpm typecheck, pnpm lint
cd reviewer-core && npm test
cd mcp           && npm ci && npm test   # + npm run typecheck, npm run build
cd mcp           && npm run build && node scripts/smoke-live.mjs   # needs a seeded API on :3001

# server — the unit/integration split (see note below)
cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'   # unit, no Docker
cd server && pnpm exec vitest run .it.test                      # integration, needs Docker
cd server && pnpm test                                          # both

# browser e2e (needs the full stack + agent-browser CLI)
./scripts/dev.sh
npm i -g agent-browser@0.45.1 && agent-browser install
cd e2e && npm install && npm test
```

## Measuring coverage

No package commits a coverage provider, on purpose (see Philosophy). To look for
untested *kinds* of behaviour, install `@vitest/coverage-v8` at the package's
vitest version without saving it (`npm i --no-save`, or `pnpm add -D` and revert
the manifest), then run `vitest run --coverage.enabled --coverage.include='src/**'`.
Line figures are a pointer, not a target: map registered routes to the URLs the
tests inject to find untested behaviour. The last review is
[docs/testing/2026-12-23-coverage-review.md](docs/testing/2026-12-23-coverage-review.md).

## Conventions

- **Integration tests end in `*.it.test.ts`.** The unit lane excludes that glob
  (`vitest run --exclude '**/*.it.test.ts'`); the integration lane selects only
  it (`vitest run .it.test`). A DB-backed test that imports `test/helpers/pg.ts`
  must use the `.it.test.ts` suffix.
- **The split has no package script.** The committed `server/package.json`
  defines only `test`, so CI and local runs both call
  `pnpm exec vitest run …` as shown above; there is no `test:unit` or
  `test:integration`.
- **Hermetic by default.** Reach for `src/adapters/mocks.ts` (MockLLMProvider,
  MockGitClient) rather than real network/keys.
- **E2E specs are deterministic batch JSON** (`e2e/specs/*.flow.json`) using
  only `--url` / `--text` / `find` locators — never the AI `chat` command.
- **CI is path-filtered per package.** Cross-package source aliases are encoded
  in each workflow's `paths:` (e.g. `reviewer-core/**` triggers `server-unit`
  because the server type-checks against `../reviewer-core/src`).
- **Agent instructions are checked on every change.**
  `agent-instructions.yml` runs `node scripts/verify-agent-instructions.mjs`
  without a path filter or dependencies: the six canonical project/package `AGENTS.md` files are regular files, an
  explicit hierarchy, resolvable links, a `CLAUDE.md` symlink beside each that
  points to it, and no other shadowing `CLAUDE`-style file.
  It is a repository check, not a test suite. The same job runs the fixture
  tests of the pr-self-review router and of the SDD scripts
  `scripts/check-changed-paths.mjs` (write boundary) and
  `scripts/retro-usage.mjs` (retro metrics).
- **`server/clones/**` is runtime data** (git-ignored) and never collected by
  any suite.
