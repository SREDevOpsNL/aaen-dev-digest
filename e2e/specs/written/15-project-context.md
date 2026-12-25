# Project Context journey

**Status:** shipped. The flow file is the living spec; this page explains what
it proves and what it assumes.

## Journey

1. Open the app root and follow the redirect to the first repository's PR list.
2. Open **Project Context** from the sidebar.
3. Read the listing: one document at the repository root and one under
   `.devdigest/`, each with its token count, and the footer with the number of
   files, their tokens, the short commit SHA and the last sync time.
4. Open **Attach to…** on `.devdigest/review-guide.md`, read the provider
   notice, and choose **General Reviewer**.
5. Open **Used by 1 agent** on the same document, then close it with Escape.
6. Open the General Reviewer's **Context** tab (`?tab=context`).
7. Remove the document there (the tab saves on its own) and reload: the list
   stays empty.

No model is called. Unlike the other seeded flows, this one writes: step 4
stores one attachment in the disposable e2e database and step 7 removes it. A
run that fails in between leaves it attached, so the flow needs a freshly seeded
database.

## Seed dependencies

- `acme/payments-api` is the only repository, so the home redirect lands on it
  (`server/src/db/seed.ts`). The seed creates no clone job, so the last sync time
  is none.
- The seeded **General Reviewer** agent, with no document attached.
- The fixture clone built by
  [`scripts/e2e-fixture-clone.sh`](../../../scripts/e2e-fixture-clone.sh) from
  [`fixtures/project-context/`](../../fixtures/project-context/README.md), in the
  directory the API reads as `DEVDIGEST_CLONE_DIR`. `scripts/e2e.sh` and the CI
  workflow both build it before the API starts. Its commit SHA is fixed, so a
  change to a fixture file changes the SHA and the token counts in the flow.
- `repos.clone_path` stays null in the seed, so repo-intel and `/workspace` treat
  the repository as not cloned. Project Context does not use it: it reads
  `<DEVDIGEST_CLONE_DIR>/acme/payments-api` directly
  (`server/src/adapters/git/simple-git.ts:49`, and `repoStatus` in
  `server/src/modules/project-context/service.ts`).

## Assertions

| Check | Command |
| --- | --- |
| Sidebar entry opens the page | Click the sidebar's `Project Context` text, then `wait --url /context` |
| Footer | `wait --text "2 files · 1,224 tokens · at 422b331"`, `wait --text "Last sync: none"` |
| Documents and tokens | `eval`: `README.md` = 120 tokens at the root, `review-guide.md` = 1,104 tokens under `.devdigest` |
| Attach menu | Click `Attach .devdigest/review-guide.md to…`; `wait --text` for the provider notice |
| Attached | Click `General Reviewer`, then `wait --text "Attached .devdigest/review-guide.md to General Reviewer"` |
| Used by | `wait --text "Used by 1 agent"`; `eval`: the dialog lists `General Reviewer` and `No skills` |
| Popovers are visible | `eval` for both panels: non-zero size, and `elementFromPoint` at the centre and near each corner is inside the panel |
| Escape | `press Escape`, then `wait --fn` that no dialog is left |
| Context tab | `wait --text "Total: 1,104 tokens"`; `eval`: the path and its tokens are the one item of the `acme/payments-api` group |
| Removed | Click `Remove .devdigest/review-guide.md`; `wait --fn` for `No documents attached yet.` once saved, and again after a reload |

## Not covered here

- **The documents reaching a review run:** needs a model call. The server tests
  of the run step prove it.
- **The preview's handling of untrusted HTML:** covered by the `DocPreview`
  component tests.

## Flow file

[`../15-project-context.flow.json`](../15-project-context.flow.json)
