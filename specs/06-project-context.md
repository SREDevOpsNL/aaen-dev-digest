# Project Context

**Spec ID:** SPEC-06 · **Status:** implemented · **Supersedes:** —
**Packages touched:** server, client, shared contracts (`@devdigest/shared`). No reviewer-core change.
**Related:** [L05 implementation plan](../docs/plans/L05-implementation-plan.md) (decisions 6–13 are fixed constraints here) · [L05 notes](../docs/course-data/L05-spec-driven-development.md) Part 3 Step 2a–2b, Part 4 "N6 Project Context" · [SPEC-01 Skills](01-skills-for-review-agents.md) · [product boundary](../docs/ai-context/01_PRODUCT_BOUNDARY.md) row "Project context / specs" (Scaffolded today)

## Problem and user

A DevDigest user configures review agents. Those agents review a PR knowing only
the diff, the PR text, the repo map and their skills. They do not know the
project's own specifications, test guidelines or design documents, so they
cannot check a change against them. The repository already holds those documents
as Markdown. The prompt slot, the trace fields and the client hooks for them
exist, but they are scaffolding with no working path.

The user needs to:
- see which documents a repository has;
- choose, on purpose, which of them each agent or skill sends to the model;
- know what that adds to each prompt in tokens;
- afterwards, check exactly which text a review received.

The documents are someone else's text and leave the machine on every run, so the
choice must be explicit and recorded.

## Goals / Non-goals

**Goals**
- Find every Markdown document in a registered repository, at one pinned commit, under fixed caps.
- Show each document view-only, with its token count, its "used by" count and an Open in GitHub link.
- Attach documents to agents and to skills as ordered lists, scoped by workspace and by repository.
- Put the attached documents of the PR's repository into a review prompt as fenced, untrusted text, under a token budget.
- Record in the run trace what was included or skipped, with provenance, and let the user read the full text that was sent.
- Offer document loading as one operation other server capabilities can reuse with their own budget.

**Non-goals**
- Editing, creating, uploading, committing or pushing documents (see Deviations).
- Reading a document's version from the PR head branch. Reviews use the default-branch version at the clone's `HEAD`.
- Telling the user that an attached document's content changed after it was attached.
- Splitting documents into chunks, embeddings, semantic search, or any vector store.
- Any new MCP tool.
- The Onboarding Tour, and the PR "Why + Risk" brief (the L05 homework). That brief may later call the loading operation (AC-53), but no part of it is specified here.
- Project context for experiment (HW2) runs, the PR Intent classifier, or the Conventions Extractor.
- Truncating a document to fit a budget.
- Fetching new commits from GitHub. That stays with the existing repository resync.
- Any change to reviewer-core.

## User stories

- US-1: As a reviewer configurator, I want to find all specifications and other Markdown documents in a repository, so that I know what project knowledge exists.
- US-2: As a reviewer configurator, I want to attach these documents to review agents or skills, from the Project Context page and from the Context tabs on the agent and skill pages, so that reviews use the project's own rules.
- US-3: As a reviewer configurator, I want to see each document's token count, counted from its body, so that I know how many tokens each prompt will gain.
- US-4: As a PR author or reviewer, I want a review agent with attached documents to receive those documents' text from the project in its prompt, so that its findings reflect the project's specifications.
- US-5: As a user checking a review, I want the run trace's Prompt Assembly to list the attached project-context documents and to open the full text added to that request, so that I can see exactly what the model received.
- US-6: As a developer of a later server capability (for example the PR "Why + Risk" brief), I want to load attached documents through the same operation the review uses, with my own budget, so that document selection, provenance and safety behave identically everywhere.

## Acceptance criteria (EARS)

"Pinned commit" means the clone's `HEAD` when the request or run starts. "Effective budget" is defined in AC-43.

