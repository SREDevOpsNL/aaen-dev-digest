# `repo-intel` — the codebase indexer

`repo-intel` reads a cloned repository **once on clone** (and incrementally on
fetch, keyed by file content hash) and turns it into queryable facts: symbols,
the import graph, a PageRank-based file importance score, and a compact **repo
map** (the project skeleton). A review reads the repo map and the file ranks from
the index, so they cost no analysis at request time. The caller signatures are the
exception: they are computed from the clone during the review (see
[Facade](#facade-repointel)).

This is **starter infrastructure**: it works from day 1 (the **Indexed** badge),
but you don't write it. Course lessons build features _on top_ of its facade by
calling `repoIntel.*`, not by re-indexing: Conventions samples (L02) and Blast
Radius (L04) are built; the Onboarding reading-path (L05) and the Phantom-API
gate (L06) are not.

## Pipeline

```mermaid
flowchart LR
  CLONE["git clone / fetch"] --> WALK["walk.ts<br/>discover source files"]
  WALK --> AST["ast-grep adapter<br/>symbols + references"]
  AST --> EDGES["import graph<br/>(dependency-cruiser)"]
  EDGES --> RANK["rank.ts<br/>PageRank → file rank"]
  RANK --> MAP["repo-map.ts<br/>compact repo skeleton (cached)"]
  AST --> DB[("Postgres<br/>symbols · references · file_edges · file_rank · repo_map_cache")]
  EDGES --> DB
  RANK --> DB
  MAP --> DB
```

The `file_rank.hotness` column is always 0: the clone is shallow, so there is no
change history to measure.

Full vs incremental indexing lives in `pipeline/{full,incremental}.ts`; an
unindexed or partially-indexed repo degrades gracefully (the facade returns empty
results rather than throwing).

## Facade (`repoIntel.*`)

Everything downstream reads through one facade (`service.ts`) so consumers never
touch the pipeline internals:

- `getRepoMap(repoId)` → the cached repo skeleton (fed into the **review prompt**).
- `getFileRank(repoId, files)` → importance percentile per changed file.
- `getCallerSignatures(repoId, files, limit)` → callers of changed symbols. It
  parses the changed files and searches the clone's source on every call; the
  index only orders the result by file rank.
- `getBlastRadius(repoId, files, { indexOnly })` → direct callers of the changed
  symbols (capped per symbol, with totals), endpoints, unindexed files and index
  status. Served by `GET /pulls/:id/blast-radius` (`modules/blast`) and the
  `devdigest-mcp` tool `get_blast_radius` (L04; rules in `blast.ts` and
  [spec 05](../../../../specs/05-blast-radius.md)).
- `getUnresolvedReferences(repoId, …)` → phantom-symbol detection (for
  L06; no caller yet).
- `getConventionSamples(repoId, n)` → top-ranked files for convention extraction (L02).

Who calls it today:

| Caller | Methods |
| --- | --- |
| `modules/reviews/run-executor.ts` | `getRepoMap`, `getFileRank`, `getCallerSignatures`: the repo map, the high-blast-radius note, and the callers section of the prompt |
| `modules/conventions/service.ts` | `getConventionSamples` |
| `modules/blast/service.ts` | `getBlastRadius` with `indexOnly` |
| `routes.ts` in this module | `getIndexState` |

`REPO_INTEL_ENABLED` turns the facade off globally. The per-agent `repo_intel`
flag affects only that agent's review prompt.

## Routes

- `GET /repos/:id/index-state` — index status (drives the **Indexed** badge).
- `POST /repos/:id/resync` — enqueue a re-index.
