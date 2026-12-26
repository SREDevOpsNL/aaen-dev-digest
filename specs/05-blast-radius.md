# Blast Radius — a PR impact map from the index (L04 homework)

**Status:** operational via API and MCP, no UI (L04; [evidence](../docs/plans/L04-homework-evidence.md))\
**Packages touched:** server (`repo-intel`, new `blast` module), shared contracts, client contract mirror, `mcp/`\
**Related:** [`devdigest-mcp`](04-devdigest-mcp.md) ·
[L04 implementation plan](../docs/plans/L04-implementation-plan.md) ·
[L04 brief](../docs/plans/L04-devdigest-mcp-and-blast-radius.md) ·
[product boundary](../docs/ai-context/01_PRODUCT_BOUNDARY.md)

## Problem

A reviewer sees what a PR changed but not what depends on it. The `repo-intel`
index already stores symbols, references, file rank, and per-file facts, and
`RepoIntel.getBlastRadius` computes an impact set from them. Nothing exposes it,
and its output is incomplete in ways a caller cannot detect:

- It keeps 20 callers **in total**, although the constant is named
  `MAX_CALLERS_PER_SYMBOL`.
- It loads endpoint facts for caller files only, so a PR that edits a route file
  reports no endpoint.
- Endpoint facts include HTTP calls in tests and client hooks.
- A `partial` index reads as `degraded: false`, and callers in files without a
  `file_rank` row disappear because of an inner join.

L04 asks for an impact map read from the ready index, with **zero LLM calls**
and a response **under 200 ms**.

## Scope

**In**

- Fix the `getBlastRadius` facade so that it is complete and honest (below).
- A read route `GET /pulls/:id/blast-radius`, which reads the index only.
- The `get_blast_radius` MCP tool from [spec 04](04-devdigest-mcp.md).
- Timing and zero-LLM evidence on PR #4 of this repository.

**Out**

- A studio UI panel. The `blast` i18n namespace stays scaffolding.
- The PR Brief card (L05).
- Transitive callers. **Only direct callers** are reported, so an endpoint two
  or more calls away is not listed.
- Changing the endpoint extractor, which would force a reindex.
- Any ripgrep fallback, clone read, GitHub call, or LLM call on the route.

## Facade changes (`server/src/modules/repo-intel/`)

- The caller cap applies **per symbol**, and the totals from before the cap are
  returned.
- Each caller carries the `decl_file` it reaches. Callers are grouped by
  declaring file and name, so equal names in two files stay separate.
- `file_rank` is left-joined, so a caller without a rank survives.
- Facts are loaded for the changed files as well as the caller files.
- Endpoints from test files, and any endpoint path containing `${`, are
  ignored. A static client call such as `api.get('/agents')` can still be
  counted; this is a known limit.
- Non-test callers come first, and test callers are counted separately.
- An index-only option never reaches the ripgrep fallback.
- The result includes unindexed changed files, the index status, SHA, and date,
  and reports a `partial` index as `index_partial`.

Nothing in `server/src` calls `getBlastRadius` today, so these changes affect no
existing flow.

## Route

`GET /pulls/:id/blast-radius` lives in a new `server/src/modules/blast/` (routes,
service, and a pure mapper), registered in `server/src/modules/index.ts`.

- It reads the workspace-scoped PR and its stored paths in one database query.
  PR detail refresh saves the paths and their head SHA together. Blast Radius
  queries the index only when that SHA matches the current PR head. A list
  sync or poll can advance the head without refreshing the paths.
- It logs one `blast_radius` line with `elapsed_ms`, `degraded`, and `reason`.
- The `summary` is a deterministic template built from the totals. It mentions
  unindexed files. "No impact found" must never look like "could not tell".

## Contract changes

`BlastRadiusResponse` extends the existing `BlastRadius`
(`server/src/vendor/shared/contracts/brief.ts`), first in
`server/src/vendor/shared/`, then in the client mirror.