### Discovery and the Project Context page

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-1 | When the user opens the Project Context page of a repository whose clone exists, the system shall list every Git blob at the pinned commit whose name ends in `.md` (any letter case). This includes hidden folders such as `.devdigest/` and `.github/`. | US-1 | unit (discovery) + integration |
| AC-2 | The discovery shall exclude symlinks, submodules, and anything under `node_modules/`, `vendor/`, `dist/`, `.next/` or `.claude/worktrees/`. It shall never read the working tree. | US-1 | unit |
| AC-3 | The page shall group listed documents by folder, sort them by path within each group, and offer a filter box that narrows the list by path substring. | US-1 | component |
| AC-4 | While the repository is queued or cloning, the page shall show a "Repository is still cloning" state and no document list. | US-1 | component |
| AC-5 | If the clone failed or the clone directory is missing, then the page shall show a "Clone unavailable" state with a "Re-clone repo" action that calls the existing repository refresh (`POST /repos/:id/refresh`), which queues the clone job again. The action shall not use the repository resync, which only updates a clone that already exists. | US-1 | component + integration |
| AC-6 | When the clone exists and has no `.md` documents, the page shall show the empty state ("No spec files yet. Drop your PRDs, tech specs, and acceptance criteria here.") with a link to the repository on GitHub, and no create or upload actions. | US-1 | component |
| AC-7 | When a `.md` file is over 256 KB, or is not valid UTF-8 text, the page shall list it in a "Not attachable" group with its reason, and shall not offer to attach it. | US-1 | unit + component |
| AC-8 | When the pinned commit has more than 500 `.md` documents, the system shall list the first 500 in path order, and the footer shall show "N more not listed". | US-1 | unit |
| AC-9 | The page footer shall show "N files · T tokens · at `<short sha>`" and the last sync time. N is the number of attachable documents and T the sum of their tokens. The last sync time is when the newest successful clone or resync of the repository finished, or none. | US-1, US-3 | component |
| AC-10 | When the user presses Refresh, the system shall list again at the clone's current `HEAD` without fetching from GitHub. | US-1 | component + integration |
| AC-11 | The selected document shall be held in the page URL (`?path=`), so a reload or a shared link reopens it. With no selection, the first listed document shall be shown. | US-1 | component |
| AC-12 | The page shall show the selected document as a read-only rendered preview, with no edit mode. | US-1 | component |
| AC-13 | The preview shall render raw HTML as inert text. `<script>`, `<img onerror>` and `javascript:` links shall not execute. | US-1 | component (inert-HTML test) |
| AC-14 | In the preview, a relative link shall resolve to the document's GitHub blob URL at the pinned commit. An external link shall open in a new tab with `noopener noreferrer`. An image shall not be fetched and shall show as its alt text. | US-1 | component |
| AC-15 | Each document shall have an Open in GitHub link to `https://github.com/<owner>/<repo>/blob/<sha>/<path>` at the pinned commit. The path is URL-encoded, so spaces, unicode and names starting with `-` resolve correctly. | US-1 | unit + component |
| AC-16 | Each document shall show "Used by N agents". N is the number of distinct agents that have it attached directly or through a linked skill, disabled agents and skills included. A popover shall list those agents by name and, separately, the skills that hold it. | US-1, US-2 | integration + component |
| AC-17 | If loading the listing fails, then the page shall show an error state with Retry. | US-1 | component |
| AC-18 | If the selected document is not found at the pinned commit, then the preview shall show "not found at `<short sha>`". | US-1 | component |
| AC-19 | If a preview request names a path that is not in the listing at the pinned commit (an absolute path, a `../` path, a symlink, or an unlisted file), then the system shall answer not-found without reading anything. | US-1 | unit + integration (security) |
| AC-20 | If a listing or preview request names a repository outside the caller's workspace, then the system shall answer not-found. | US-1 | integration (DB-backed, cross-workspace) |
| AC-21 | The sidebar shall have a Project Context entry that opens the page for the current repository. The entry is hidden when no repository is in context. | US-1 | component |

