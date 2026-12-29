# `@devdigest/e2e` — browser end-to-end suite

Deterministic UI flows for the web app, driven by
[Vercel **agent-browser**](https://github.com/vercel-labs/agent-browser) — a
native (Rust + CDP) browser-automation CLI. **No Playwright, no LLM, no API key.**

agent-browser is a CLI, not a test framework, so this package adds a thin
convention: each flow is a JSON list of agent-browser commands, run in order
against one shared browser session by `run.ts`.

## How a flow works

A spec lives in `specs/NN-name.flow.json`:

```jsonc
{
  "name": "App boots and lands on the seeded repo's PR list",
  "steps": [
    { "cmd": ["open", "{BASE}/"],            "label": "load the app root" },
    { "cmd": ["wait", "--url", "/pulls"],    "label": "root redirects to PRs" },
    { "cmd": ["wait", "--text", "#482"],     "label": "seeded PR row visible" }
  ]
}
```

- `{BASE}` is replaced with `E2E_BASE_URL` (default `http://localhost:3000`).
- Each `cmd` is passed verbatim to `agent-browser`. A non-zero exit fails the
  step and the flow — so `wait --text` / `wait --url` **are** the assertions
  (they time out and exit non-zero if the condition never holds).
- Optional `"assert": { "stdoutIncludes": "…" }` adds a substring check on the
  command's stdout.
- Locators are deterministic only (`--url`, `--text`, `find role|text|label`).
  We never use the AI `chat` command, so runs are stable and key-free.

Flows target **seeded data** (the demo repo `acme/payments-api`, PR #482, the
seeded agents), and nothing triggers a model call. They are read-only except flow
`15`, which writes one attachment to the disposable database and removes it.

> **Precondition: a freshly-seeded DB.** Flow `02` follows the home redirect to
> the *first* repo, so it assumes the seeded demo repo is the only one. CI
> guarantees this — `e2e-web.yml` brings up an empty Postgres and seeds it.
> Your local dev DB usually has other imported repos, so running `npm test`
> straight against it makes flows 02/04/05/07a/09/10/15/16 land on the wrong repo and fail.
> **Use the hermetic runner below** — it spins up its own isolated, freshly-seeded
> stack and leaves your dev DB untouched.
>
> ⚠️ **Never `docker compose down -v` to "reset" your dev DB** — `-v` deletes the
> `devdigest_pgdata` volume along with every real repo and review you've imported.

## Run locally

```sh
# 1. install the agent-browser CLI once (downloads Chrome for Testing)
npm i -g agent-browser@0.45.1 && agent-browser install
```

### Hermetic (recommended)

```sh
# Boots an isolated, freshly-seeded stack on alternate ports
# (Postgres :5433, API :3101, web :3100), runs the flows, then tears it all
# down. Safe to run while your normal dev stack is up — it never touches your
# dev DB or the devdigest_pgdata volume.
./scripts/e2e.sh
# or: cd e2e && npm install && npm run e2e:hermetic
```

The isolated Postgres is ephemeral (no persistent volume), so it's empty every
run and the seeded demo repo `acme/payments-api` is the only one — which is
exactly what flows 02/04/05/07a/09/10/15/16 need. The script also builds the fixture
clone that flow `15` reads, in a temporary `DEVDIGEST_CLONE_DIR` that it removes
afterwards.

The isolation covers the database, the ports and the clone directory, not your
credentials: the API still reads `server/.env`, `~/.devdigest/secrets.json` and your
shell environment, so page loads can call GitHub, and the agent editor lists LLM
provider models, with your keys. No model is called.

The web app runs under `next dev`. `E2E_WEB_PRODUCTION=1` runs the flows on a
production build (`next build`, then `next start`) instead, as CI does:

```sh
E2E_WEB_PRODUCTION=1 ./scripts/e2e.sh
```

The build writes `client/.next`, which `next dev` also uses, so do not build
while a dev server runs from the same checkout.

### Against your own running stack

Only safe if your dev DB contains *only* the seeded repo (see precondition
above). Otherwise prefer the hermetic runner. Flow `15` also needs
[the fixture clone](docs/seed-and-flows.md#the-fixture-clone) in your API's
`DEVDIGEST_CLONE_DIR`, and it writes to that database.

```sh
./scripts/dev.sh          # Postgres + API :3001 + web :3000 (seeded)
cd e2e && npm install && npm test
```

Env knobs:

- Runner: `E2E_BASE_URL`, `AGENT_BROWSER_BIN` (default `agent-browser`),
  `E2E_STEP_TIMEOUT` (ms, default 60000).
- Hermetic stack (`scripts/e2e.sh`): `E2E_PG_PORT` (5433), `E2E_API_PORT` (3101),
  `E2E_WEB_PORT` (3100), `E2E_PG_CONTAINER` (`devdigest-e2e-postgres`),
  `E2E_PG_IMAGE` (`pgvector/pgvector:pg16`), `E2E_WEB_PRODUCTION` (unset).

Failure screenshots are written to `e2e/test-results/` (git-ignored; uploaded as
a CI artifact by `.github/workflows/e2e-web.yml`).

## Coverage (typological, not exhaustive)

| Spec | Flow |
|------|------|
| `01-app-boot` | root → redirect to first repo's PR list → seeded PR #482 |
| `02-repo-pulls-detail` | PR list → open PR #482 → review detail route |
| `03-agents` | agents list renders the seeded reviewer agents |
| `04-pr-findings` | PR #482 → Agent runs tab → seeded run verdict + findings; expand → FindingCard |
| `05-pr-diff` | PR #482 → Files changed tab → seeded file renders in the diff viewer |
| `06-onboarding` | `/onboarding` → add-repository form renders (no submit) |
| `07-settings` | `/settings/api-keys` + `/settings/models` → section titles render |
| `07a-findings-preview-scroll` | PR #482 → Agent runs tab → Timeline severity counters (runs/reviews GETs stubbed in the page) → preview stays open through a scrollbar drag, an in-place list scroll, and keyboard PageDown; closes on pointer leave, Tab-out, and page scroll |
| `08-skills` | `/skills` → seeded Test Quality skills render; Agents list shows Test Quality Reviewer |
| `09-conventions` | repo shell → Conventions page → empty state, Run Scan enabled, ReScan disabled, no Create skill |
| `10-pr-intent` | PR #482 → Overview → cached Intent card (claim, supported point, scope, confidence, model) without generation |
| `11-skills-lab` | SKILLS LAB sidebar section → skill card side preview → Open details → Versioning tab → Add menu → Create dialog (not submitted) → skill and agent delete confirmations dismissed with Cancel and X |
| `12-agent-skills` | Agent Skills tab: a link toggle and category label on every skill; only linked, enabled skills are draggable; arrows remain (nothing is reordered) |
| `13-api-contract` | API Contract Reviewer with its three seeded skills in order (3 / 4), the skills on the Skills page without `deprecation-policy` (import-only), and fixture PRs #501 / #502 in the PR list (nothing is linked, imported or reviewed). Needs the opt-in experiment-fixture seed, which the hermetic runner and CI enable in their disposable `devdigest_e2e` database |
| `14-agent-skill-count` | Agents page and the agent editor's agent list: every seeded agent card shows its linked-skill count from `GET /agents` (Test Quality Reviewer 4, API Contract Reviewer 3, others 0) |
| `15-project-context` | sidebar → Project Context → the fixture clone's two documents, token counts and footer → attach one to General Reviewer → "Used by" popover → the agent's Context tab → remove it again |
| `16-pr-brief` | PR #482 → the seeded demo PR Brief, not stale → Review focus item opens `src/api/users.ts` line 48 → Back → reload; agent-browser's request log shows no write request |
