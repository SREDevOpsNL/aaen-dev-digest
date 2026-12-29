# project-context

A repository's Markdown documents at one pinned commit, and the ordered lists of
them attached to agents and skills (SPEC-06,
[spec](../../../../specs/06-project-context.md)). No model is called here.

How a review run uses the documents is in
[review runs → project context](../../../docs/review-runs.md#project-context).
The screens are in the
[client README](../../../../client/README.md#project-context-screens).

## Responsibilities

- List every `.md` document of a repository, with token counts and "used by".
- Serve a read-only preview of one listed document.
- Store each agent's and skill's ordered attachment list.
- Load a list of documents within a token budget, for any server capability.

It does not edit, create or fetch documents. Git reads go through the commit:
`listFilesAt` and `readFileAt` of the `GitClient`
([`adapters/git/simple-git.ts`](../../adapters/git/simple-git.ts)), never the
working tree.

## Files

| File | What it holds |
| --- | --- |
| [`routes.ts`](routes.ts) | The routes below, registered in [`../index.ts`](../index.ts). |
| [`service.ts`](service.ts) | Listing, preview, attachment read and save, run candidates. |
| [`repository.ts`](repository.ts) | SQL: attachment tables, "used by", clone job state. |
| [`loader.ts`](loader.ts) | `loadProjectContext`, the reusable loading operation. |
| [`discovery.ts`](discovery.ts) | Pure: which tree entries are documents, and UTF-8 decoding. |
| [`candidates.ts`](candidates.ts) | Pure: order and deduplication of a run's documents. |
| [`budget.ts`](budget.ts) | Pure: the budget rules and skip reasons. |
| [`tokens.ts`](tokens.ts) | The one token count, with the guard below. |
| [`github-url.ts`](github-url.ts) | The blob URL at the pinned commit, URL-encoded. |
| [`constants.ts`](constants.ts) | Caps and excluded directories. |

The tables are `agent_context_docs` and `skill_context_docs`
([`db/schema/project-context.ts`](../../db/schema/project-context.ts)). Deleting
an agent, skill or repository cascades to its rows.

## Routes

| Route | Returns |
| --- | --- |
| `GET /repos/:id/context` | State (`ready`, `cloning`, `unavailable`), commit, last sync, documents, not-attachable files, counts. |
| `GET /repos/:id/context/file?path=` | One listed document: body, tokens, GitHub URL. |
| `GET` / `PUT /agents/:id/context` | The agent's list; `PUT` replaces it. Includes what enabled skills add. |
| `GET` / `PUT /skills/:id/context` | The same for a skill. |

Request and response shapes:
[`contracts/project-context.ts`](../../vendor/shared/contracts/project-context.ts).

- **Repository state** (`repoStatus`, `service.ts:294`): `cloning` while the
  newest clone job is queued or running; `unavailable` when it failed or `HEAD`
  cannot be read; otherwise `ready`. The listing also answers `unavailable` when
  the tree or a document cannot be read (`service.ts:67-75`).
- **Preview** reads only a path that is in the listing (`service.ts:105-115`);
  anything else is a 404 before any read. A listed file that is too large or not
  text is a 422 `not_attachable`.
- **Save** (`service.ts:205`) replaces the whole list in one transaction, with
  the owner row locked, so the later of two saves wins. It changes no agent or
  skill version. Only **newly added** entries are checked against `HEAD`, so a
  stale entry can be kept and reordered. Errors are 422: `path_not_found`,
  `not_attachable`, `clone_unavailable`, or request validation (over 20 entries,
  or a duplicate).

## The reusable loader

`loadProjectContext({ git, tokenizer }, input)` (`loader.ts:63`) takes a
repository, a full commit id, an ordered list of `{ path, source }` and the
caller's own `{ totalTokens, perDocumentTokens }`. It returns `included`
documents with their text and `skipped` documents with a reason, each with
repository, path, commit, content SHA-256, tokens and source.

- `source` is typed `agent` or `skill:<id>` (`candidates.ts:4`).
- It does no fencing, writes no trace and knows nothing about experiments. The
  caller must treat `text` as untrusted data and fence it before a model sees
  it.
- It does **no tenancy check**. The caller passes a repository it has already
  verified belongs to the workspace.
- A failed Git call throws `ContextUnavailableError`; the caller decides how to
  degrade.

The review run and the PR Brief (`../brief/inputs.ts`) are the callers.

## Tenancy

Every route resolves the workspace first, and a resource outside it is a 404:

- listing and preview check the repository before any Git call (`ownedRepo`,
  `service.ts:288`);
- an attachment read checks the owner; a save checks the owner and every
  `repo_id`, and checks both again inside the transaction
  (`service.ts:219-234`);
- attachment reads, "used by" and clone-job queries filter by `workspace_id`;
  a save's replace deletes by an owner id the service has already verified and
  locked in the workspace ([`repository.ts`](repository.ts)).

## Caps

| Cap | Value | Effect |
| --- | --- | --- |
| Listed documents | 500, in path byte order | The rest are counted as not listed, and cannot be previewed. Save and load still find them. |
| Document size | 256 KiB | Not attachable; never read. |
| Attachments per agent or skill | 20, across repositories | The save is rejected. |
| Excluded directories | `node_modules`, `vendor`, `dist`, `.next` at any depth, and `.claude/worktrees/` | Not documents. Symlinks and submodules are not either. |

Token budgets are configuration, not constants: see
[review runs → project context](../../../docs/review-runs.md#project-context).

## Tokenizer guard

Document text is untrusted, and the tokenizer's cost grows with the square of
the length of one unbroken piece. `countDocumentTokens` (`tokens.ts:39`)
therefore counts a run of letters, punctuation or whitespace longer than 16
UTF-8 bytes in slices, so a count for such text can differ from a single-pass
count. The text itself is counted as it is: the tokenizer adapter treats
special-token text (`<|endoftext|>`) as ordinary text. Listing, preview,
attachments, save checks, the loader and the PR Brief budget all use this
function.

Counts are cached in memory by blob id (5,000 entries), per service instance.

## Where the clone is found

The module reads `<DEVDIGEST_CLONE_DIR>/<owner>/<name>` (`clonePathFor`,
`adapters/git/simple-git.ts:48`). It does **not** use `repos.clone_path`.

A relative `DEVDIGEST_CLONE_DIR` is resolved against the server's working
directory (`platform/config.ts:232-234`). With `./clones`, each worktree then
has its own clone directory while all of them may share one database, so a
repository cloned from one worktree shows as **Clone unavailable** in another.
Set an absolute `DEVDIGEST_CLONE_DIR` when you work with several worktrees.