### Token counting

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-22 | The system shall count each listed document's tokens on the server from the full document body at the pinned commit, never from its name or description. Each count shall be shown as an exact number with a thousands separator (for example "1,240 tokens"). | US-3 | unit + component |
| AC-23 | The Context tab shall show each attached document's tokens and, for each repository group, the group's token total. | US-3 | component |
| AC-24 | The agent's Context tab shall also show, read-only, the documents the agent inherits from its globally enabled skills. Those are included in each repository group's total, so the total equals what a run on that repository would add before the budget applies. | US-3, US-2 | component |
| AC-25 | When an attached document exceeds the per-document budget, or a repository group's total exceeds the total budget, the Context tab shall show a "will be skipped" warning. The warning is conveyed by text or an icon label, not by colour alone. | US-3 | component |

### Attaching documents

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-26 | The Project Context page shall offer an "Attach to…" menu on each attachable document. The menu appends the document to the end of a chosen agent's or skill's list, and shows the provider notice of AC-29. | US-2 | component + integration |
| AC-27 | Each agent page and each skill page shall have a Context tab with a repository selector. The tab lets the user browse that repository's attachable documents, then add, remove, reorder and preview (read-only) attached documents. Saving follows the same model as the agent Skills tab. | US-2 | component |
| AC-28 | The Context tab shall group attached documents by repository and offer up and down controls that reorder them from the keyboard. | US-2 | component |
| AC-29 | The Context tab shall state that attached documents are sent to the model provider on every run and are stored in the run trace. | US-2 | component |
| AC-30 | When the user saves an agent's or skill's list, the system shall replace the whole ordered list in one atomic change. A failed save leaves the stored list unchanged. | US-2 | integration (DB-backed) |
| AC-31 | If a save fails, then the Context tab shall revert to the stored list and show a toast with the reason. | US-2 | component |
| AC-32 | If a save adds a path that is not already in that agent's or skill's list, and that path does not exist or is not attachable (AC-7) at the repository's current `HEAD`, then the system shall reject the save. Entries already in the list are not re-checked, so a missing one can be kept and reordered (AC-33). | US-2 | integration |
| AC-33 | While a saved attachment's path no longer exists at the current `HEAD`, the Context tab shall keep it in the list, mark it "missing at `<short sha>`", and offer to remove it. | US-2 | component + integration |
| AC-34 | If a save would leave an agent or a skill with more than 20 attached documents across all repositories, then the system shall reject the save. | US-2 | integration |
| AC-35 | Attaching, removing or reordering documents shall not create a new agent or skill version. Restoring a version shall leave attachments unchanged. | US-2 | integration |
| AC-36 | If a read or save of an agent's or skill's list names an agent, skill or repository outside the caller's workspace, then the system shall answer not-found and write nothing. | US-2 | integration (DB-backed, cross-workspace) |
| AC-37 | When an agent, a skill or a repository is deleted, the system shall delete the attachments that belong to it. | US-2 | integration (DB-backed) |
| AC-38 | When two saves of the same list overlap, the later one shall win, and the stored list shall be exactly one of the two submitted lists. | US-2 | integration |
| AC-39 | Where duplicating an agent is available, the duplicate shall not copy the original's attachments. | US-2 | integration |

