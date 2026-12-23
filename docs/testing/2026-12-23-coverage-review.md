# Coverage review, 2026-12-23

**Baseline:** `main` at `9a5b167` (L04 complete) · **Strategy:** [TESTING.md](../../TESTING.md)

The repository does not chase line coverage. This review used line coverage
only as a pointer. The main method was mapping **every registered API route**
to the URLs the test suites inject.

## Line coverage (v8, `src/**`)

| Package | Lines | Branches | Functions | Note |
| --- | --- | --- | --- | --- |
| server (unit + DB-backed) | 80.2% → **81.6%** | 84.6% | 75.9% | Before → after this change |
| reviewer-core | 91.3% | 82.8% | 92.2% | |
| mcp | 92.5% | 92.1% | 93.5% | `src/index.ts` shows 0% only because the stdio test runs it in a child process |
| client | 52.8% | 71.8% | 53.6% | Pages and data hooks are covered by the e2e browser flows, not by component tests |

**Where the server misses lines, and why:**

- **Expected.** Adapters to real outside services are stubbed in every suite by
  design: `github/octokit.ts` (1%), `git/simple-git.ts` (17%),
  `codeindex/ripgrep.ts` (13%), the OpenAI and Anthropic SDK adapters (about
  50%), and the HW2 experiment CLI (44%).
- **Dead code.** These files are never imported:
  - `platform/model-router.ts` (51 lines)
  - `platform/trace-builder.ts` (24)
  - `platform/prompts.ts` (18)

  They should be deleted rather than tested.

## Routes

63 routes are registered. Before this change, 12 of them were never called by
any test:

| Route | What it does | Now tested by |
| --- | --- | --- |
| `GET /health/ready` | Readiness: 200 with the database, 503 without | `routes-smoke.it.test.ts` (200); `routes-smoke.test.ts` (503, no DB) |
| `GET /workspace` | The workspace and its repos | Lists only this workspace's repos |
| `GET /pulls/:id/runs/active` | Running runs; `run_agent_on_pr` attaches to them instead of paying for a second run | Lists only `running` runs of this workspace |
| `DELETE /runs/:id` | Removes a run from the history | Owned run removed; a foreign run is left in place (`ok: false`) |
| `POST /repos/:id/refresh` | Queues a re-clone | Clone job queued; a foreign repo gets a 404 |
| `DELETE /repos/:id` | Removes a repo | Removed; a foreign repo gets a 404 and is kept |
| `GET /repos/:id/index-state` | Index state of a repo | Owned repo read; a foreign or unknown repo gets a 404 (**fixed**, below) |
| `POST /repos/:id/resync` | Queues a fetch and incremental reindex | 202 for an owned repo; a foreign repo gets a 404 and nothing is queued (**fixed**) |
| `GET /repos/:id/conventions` | Convention candidates of a repo | Listed; a foreign repo gets a 404 |
| `GET /skills/:id/agents` | Agents linked to a skill | Listed; an unknown skill gets a 404 |
| `GET /agents/:id/models` | Models of an agent's provider | Listed; an unknown agent gets a 404 |
| `GET /providers/:id/models` | Models of a provider | Listed; an unknown provider gets a 422 |

Route files after the change:

| File | Lines covered |
| --- | --- |
| `repo-intel/routes.ts` | 50% → 95% |
| `workspace/routes.ts` | 27% → 100% |
| `repos/routes.ts` | 80% → 100% |
| `reviews/repository/run.repo.ts` | 77% → 100% |

### Bug found: repo-intel routes ignored the workspace

`GET /repos/:id/index-state` and `POST /repos/:id/resync` resolved the caller's
workspace but never checked that the repo belonged to it. Both passed the raw
id to the repo-intel facade, which does not check tenancy.
- Any workspace could read another workspace's index state (its SHA and status).
- Any workspace could queue a fetch and reindex of another workspace's clone.
- An unknown id got a made-up "degraded" state instead of a 404.

Today there is only one local workspace, so this was not exploitable yet. Every
other repo route already returns 404 for a foreign repo. Both routes now check
ownership first. With the check reverted, both smoke tests fail.

## The new L04 tools against the real API

The `mcp` unit tests fake `fetch`. Nothing in CI proved that the five tools
still parse what the real API returns: until now that was checked only by hand,
in the L04 evidence runs.

`mcp/scripts/smoke-live.mjs` now runs in the e2e lane once the seeded API is
up. It starts the built `dist/index.js` over stdio and checks:
- exactly five tools;
- `list_agents` returns the seed, including Security Reviewer;
- `get_findings` agrees with the API's own answer for the newest review, in
  finding count and most severe finding first;
- `get_conventions` answers;
- `get_blast_radius` answers and never shows "could not tell" as "no impact";
- `run_agent_on_pr` with an unknown agent points to `list_agents`;
- the PR's run count does not change.

It starts no review and calls no LLM.

It was checked on a fresh database migrated and seeded as the e2e lane does it,
and against a dev database with real history. Reversing the tool's severity
order made the severity check fail.

## Not changed

- **Client component coverage (53%).** The e2e lane already drives every main
  page: findings, diff, intent, agents, skills, conventions, settings and
  onboarding. Component tests for pages would duplicate it.
- **Real-service adapters.** They stay stubbed, as `TESTING.md` requires.
- **Dead code** (above). Deleting it is a separate change.