| Field | Meaning |
| --- | --- |
| `downstream[].file` | Declaring file of the changed symbol |
| `downstream[].callers_total` | Callers before the cap |
| `downstream[].callers[].is_test` | The caller is in test code; test callers come after the others |
| `downstream[].endpoints_affected` | Endpoints in that symbol's non-test caller files, from every caller before the cap |
| `endpoints_affected` | Endpoints in direct caller files |
| `endpoints_in_changed_files` | Endpoints declared in changed files. This is file-level: the handler itself may be unchanged. |
| `totals` | Symbols, callers, test callers, caller files, and endpoints, all before caps |
| `truncated` | A cap removed something |
| `files_not_indexed` | Changed source files with no index entry: added, vendored, or skipped |
| `pr_files_incomplete` | Stored paths are stale or the PR has more files than DevDigest stores |
| `index` | `{status, sha, updated_at}` |
| `degraded`, `reason` | See below |
| `elapsed_ms` | Server time |

`reason` is one of:

| `reason` | Meaning |
| --- | --- |
| `flag_off` | `REPO_INTEL_ENABLED` is off |
| `no_data` | The repository was never indexed |
| `index_failed` | The last index run failed |
| `index_partial` | Data is returned, but the index is incomplete |
| `stale_pr_files` | Stored paths have a different or unknown head SHA. Refresh PR detail before retrying. |
| `no_pr_files` | The PR's files were never loaded: "open the PR in the studio once" |

## Known limits

- **Direct callers only**, as above.
- The indexer skips every `vendor` directory, so a change to
  `server/src/vendor/shared/` has no blast radius. It appears in
  `files_not_indexed`.
- A file added by the PR has no indexed symbols, because the index is built at
  the repository's indexed SHA, not the PR head. PR #3 (one added file) is the
  example.
- Endpoints are file-level, and a static client call can still be counted as an
  endpoint.
- `pr_files` is filled only when the PR detail is opened, and the GitHub fetch
  reads one page of 100 files, so a larger PR reports `pr_files_incomplete`.
- References are matched by name. A method with a common name can collect
  callers that call a different method of the same name: on PR #4,
  `AgentsRepository.insert` lists `seed.ts` lines that call Drizzle's
  `db.insert(...)`.
- Callers come from the indexed SHA. For a merged PR that is the code on the
  default branch today, not the code at the PR's head.

## Acceptance criteria

- [x] Facade tests cover each change above. DB-backed cases cover the SQL: two
      symbols with 25 callers each both keep 20 and both report 25.
- [x] Mapper tests cover grouping, totals, the summary wording, and each
      `reason`.
- [x] A same-count head change reports stale files until PR detail refreshes the paths.
- [x] DB-backed route tests cover the response shape, workspace scoping, a PR
      with no `pr_files`, and a PR whose only file is added.
- [x] Recording doubles for the LLM provider, `codeIndex`, and the GitHub client
      show zero calls on the route. A positive control proves each recorder
      works.
- [x] CI does not assert the 200 ms target. It is measured on the dev stack
      instead, after a resync shows a `full` index at a recorded SHA.
- [x] On PR #4, after the PR detail has been opened once, the route reports
      `degraded: false` and more than zero callers. Over 20 paced calls each to
      the route and to the MCP tool, p95 is under 200 ms.
- [x] Zero LLM calls during the measurement: no new `agent_runs` rows and no
      provider log lines. The same log search does find the lab's review run,
      proving it can detect one. *Met with the run tables and the request log:
      the adapters write no provider log lines. Both checks catch the Step 4
      lab review run.*
- [x] Three reported callers are checked against the source by hand.
- [x] On PR #3 the response says that its file is not indexed.
- [x] The product boundary marks Blast Radius operational via API and MCP, with
      no UI. The architecture overview, the `repo-intel` README, and the README
      L04 row are updated.