### Injection into a review

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-40 | When a non-experiment review run starts for an agent on a PR, the system shall pin the clone's `HEAD` once and read every candidate document at that commit. A resync during the run shall not change the text read. | US-4 | unit + integration (resync between pin and read) |
| AC-41 | The system shall consider only attachments whose repository is the PR's repository. It takes the agent's documents in list order, then each globally enabled linked skill's documents in skill link order. A path that appears again is dropped, and its first occurrence sets its source. | US-4 | unit |
| AC-42 | The system shall omit the documents of a globally disabled skill. When a disabled agent is run on its own, it shall still receive its own documents. | US-4 | integration |
| AC-43 | When the model's context length is known to the server, the effective total budget shall be the smaller of the configured total and that context length minus the rest of the prompt, the output cap and a margin, with a floor of 0. Otherwise it shall be the configured total. | US-4 | unit |
| AC-44 | The configured budgets shall default to 8,000 tokens in total and 4,000 tokens per document. Environment variables can override them. | US-4 | unit |
| AC-45 | If a budget override is not a positive integer, or the per-document budget exceeds the total, then the system shall use the defaults and log one warning at startup. A run shall never fail because of it. | US-4 | unit |
| AC-46 | The system shall evaluate candidates in order. A document is skipped as `missing` (absent at the pinned commit), `too_large` (over 256 KB), `not_text`, `empty` (0 tokens), `over_document_budget` (over the per-document budget) or `over_total_budget` (it would take the included total past the effective total). Later documents are still evaluated. | US-4 | unit |
| AC-47 | The system shall never truncate a document. A document is included whole or skipped. | US-4 | unit |
| AC-48 | If the clone cannot be read when the run starts, then the review shall continue without project context. Every candidate is recorded as skipped with reason `unavailable`. | US-4 | integration |
| AC-49 | The system shall pass each included document's text to the prompt's project-context section as one untrusted fenced block, after the trusted guard. Text that imitates a closing fence, a system header or instructions shall stay inside its block. | US-4 | unit (security, injection document) |
| AC-50 | In a map-reduce run, the system shall give every map call the same included set under the same budget. The reduce step makes no model call. | US-4 | unit |
| AC-51 | An experiment run shall receive no project context. Its prompt and fingerprints shall be byte-identical with and without attachments, and its trace shall carry no project-context record. | US-4 | integration (regression) |
| AC-52 | Run logs shall record document paths and content hashes only, never document bodies. | US-4, US-5 | unit |

### Reusable loading

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-53 | The Project Context capability shall offer one loading operation that any server capability can call. Its input is a repository, a pinned commit, an ordered list of attachments with their sources, and a caller-chosen total and per-document token budget. It returns the included documents with their raw text and the skipped documents with a reason (AC-46). Each carries its repository, path, commit, content SHA-256, tokens and source. | US-6 | unit (non-default budget, for example 1,000 / 300, gives skips computed against those numbers) |
| AC-54 | The loading operation shall not fence text, write a trace or check for experiment mode. Its included text equals the document body at the pinned commit. | US-6 | unit |
| AC-55 | The review run shall load its documents through that operation, passing the effective review budgets of AC-43 and AC-44. | US-6, US-4 | unit or integration (review path reaches the operation with the review budgets) |

### Run trace

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-56 | When a non-experiment run completes, fails or is cancelled after context loading, the trace shall persist the project-context record: budget, included tokens, skipped tokens, and per document its repository, path, commit, content SHA-256, tokens, source (`agent` or a skill), status and reason. It shall also persist the number of model calls that received the set. The trace's "specs read" shall list the included paths. | US-5 | integration (DB-backed) |
| AC-57 | Prompt Assembly in the run trace shall have a Project Context section. It lists each document with its path, source (the agent, or the skill by name), tokens, status and short commit. | US-5 | component |
| AC-58 | When the user opens an included document in that section, the trace shall show the full text exactly as it was added to the request. | US-5 | component + integration |
| AC-59 | A skipped document's row shall show its reason with the numbers that caused it (for example "over document budget: 5,120 > 4,000"), and shall offer no open action. | US-5 | component |
| AC-60 | The section shall show a summary line: "included X / budget B tokens · N skipped". | US-5 | component |
| AC-61 | When a run had no attached documents, the section shall show "No project context attached". | US-5 | component |
| AC-62 | The section shall render opened document text with no raw HTML, so the same inert behaviour as AC-13 holds. | US-5 | component |

## Edge cases

