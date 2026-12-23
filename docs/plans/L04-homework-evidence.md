# L04 homework evidence: Blast Radius over API and MCP

**Date:** 2026-12-22 · **Spec:** [05-blast-radius.md](../../specs/05-blast-radius.md) ·
**Plan:** [L04 Step 7](L04-implementation-plan.md) · **Story:** #88

Everything below was measured on the local dev stack (WSL, Node 22.23.2, the
dev Postgres container) with the API started from the Step 7 branch. No
DevDigest LLM review ran.

## Result

| Check | Target | Result |
| --- | --- | --- |
| Index | `full` at a recorded SHA | `full` at `5131d6bffc4b3776e6386e6d9a2c849118b8829c` (main after #95), 509 files, 0 skipped |
| PR #4 `degraded` | `false` | `false`, `reason: null` |
| PR #4 callers | more than 0 | 166 direct callers (59 in tests) in 62 files, for 224 changed symbols |
| Route p95, 20 paced calls | under 200 ms | **60.0 ms** (p50 31.9 ms; server `elapsed_ms` p95 50.1 ms) |
| MCP tool p95, 20 paced calls | under 200 ms | **73.1 ms** (p50 45.7 ms) |
| LLM calls during the window | 0 | 0: no new `agent_runs` or `run_traces` rows; only the three expected GET routes were requested. The same checks catch the Step 4 lab review run |
| PR #3 | says its file is not indexed | "Impact unknown for 1 changed source file not in the index …: `server/src/demo/payment-forwarder.ts`" |
| Three callers checked by hand | match the source | All three match; one false positive found in another symbol (below) |

## Preparing the stack

1. **The dev database was unreachable.** The `devdigest-postgres` container was
   running but attached to no network, so port 5432 was not published. A
   restart did not fix it. Reconnecting it to `devdigest_default` and
   restarting it did. Its data volume was untouched.
2. **API:** started from the Step 7 worktree with
   `DEVDIGEST_CLONE_DIR=/home/dmitri/projects/aaen-dev-digest-l01-feature/server/clones`,
   the absolute path the plan calls for.
3. **Before the resync**, the route already worked on the old index
   (`ce3123ba`, 2026-09-27): 82 symbols, 48 callers, 47 changed files not in
   the index.
4. **Resync** (`POST /repos/:id/resync`) moved the index to `5131d6b` but left it
   **`partial`**. The cause was a bug in the incremental indexer: `git diff
   --name-only` lists deleted files, and reading the two client files that #93
   deleted (`RunReviewDropdown/constants.ts`, `styles.ts`) failed with ENOENT,
   which was recorded as a parse failure. An incremental run keeps an index
   `full` only if it was `full` before, so the index could never recover.
   This PR fixes it: a file missing from disk is a deletion (its rows are
   already cleared by `deleteForFiles`), not a failure. A test covers it, and a
   mutation check confirms the test fails without the fix.
5. **Full reindex**, run once inline through `RepoIntelService.indexRepo` (there
   is no route for it): `full`, 509 files, 0 skipped, 8.6 s. The incremental run
   had reported 607 files, because its counter only ever adds.
6. **PR #4 opened once** (`GET /pulls/:id`): 100 of its 104 files are stored.
   GitHub's file list returns one page of 100, so the response reports
   `pr_files_incomplete: true` and says so in its summary.

## Timings

`node mcp/scripts/measure-blast-radius.mjs --repo SREDevOpsNL/aaen-dev-digest --pr 4`

- 20 route calls with `fetch`, 1.5 s apart, then 20 tool calls through the built
  `dist/index.js` over stdio with the MCP SDK client, 4.5 s apart. Each tool call
  makes three API requests, so this pacing stays under the 120 requests a minute
  limit.
- The tool figure includes the repo and PR lookups and the protocol round trip.
- The script fails if a response is degraded, has zero callers, or a p95 is
  200 ms or more. It exited 0.

| | n | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| Route, client side | 20 | 31.9 ms | 60.0 ms | 63.9 ms |
| Route, server `elapsed_ms` | 20 | 26.6 ms | 50.1 ms | 50.5 ms |
| MCP tool | 20 | 45.7 ms | 73.1 ms | 84.3 ms |

The first call on the old index, before any warm-up, took 63 ms on the server.

## Zero LLM calls

Window: 2026-12-22 20:49:44 to 20:51:47 UTC.

| Evidence | Before | After |
| --- | --- | --- |
| `agent_runs` rows | 12 (newest 2026-10-19) | 12 |
| `run_traces` rows | 11 | 11 |

Every request the API logged in the window:

| Requests | Route |
| --- | --- |
| 40 | `GET /pulls/:id/blast-radius` |
| 21 | `GET /repos` |
| 21 | `GET /repos/:id/pulls/4` |

None of these routes calls an LLM. The DB-backed route test from Step 6
(`server/test/blast-route.it.test.ts`) proves it in code: recording doubles for
all three LLM providers, the embedder, `codeIndex` and GitHub stay at zero
calls, and a positive control shows that each double records calls.

**Positive control.** The adapters write no provider log lines, so the checks
are the run tables and the request log. Both catch a real review: the L04 Step 4
lab run (Security Reviewer on PR #3, run `24521cda-06a7-4113-9729-bf1ab79fea63`,
2026-12-22 21:18 UTC, $0.00070656) moved `agent_runs` from 12 to 13, and the
request log of that window shows exactly one `POST /pulls/:id/review`, next to
the `GET /pulls/:id/runs` polls. Neither appears in the measurement window.

## PR #4: what the response says

> 224 changed symbols with 166 direct callers in 62 files (59 in tests); 16
> endpoints in those caller files. The changed files declare 14 endpoints. Only
> direct callers are counted. Impact unknown for 3 changed source files not in
> the index (added, vendored or skipped):
> client/src/vendor/shared/contracts/knowledge.ts, client/src/vendor/ui/nav.ts,
> server/src/vendor/shared/contracts/knowledge.ts. DevDigest stores 100 of the
> PR's 104 files; the rest were not checked.

PR #4 was merged long ago, so the index at `main` contains its files. The
callers are the ones on `main` today, not at the PR's head.

## Three callers checked by hand

At `5131d6b`:

| Symbol | Reported caller | Source line |
| --- | --- | --- |
| `toSkillDto` (`server/src/modules/skills/helpers.ts:5`) | `server/src/modules/skills/service.ts:37`, `:44`, `:54` | `...toSkillDto(skill),` · `return row ? toSkillDto(row) : undefined;` · `return toSkillDto(result.skill);` |
| `assemblePrompt` (`reviewer-core/src/prompt.ts:143`) | `reviewer-core/src/review/run.ts:172`, `:192` | `return assemblePrompt({ ...reviewPromptParts(input), … }).messages;` · `let assembly: PromptAssembly = assemblePrompt({ … }).assembly;` |
| `filterSkills` (`client/src/app/skills/helpers.ts:3`) | `client/src/app/skills/page.tsx:24` | `const visible = filterSkills(all, query);` |

All three are real calls.

**A false positive in another symbol.** `AgentsRepository.insert` is reported
with callers `server/src/db/seed.ts:95` and `:493`. Those lines call Drizzle's
`db.insert(...)`, not the repository. References are matched by name, so every
method called `insert` matches. Spec 05 now lists this under Known limits.

## PR #3: an honest "not indexed"

> No changed symbols were found in the index for the files of this PR. Only
> direct callers are counted. Impact unknown for 1 changed source file not in the
> index (added, vendored or skipped): server/src/demo/payment-forwarder.ts.

PR #3 adds one file and was closed unmerged, so the file is not in the index.
The response says "impact unknown", not "no impact".

## Claude Code: "what might PR #4 break?"

One headless call:
- **Command:** `claude -p "What might PR #4 in SREDevOpsNL/aaen-dev-digest break? Use the devdigest tools."`.
- **Version and model:** Claude Code 2.1.318, `claude-opus-5-5`.
- **Tools:** `devdigest-mcp` was the only MCP server (`--strict-mcp-config`), and
  only `get_blast_radius` was allowed.
- **Cost:** $0.23 on the Claude side, 4 turns. DevDigest made no LLM call.

**Tool chain:**
1. `ToolSearch`, to load the five deferred devdigest tools.
2. `get_blast_radius {repo: "SREDevOpsNL/aaen-dev-digest", pr: 4}`. The API log
   shows exactly its three requests.
3. `get_findings {repo, pr: 4}`. Blocked, because only `get_blast_radius` was
   allowed.

**Answer (excerpt):**

> PR #4 is big: 224 changed symbols across about 100 files. Their 166 direct
> callers sit in 62 files, and 59 of those callers are in tests. […] This is
> based only on DevDigest's code index (as of 2026-12-22 20:49 UTC), not on an
> actual code review.
>
> **1. Review prompt assembly (`reviewer-core`).** This is the change I'd look at
> hardest. `assemblePrompt` changed. It has 5 callers, including
> `singlePassMessages` at `reviewer-core/src/review/run.ts:172`, so every review
> run goes through it. `wrapUntrusted` changed, and `buildIntentMessages` uses
> it. That function separates repository text from instructions in prompts, so a
> regression there could also weaken prompt-injection protection. […]
>
> **3. Agents module.** […] Through `agentsRoutes` that touches 7 endpoints […]
> `seed` (`server/src/db/seed.ts`) changed. It has 20 callers, including the demo
> scripts […] If seeding breaks, local setup and the demos break with it. […]
>
> **5. App startup.** `Container` (`server/src/platform/container.ts`) changed,
> and `buildApp` uses it. A wiring mistake there could take down the whole
> server, `GET /health` and `/health/ready` included. […]
>
> ## What the report couldn't see
> - **3 files aren't in the index**, so their impact is unknown (not "no
>   impact"): `client/src/vendor/shared/contracts/knowledge.ts`, […]. A shared
>   contracts file that changes on both client and server is exactly where the
>   two sides can drift out of sync.
> - DevDigest stores only 100 of the PR's 104 files, so 4 weren't checked at all.
> - The report lists only 50 of the 166 callers, and it counts only direct
>   callers.

Claude kept "unknown" separate from "no impact", named the cut caller list, and
said where an actual review would be needed.