- **Clone states:** queued or cloning (AC-4); failed or missing (AC-5, AC-48); no `.md` files (AC-6).
- **Oversized, binary, non-UTF-8 and empty files:** AC-7, AC-46. Git LFS pointer `.md` files are treated as ordinary text (the pointer), a known limitation.
- **More than 500 documents:** AC-8.
- **Unusual paths** (spaces, unicode, leading `-`) work end to end: AC-15, AC-19.
- **Path attacks** (`../`, absolute paths, symlinks, unlisted paths, a resync between pin and read): AC-2, AC-19, AC-40.
- **Stale attachment:** kept and marked in the tab (AC-33), skipped as `missing` in a run (AC-46). The run does not fail.
- **Same path attached directly and through a skill, or through two skills:** deduplicated, and the first source wins (AC-41).
- **An agent that reviews several repositories:** attachments are grouped per repository (AC-28), and a run uses only the PR's repository (AC-41).
- **A context length too small for any context:** the effective total is 0, every document is skipped `over_total_budget`, and the review runs (AC-43, AC-46).
- **Invalid budget overrides:** AC-45.
- **Overlapping saves:** AC-38.
- **A PR that edits an attached spec:** the review gets the default-branch version (Non-goals).
- **Known limitations (L05):** the review path does not yet know the model's context length, so the configured total applies (AC-43 is met by its formula, unit-tested). The untrusted fence escapes only the exact closing tag; case or whitespace variants stay as text inside the block and are not escaped (AC-49), and hardening that is reviewer-core work outside this spec.

## Non-functional requirements

- **Listing latency:** p95 ≤ 3 s cold and ≤ 500 ms warm, for 500 documents at one commit, on a local dev stack.
- **Preview latency:** p95 ≤ 300 ms for a 256 KB document.
- **Run overhead:** loading project context adds ≤ 1 s p95 to run preparation with 20 attached documents.
- **Caps:**
  - 500 listed documents per commit;
  - 256 KB per document;
  - 20 attachments per agent or skill;
  - review budgets of 8,000 total and 4,000 per document by default, defined in one configuration place.
- **No LLM calls:** discovery, counting and loading make no model call.
- **Determinism:** the same attachments, commit and budget always give the same included set, order and skip reasons.
- **Authorization:** listing, preview, attachment read and save, and injection are all scoped to the caller's workspace. Each surface has a DB-backed cross-workspace test.
- **Disclosure:** document bodies are sent only to the configured model provider and only for attached documents. Bodies live only in the trace's prompt assembly, never in logs (AC-52).
- **Accessibility:** the Context tab's add, remove and reorder actions, the "Attach to…" menu and the trace rows work from the keyboard alone. Warnings never rely on colour alone (AC-25).

## Contracts and interactions

All contract changes are **additive**. They land in `server/src/vendor/shared` first, then in the client mirror.

- **Listing:** repository state (ready, cloning, unavailable), pinned commit and last sync time. For each attachable document: path, tokens, and "used by" (agent names, skill names). The not-attachable entries with their reasons, the count not listed, and totals (files, tokens).
- **Document preview:** path, pinned commit, body, tokens, GitHub URL.
- **Attachment list** for an agent or a skill: ordered entries of repository, path and position. On read, each entry also carries present or missing at the current `HEAD`, and tokens. An agent's read also returns its inherited entries with the source skill.
- **Trace:** a project-context record per decision 11 (`budget_tokens`, `included_tokens`, `skipped_tokens`, `docs[]` with `repo_id`, `path`, `commit_sha`, `content_sha256`, `tokens`, `source`, `status`, `reason?`), plus the number of calls that received the set. The existing `prompt_assembly.specs` holds the exact fenced text, and `specs_read` holds the included paths.
- **Routes:**
  - `GET /repos/:id/context` (listing);
  - `GET /repos/:id/context/file?path=` (preview);
  - `GET` and `PUT /agents/:id/context`;
  - `GET` and `PUT /skills/:id/context`.

  Invalid input is rejected before any handler logic runs. A resource outside the workspace answers not-found. The unused client re-index hook is removed; no re-index route is added.

```mermaid
sequenceDiagram
    participant Run as Review run
    participant PC as Project Context (loading operation)
    participant Git as Git adapter (pinned commit)
    participant Eng as reviewer-core
    participant Trace as Run trace
    Run->>Run: experiment run? then skip all project context
    Run->>Git: pin clone HEAD once
    Run->>PC: repo, commit, ordered attachments (agent, then enabled skills), budget
    PC->>Git: list .md blobs at commit; read listed paths only
    PC-->>Run: included docs with text plus skipped docs with reasons and provenance
    Run->>Eng: included texts in the project-context slot (fenced untrusted)
    Run->>Trace: project_context record, specs_read, prompt_assembly.specs
```

## Inputs and provenance

- Repository clone at the pinned commit `[reused: repos / Git adapter]`, read through commit-pinned listing and read operations only.
- Token counts `[deterministic: server tokenizer]`.
- Attachments `[new: persistence, workspace-scoped]`.
- Agent–skill links and the enabled flags `[reused: agents, skills]`.
- Prompt fencing and the project-context section `[reused: reviewer-core]`.
- Model context length `[reused: server model metadata, where known]`.
- `[new: 0 LLM calls]`

## Untrusted inputs

| Input | Owner | How it stays data |
| --- | --- | --- |
| Document bodies | repository authors | Fenced as untrusted, after the trusted guard (AC-49). Rendered with no raw HTML (AC-13, AC-62). Never logged (AC-52). |
| Links and images inside documents | repository authors | Images never fetched. External links open in a new tab with `noopener noreferrer`. `javascript:` links stay inert (AC-13, AC-14). |
| Paths, file and folder names | repository authors | Shown as text only. A request path must appear in the pinned listing (AC-19). URL-encoded in GitHub links (AC-15). |
| The `path` query parameter and the attachment lists in a save | the API caller | Validated against the pinned listing, the workspace and the cap (AC-19, AC-20, AC-32, AC-34, AC-36). |
| Repository owner and name in GitHub URLs | GitHub metadata | Taken from the registered repository record, URL-encoded. |
| Budget environment variables | the operator | Validated, falling back to the defaults (AC-45). |

## Deviations from the design

| Design (N6, Step 2a) | This spec | Reason |
| --- | --- | --- |
| Preview / Edit toggle; New file, New folder, Upload; "Add a spec file" | View-only preview with Open in GitHub (AC-12, AC-15). Create and upload actions removed (AC-6). | Writing into the clone is lost on the next resync and never reaches GitHub (decision 7). |
| COVERAGE ring (78) | Removed. "Used by N agents" only (AC-16). | The ring has no defined meaning for this feature, and the lab settled "used by" as a count. |
| One `.devdigest/specs/` folder | The whole repository is scanned, with exclusions (AC-1, AC-2). | Story 1 asks for all Markdown documents in the project. |
| Re-index button | Refresh at the current `HEAD`. Fetching stays with resync (AC-10). | No index or chunks exist. A second sync path would duplicate resync. |
| Footer "Indexed: 12 files · 1,240 chunks" | "N files · T tokens · at `<sha>`" (AC-9). | Documents are read whole; settled in the lab. |
| Empty-state text "Every agent reads them as grounding context." | Sentence dropped. | Only attached documents reach a reviewer, so the sentence would be false. |

## Open questions

- none

## Changelog

- 2026-12-24: First draft from the lab's five user stories, decisions 6–13 of the L05 plan, the lab's settled answers, the 40 round-1 answers (all accepted as recommended), and the human's added constraint that loading be reusable (US-6).
- 2026-12-24: Approved by the human, including AC-46 (later, smaller documents are still tried), AC-48 (`unavailable` when the clone cannot be read) and AC-56 (record kept on failed or cancelled runs).
- 2026-12-24: Clarified during planning, with the human's approval ([plan](../docs/plans/L05-project-context-plan.md) §12): AC-9 defines N and the last sync time; AC-32 checks only newly added paths, and rejects not-attachable ones; AC-50 notes the reduce step makes no model call; known limitations for AC-43 and AC-49 added under Edge cases. Status stays approved.
- 2026-12-25: AC-5 corrected, with the human's approval: the retry is "Re-clone repo" and calls the repository refresh, not the resync. Resync returns `no_clone` when no clone exists, so it could never recover a failed clone. Status stays approved.
- 2026-12-25: Implemented by PRs 6a (#107), 6b (#108) and 6c (#109). Final verification on merged `main` at `3315b5f`: 62 of 62 criteria met ([report](../docs/plans/L05-project-context-verification.md)).
