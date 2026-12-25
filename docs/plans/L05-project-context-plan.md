**Status:** approved 2026-12-24 by the human, with all 12 questions answered as recommended (§12).

# L05 Step 6 — Project Context (SPEC-06) implementation plan

**Spec:** [`specs/06-project-context.md`](../../specs/06-project-context.md) (SPEC-06, `Status: approved`).
**Fixed constraints:** decisions 6–13 and "What main already has" in [`L05-implementation-plan.md`](L05-implementation-plan.md). This plan cites them and does not re-derive them. Nothing in `reviewer-core/` changes.
**PRs:** 6a → 6b → 6c, merged in that order and never stacked.
**Author:** `implementation-planner` (headless, read-only; 85 turns, about 9.5 minutes, $3.62 API-equivalent as `claude -p` reported it). Saved by the orchestrator; the human's answers to the `[RESOLVED §12]` questions are recorded in §12 and override the assumptions in §1.

---

## 1. Requirements check

### Restated acceptance criteria

| ID | One line |
| --- | --- |
| AC-1 | The listing contains every `.md` blob (any letter case) at the pinned commit, hidden folders included. |
| AC-2 | Discovery excludes symlinks, submodules, `node_modules/`, `vendor/`, `dist/`, `.next/` and `.claude/worktrees/`, and never reads the working tree. |
| AC-3 | The page groups documents by folder, sorts them by path within a group, and has a path-substring filter. |
| AC-4 | While the repo is queued or cloning, the page shows "Repository is still cloning" and no list. |
| AC-5 | When the clone failed or its directory is missing, the page shows "Clone unavailable" with a "Re-clone repo" action that calls the existing repository refresh (re-clone), not the resync. |
| AC-6 | A clone with no `.md` files gets the empty-state text, a GitHub link, and no create or upload actions. |
| AC-7 | A file over 256 KB, or not valid UTF-8, goes in a "Not attachable" group with its reason and cannot be attached. |
| AC-8 | Above 500 documents, the first 500 in path order are listed and the footer says "N more not listed". |
| AC-9 | Footer: "N files · T tokens · at `<short sha>`" plus the last sync time. T sums the attachable documents. |
| AC-10 | Refresh lists again at the clone's current `HEAD` and does not fetch. |
| AC-11 | `?path=` holds the selection. With no selection, the first listed document is shown. |
| AC-12 | The preview is read-only and rendered, with no edit mode. |
| AC-13 | Raw HTML in the preview is inert text. `<script>`, `<img onerror>` and `javascript:` never execute. |
| AC-14 | A relative link goes to the GitHub blob URL at the pinned commit. An external link opens in a new tab with `noopener noreferrer`. An image is not fetched and shows its alt text. |
| AC-15 | Open in GitHub points to `…/blob/<sha>/<path>`, with the path URL-encoded (spaces, unicode, leading `-`). |
| AC-16 | "Used by N agents" counts distinct agents, direct or through a skill, disabled ones included. A popover lists the agents and, separately, the skills. |
| AC-17 | A failed listing shows an error state with Retry. |
| AC-18 | A selected path that is absent at the pinned commit shows "not found at `<short sha>`". |
| AC-19 | A preview path that is not in the pinned listing (absolute, `../`, symlink, unlisted) gets not-found, with nothing read. |
| AC-20 | Listing or preview of a repo outside the caller's workspace gets not-found. |
| AC-21 | The sidebar has a Project Context entry for the current repo, hidden when no repo is in context. |
| AC-22 | Tokens are counted on the server from the full body at the pinned commit and shown with a thousands separator. |
| AC-23 | The Context tab shows tokens per attached document and a total per repository group. |
| AC-24 | The agent's Context tab also shows, read-only, the documents inherited from its globally enabled skills, and counts them in the group totals. |
| AC-25 | Over the per-document budget, or a group over the total budget, the tab shows a "will be skipped" warning in text or an icon label, not colour alone. |
| AC-26 | The page's "Attach to…" menu appends the document to a chosen agent's or skill's list and shows the provider notice. |
| AC-27 | Agent and skill pages have a Context tab with a repo selector, browse, add, remove, reorder and a read-only preview. Saving works as in the Skills tab. |
| AC-28 | The tab groups documents by repo and has keyboard-operable up and down controls. |
| AC-29 | The tab says attached documents are sent to the model provider on every run and stored in the trace. |
| AC-30 | A save replaces the whole ordered list atomically. A failed save changes nothing. |
| AC-31 | A failed save reverts the tab to the stored list and shows a toast with the reason. |
| AC-32 | A save that adds a path absent at the current `HEAD` is rejected. |
| AC-33 | A saved path missing at the current `HEAD` stays in the list, marked "missing at `<short sha>`", with a remove action. |
| AC-34 | A save that leaves more than 20 attachments (all repos together) is rejected. |
| AC-35 | Attach, remove and reorder create no agent or skill version. Restoring a version leaves attachments unchanged. |
| AC-36 | A read or save that names an agent, skill or repo outside the workspace gets not-found and writes nothing. |
| AC-37 | Deleting an agent, skill or repo deletes its attachments. |
| AC-38 | When two saves overlap, the later one wins, and the stored list equals exactly one of the two submitted lists. |
| AC-39 | Where agent duplication exists, a duplicate does not copy attachments. |
| AC-40 | A non-experiment run pins `HEAD` once and reads every candidate at that commit. A resync during the run does not change the text. |
| AC-41 | Only the PR repo's attachments count. Order: the agent's list, then each enabled linked skill's list in link order. A repeated path is dropped, and the first occurrence sets the source. |
| AC-42 | A globally disabled skill's documents are omitted. A disabled agent run on its own still gets its own documents. |
| AC-43 | Effective total = min(configured, context length − rest of prompt − output cap − margin), floored at 0, when the context length is known. Otherwise it is the configured total. |
| AC-44 | Defaults are 8,000 total and 4,000 per document, overridable by environment variables. |
| AC-45 | An invalid override (not a positive integer, or per-document above total) falls back to the defaults with one startup warning. A run never fails because of it. |
| AC-46 | Candidates are evaluated in order. Skip reasons: `missing`, `too_large`, `not_text`, `empty`, `over_document_budget`, `over_total_budget`. Later documents are still evaluated. |
| AC-47 | A document is never truncated: it goes in whole or is skipped. |
| AC-48 | If the clone cannot be read at run start, the review continues without context and every candidate is skipped as `unavailable`. |
| AC-49 | Each included document is one untrusted fenced block after the trusted guard. Text that imitates a fence, a header or instructions stays inside its block. |
| AC-50 | In map-reduce, every map call and the reduce call get the same included set under the same budget. |
| AC-51 | An experiment run gets no context. Its prompt and fingerprints are byte-identical with and without attachments, and its trace has no record. |
| AC-52 | Run logs hold paths and content hashes, never bodies. |
| AC-53 | One reusable loading operation: (repo, commit, ordered attachments with sources, caller's total and per-document budget) → included documents with raw text plus skipped documents with a reason, each with full provenance. |
| AC-54 | The loader does not fence, write a trace or check experiment mode. Its included text equals the body at the commit. |
| AC-55 | The review run loads through that operation, with the review's effective budgets. |
| AC-56 | A completed, failed or cancelled run (after loading) persists the record: budget, included and skipped tokens, per-document provenance, status and reason, and the model-call count. `specs_read` lists the included paths. |
| AC-57 | The trace's Prompt Assembly has a Project Context section: path, source (agent or the skill's name), tokens, status, short commit. |
| AC-58 | Opening an included document shows its full text exactly as it was added to the request. |
| AC-59 | A skipped row shows its reason with the numbers that caused it, and has no open action. |
| AC-60 | Summary line: "included X / budget B tokens · N skipped". |
| AC-61 | A run with no attachments shows "No project context attached". |
| AC-62 | Opened text renders with no raw HTML, the same inert behaviour as AC-13. |

### Unclear, contradictory or hard-to-test points

1. **AC-21 conflicts with the vendored Sidebar.** `Sidebar.tsx:45-67` renders every `NAV` item unconditionally. Only `nav.ts` data may change (root `AGENTS.md`, "Do not touch"). The Sidebar does take the app's `Link` component (`ctx.Link`, `Sidebar.tsx:10`; supplied in `useShellContext.ts:62`). **Assumption:** the app's `Link` wrapper renders nothing for an href that resolves to `/repos/_/context`, so the entry is hidden without editing `vendor/ui`. `[RESOLVED §12]` Is this acceptable, or should a one-line vendored Sidebar change be authorised?
2. **AC-13/AC-14 versus decision 13.** Decision 13 says the preview "keeps the no-raw-HTML `Markdown` primitive". The vendored primitive (`client/src/vendor/ui/primitives/Markdown.tsx`) accepts no `components` or `urlTransform` props, so it cannot resolve relative links, set `target`/`rel`, or suppress images, and `vendor/ui` is frozen. **Assumption:** a feature-local renderer uses the same `react-markdown` 9 plus `remark-gfm` setup with no `rehype-raw`, so it keeps the primitive's no-raw-HTML property, and adds custom `a` and `img`. `[RESOLVED §12]`
3. **AC-50 "the reduce call".** reviewer-core's reduce step is the deterministic `reduceReviews` (`reviewer-core/src/review/run.ts:247`) and makes no model call. **Assumption:** AC-50 is met when every map call gets the identical project-context section, and `model_calls` equals the number of map calls. `[RESOLVED §12]`
4. **AC-43: the context length is never known on the review path today.** It is known only on the experiment path (`_shared/experiment.ts:135`; "What main already has"). **Assumption:** the review path passes `contextLength = null`, so the effective total is the configured total. The AC-43 formula is implemented and unit-tested as a pure function, and the rest-of-prompt count is computed only when a length is known. No model-metadata lookup is added. `[RESOLVED §12]`
5. **AC-49 fence imitations.** `wrapUntrusted` escapes only the exact string `</untrusted>` (`reviewer-core/src/prompt.ts:56-60`), and reviewer-core is out of scope. Case or whitespace variants such as `</UNTRUSTED>` or `</untrusted >` stay as literal text inside the block; structurally they are not closing fences. The test proves that the exact form is escaped, that there is one opening and one closing fence per document, and that the guard is in the system message ahead of the user message. `[RESOLVED §12]` Is that sufficient, given that reviewer-core changes are excluded?
6. **AC-39:** agent duplication does not exist (no route in `agents/routes.ts`). **Assumption:** a regression test asserts that no duplicate route exists, and nothing is implemented.
7. **AC-35 "restoring a version":** only skills have a restore (`skills/routes.ts:138`); agents have none. The test covers skill restore only.
8. **AC-32 versus AC-33.** Rejecting every saved path that is absent at `HEAD` would make reordering impossible while a stale entry exists. **Assumption:** only entries that are not already stored for that owner are checked against `HEAD`. `[RESOLVED §12]`
9. **AC-7 on save.** **Assumption:** a save that adds a not-attachable path (over 256 KB, or not text) is rejected like AC-32. `[RESOLVED §12]`
10. **AC-9 meanings.** **Assumptions:** "N files" is the number of attachable documents. "Last sync time" is the `finished_at` of the newest `done` clone, refresh or resync job for the repo (`db/schema/ops.ts:6-27`), or `null`. `[RESOLVED §12]`
11. **AC-57 skill name.** Decision 11 stores `source: "skill:<id>"` only. **Assumption:** the client resolves the name from the workspace skills list and shows "deleted skill" when the id is gone. The alternative is an additive `source_name` field in the record. `[RESOLVED §12]`
12. **AC-56 model-call count on failed or cancelled runs.** `reviewPullRequest` returns `chunks` only on success. **Assumption:** the executor counts the per-chunk `tool` events that the engine emits before each call (`run.ts:218-222`) through its existing `onEvent` hook. That is the number of calls dispatched with the set: 0 when the run fails before dispatch.
13. **AC-59 needs the per-document budget in the trace.** Decision 11's record has only `budget_tokens`. An additive `document_budget_tokens` field is added. The client derives the over-total numbers from the included documents before the skipped row.
14. **AC-53 provenance for unread documents.** For `missing`, `too_large` or `unavailable` documents, `content_sha256` and `tokens` are `null`: they were never read or counted.
15. **AC-9 / NFR "N files" versus the cold-listing latency.** Decision 6 fixes `readFileAt` = one `git show` per path. 500 spawns may break the 3 s cold p95. See Risks R2. `[RESOLVED §12]` If the measurement fails, may a batch read (`git cat-file --batch`) be added as a third port method?

---

## 2. Context

Today an agent reviews a PR from the diff, the PR text, the repo map and its skills. The repository's own Markdown documents never reach it. The prompt slot, the trace fields and some client hooks exist only as scaffolding (product boundary row "Project context / specs: Scaffolded"; "What main already has").

The intended outcome has three parts:

- A workspace-scoped **Project Context** server module. It lists a repo's `.md` blobs at one pinned commit, with exact token counts and "used by" counts, serves view-only previews, and stores ordered attachment lists per agent and per skill.
- A **reusable loading operation** that the review run calls with its own budget, and that a later capability (the homework brief) can call with a different one.
- **Injection** of the included documents as fenced untrusted text through the existing reviewer-core `specs` slot. The trace records what was included or skipped, with provenance, and the UI shows it.

Experiment runs stay untouched.

**No context pack was supplied**, so I read the files below myself.

**Curated files:**

| File | Relevant points |
| --- | --- |
| `server/LEARNINGS.md` | (1) Every route in front of a bare-repo-id facade must check workspace ownership itself (2026-12-23). (2) Use `new MockGitClient({ diff: '' })` when stored patches matter, and wait for `waitForRunTrace` before reading a trace (2026-10-19, 2026-10-14). (3) Correlated SQL subqueries must qualify outer columns (2026-10-20), which applies to the "used by" count. |
| `server/INSIGHTS.md` | When one guard covers several actors, give each a positive test. Relevant to the experiment guard (AC-51). |
| `client/LEARNINGS.md` | (1) `queryByRole("link")` being null does not prove the non-link branch: assert on the element (inert `javascript:` test). (2) The vendored `FormField` gives no accessible name. (3) Popovers must ignore scroll and focus moves that stay inside them. |
| `client/INSIGHTS.md` | (1) A test that supplies an optional prop proves only the component: check that real call sites pass it (the Context tab on both editors). (2) Check popovers in a real browser, not only in jsdom. |
| root `LEARNINGS.md` | (1) Contracts change server-side first, and the client mirror lags (`adapters.ts`, `trace.ts`). (2) A fresh worktree needs `npm ci` in `reviewer-core/` before the server typecheck and the hermetic suite. (3) Squash-merging stacked PRs causes trouble, so never stack. |
| root `INSIGHTS.md` | Nothing new beyond the above. |

**Source read and why:**

- `server/src/modules/reviews/run-executor.ts`: the injection point and the trace builders. `buildPromptInput` is shared with the experiment path and its preview (`:233`, `:423`, `:449-509`); the failure trace is `traceFromBuffer` (`:636-669`).
- `reviewer-core/src/review/run.ts` and `reviewer-core/src/prompt.ts`: how specs reach map calls; that reduce makes no call; the fencing.
- `server/src/adapters/git/simple-git.ts` and `server/src/vendor/shared/adapters.ts:373-396`: the `GitClient` port.
- `server/src/platform/config.ts`: the configuration place.
- `server/src/db/schema/{agents,repos,ops,context}.ts`: foreign keys and job rows. `context.ts` holds no attachment tables.
- `server/src/modules/_shared/agent-skill-links.ts`: the lock and replace pattern, and the version bump to avoid.
- `server/src/modules/agents/{routes,repository}.ts`, `server/src/modules/repo-intel/routes.ts` and `server/src/modules/index.ts`: patterns and registration.
- `client/src/lib/hooks/core.ts:122-137`, `client/messages/en/context.json`, `TraceBody.tsx`, `SkillsTab.tsx`, `AgentEditor.tsx`, `SkillEditor.tsx`, `vendor/ui/{nav.ts,shell/Sidebar.tsx,shell/NavItem.tsx,primitives/Markdown.tsx}`, `components/app-shell/{helpers.ts,nav-sections.test.ts}`: the client surfaces.
- `scripts/e2e.sh`: hermetic mode sets no clone directory, which matters for 6c.

---

## 3. Existing code to reuse

| What | Where |
| --- | --- |
| Fencing and the `## Project context` section (no change) | `reviewer-core/src/prompt.ts:56-60,155-176`; slot passthrough `reviewer-core/src/review/run.ts:65,149-165` |
| Pinned `HEAD` | `server/src/adapters/git/simple-git.ts:90` (`currentHead`) |
| Pattern for the new port methods | `simple-git.ts:105-112` (`diffNameOnly` via `raw`) |
| Mock git to extend | `server/src/adapters/mocks.ts:258` (`MockGitClient`) |
| Lock, then replace in one transaction | `server/src/modules/_shared/agent-skill-links.ts:39-56` (`lockAgent`, `linkedSkillIds`). Do **not** reuse `writeAgentSkills` (`:74-106`): it bumps versions, which AC-35 forbids. |
| Enabled-skill link order for runs (AC-41/42) | `server/src/modules/agents/repository.ts:245-260` (`enabledSkillsForPrompt`) |
| Pattern for best-effort prompt enrichment | `run-executor.ts:531-542` (`buildSkillBlocks`) |
| Workspace ownership check before a repo-id facade | `server/src/modules/repo-intel/routes.ts:36-42` (`ownedRepoId`) |
| Request tenancy | `server/src/modules/_shared/context.ts:14` (`getContext`) |
| Zod params | `server/src/modules/_shared/schemas.ts` (`IdParams`) |
| Token counting | `server/src/platform/container.ts:137` (`container.tokenizer`, `Tokenizer.count`) |
| SHA-256 helper | `server/src/modules/_shared/experiment.ts` (`sha256`, imported at `run-executor.ts:12`) |
| Re-clone for AC-5's action | `POST /repos/:id/refresh` (`repos/routes.ts:38`, re-queues the clone job) and its client hook `useRefreshRepo` in `client/src/lib/hooks/core.ts` |
| Save model to copy (optimistic, revert on error, up/down buttons with `aria-label`) | `client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab.tsx:41-69,150-151` |
| Tab wiring | `AgentEditor.tsx:14-23` (`?tab=`); `SkillEditor.tsx:15-37` |
| Trace rendering | `TraceBody.tsx:39-51` (specs read), `:90-92` (specs block); `PromptBlock`, `PromptModalBody` |
| Active-key mapping already handles `/context` | `client/src/components/app-shell/helpers.ts:30` |
| DB test helpers | `server/test/helpers/pg.ts` (`startPg`), `server/test/helpers/runs.ts` (`waitForPrRuns`, `waitForRunTrace`) |

---

## 4. Execution mode

**Single implementer (recommended).** The 6a tasks form one dependency chain: contracts → git adapter, config and schema → module → injection. A2, A3 and A4 own disjoint files, but each is small, and A5 needs all three. Splitting them would buy little time and add worktree and merge overhead, and the database is not isolated between worktrees.

In 6b, B2, B3 and B4 depend on B1's hooks. B2 and B3 also share `context.json` and the attachment hooks. The orchestrator confirms the mode with the human.

---

## 5. Tasks

The validation commands assume `npm ci` has run in `reviewer-core/` in the worktree (root `LEARNINGS.md`, 2026-10-13 and 2026-12-21).

### PR 6a

#### A1 — Contracts: server first, then the client mirror

- **AC:** 9, 15, 16, 22, 33, 46, 53, 56 (shapes only); the contract basis for 1–62.
- **Files owned:**
  - `server/src/vendor/shared/contracts/project-context.ts` (new)
  - `server/src/vendor/shared/contracts/trace.ts`
  - `server/src/vendor/shared/adapters.ts` (the `GitClient` interface only)
  - `server/src/vendor/shared/index.ts`
  - their mirrors under `client/src/vendor/shared/`
- **Depends on:** none.
- **Behaviour:** the additive shapes in §6. Mirror into the client **only these additions**. Do not resync unrelated drift in `adapters.ts` or `trace.ts`; record it as an insight candidate if found.
- **Skills:** `zod`, `typescript-expert`.
- **Expected output:** `server` typecheck fails only where `GitClient` implementers lack the new methods (A2 fixes that). The client typecheck passes.
- **Validation:**
  - `cd server && pnpm typecheck` (expect only the A2-pending errors)
  - `cd client && pnpm typecheck`

#### A2 — Commit-pinned Git reads (decision 6)

- **AC:** 1, 2, 19, 40; the unusual-paths edge case.
- **Files owned:**
  - `server/src/adapters/git/simple-git.ts`
  - `server/src/adapters/mocks.ts` (the `MockGitClient` methods only)
  - `server/test/git-pinned-reads.test.ts` (new)
- **Depends on:** A1.
- **Behaviour:**
  - `listFilesAt(repo, sha)` runs `git ls-tree -r -z --long <sha>` through simple-git's `raw` (argument array, no shell). It returns `{ path, mode, type, oid, size }` and validates `sha` as a 40- or 64-character hex string first.
  - `readFileAt(repo, sha, path)` checks that `path` is a regular blob entry (mode `100644` or `100755`) in `listFilesAt(repo, sha)`, cached per `(repo, sha)`. Otherwise it throws a typed not-found error without spawning `git show`. It then reads the bytes with `showBuffer([<sha>:<path>])` and returns a `Buffer`; the module decides whether the bytes are UTF-8.
  - `MockGitClient` gets in-memory, configurable `listFilesAt` and `readFileAt`.
- **Skills:** `security`, `typescript-expert`.
- **Expected output:** a hermetic test against a real temporary repository (`git init` in `os.tmpdir()`) with:
  - hidden folders, mixed-case `.MD`, a symlink, and a submodule gitlink (`update-index --cacheinfo 160000,…`);
  - names with spaces, unicode and a leading `-`;
  - rejected `../x.md`, `/etc/passwd` and unlisted-path reads, each with no `git show` spawned;
  - a pin at commit 1, then a new commit plus `reset --hard`, after which `readFileAt` at the pinned sha still returns the commit-1 text.
- **Validation:**
  - `cd server && pnpm typecheck`
  - `pnpm exec vitest run test/git-pinned-reads.test.ts`

#### A3 — Budget configuration: one place

- **AC:** 44, 45.
- **Files owned:**
  - `server/src/platform/config.ts`
  - `server/src/app.ts` (one boot-time warning log)
  - `server/.env.example` (two commented variables)
  - `server/test/project-context-config.test.ts` (new)
- **Depends on:** none.
- **Behaviour:**
  - `config.ts` gains the exported defaults `PROJECT_CONTEXT_DEFAULTS = { totalTokens: 8000, perDocumentTokens: 4000 }`. The margin and output-cap constants for AC-43 sit next to them in the same file.
  - `loadConfig` reads `DEVDIGEST_CONTEXT_TOTAL_TOKENS` and `DEVDIGEST_CONTEXT_DOC_TOKENS`. A value that is not a positive integer, or a per-document value above the total, makes **both** values fall back to the defaults and adds one entry to a new `AppConfig.configWarnings: string[]`. `loadConfig` never throws for these variables.
  - `AppConfig.projectContext = { totalTokens, perDocumentTokens }`.
  - `buildApp` logs each `configWarnings` entry once, at `warn` level, at startup.
  - These are the only budget literals in the codebase. Every consumer reads `container.config.projectContext`.
- **Skills:** `zod`, `fastify-best-practices`.
- **Expected output:** a unit test over `loadConfig` covering the defaults, a valid override, `"0"`, `"-5"`, `"1.5"`, `"abc"` and per-document above total (each gives the defaults plus exactly one warning), and an empty string (gives the defaults with no warning).
- **Validation:**
  - `cd server && pnpm typecheck`
  - `pnpm exec vitest run test/project-context-config.test.ts`

#### A4 — Schema and migration (decision 9)

- **AC:** 30, 34, 37, 38 (storage basis).
- **Files owned:**
  - `server/src/db/schema/project-context.ts` (new)
  - `server/src/db/schema.ts` (one re-export line)
  - the generated `server/src/db/migrations/0013_*.sql`, `meta/_journal.json` and `meta/0013_snapshot.json`, written by `pnpm db:generate`, never by hand
- **Depends on:** none.
- **Behaviour:** see §6.
- **Skills:** `drizzle-orm-patterns`, `postgresql-table-design`.
- **Expected output:** one generated migration that only creates tables and indexes. Schema and migration land in one commit.
- **Validation:**
  - `cd server && pnpm typecheck`
  - `pnpm db:generate` (check the SQL creates only two tables plus their indexes)
  - the orchestrator runs `pnpm db:migrate` on the dev DB

#### A5 — `modules/project-context/`: discovery, listing, preview, attachments, loading operation

- **AC:** 1, 2, 5 (state), 7, 8, 9 (data), 10, 15, 16, 19, 20, 22, 26 (server), 30, 32, 33, 34, 35, 36, 37, 38, 39, 41, 46, 47, 53, 54.
- **Files owned** (all new unless marked), under `server/src/modules/project-context/`:
  - `constants.ts`: caps of 500 files, 256 KiB and 20 attachments, and the excluded prefixes
  - `discovery.ts` (pure)
  - `budget.ts` (pure): candidate selection and `effectiveTotalBudget`
  - `candidates.ts` (pure): order and deduplication
  - `github-url.ts` (pure)
  - `loader.ts`: the AC-53 operation
  - `repository.ts`
  - `service.ts`
  - `routes.ts`
  - `server/src/modules/index.ts` (existing file: one import and one entry)
- **Tests** (new): `server/test/project-context-discovery.test.ts`, `project-context-loader.test.ts`, `project-context-routes.it.test.ts`.
- **Depends on:** A1, A2, A3, A4.
- **Behaviour:**
  - **Discovery** filters `listFilesAt` entries:
    - only blob type with mode `100644`/`100755` (this drops `120000` symlinks and `160000` gitlinks);
    - the name matches `/\.md$/i`;
    - no path segment prefix in the excluded set: `node_modules/`, `vendor/`, `dist/`, `.next/` at any depth, and `.claude/worktrees/`;
    - sorted by path (byte order, so the result is deterministic);
    - the first 500 kept, the rest counted as `not_listed_count`;
    - `size` over 256 KiB gives `too_large` without a read.
  - **Bodies** are decoded with `new TextDecoder('utf-8', { fatal: true })`. A decode failure or a NUL byte gives `not_text`.
  - **Tokens** are `container.tokenizer.count(body)`, cached in memory by blob `oid` (bounded LRU) so warm listings stay fast. Listing reads use bounded concurrency (8).
  - **Repo state:**
    - `cloning` when a `clone` job for this repo is `queued` or `running`;
    - `unavailable` when the newest clone job `failed`, or when `currentHead` throws, or when the clone directory is missing;
    - otherwise `ready`.
  - **Listing** (`GET /repos/:id/context`): workspace check first (LEARNINGS 2026-12-23), then pin `currentHead`, then discovery and counts. `used_by` comes from one query: distinct agents with a direct attachment, union agents linking a skill that holds the document. Disabled agents and skills are included, and outer columns are qualified (LEARNINGS 2026-10-20). Refresh is the same GET with no fetch.
  - **Preview** (`GET /repos/:id/context/file?path=`): Zod query `path` (1–4096 characters), workspace check, pin, then `path` must be in the **discovery** listing (an unlisted or excluded path, a symlink or a traversal gives 404 before any read), then read, count and build `github_url`.
  - **GitHub URL:** `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`.
  - **Attachments** (`GET`/`PUT /agents/:id/context` and `/skills/:id/context`):
    - The body schema rejects more than 20 entries and duplicate `(repo_id, path)` pairs with 422, before the handler (AC-34).
    - The service runs one transaction. It locks the owner row `FOR UPDATE` (as in `lockAgent`) so overlapping saves serialise and the later one wins (AC-38). It checks that the owner and every `repo_id` are in the workspace, else 404 with nothing written (AC-36).
    - Only entries not already stored are validated against that repo's discovery listing at the current `HEAD`: absent gives a 422 `path_not_found`, not attachable gives a 422 `not_attachable` (AC-32; assumptions 8 and 9).
    - It then runs delete-all plus insert with `position = index`. Owner version columns are never touched (AC-35).
    - A read returns `present` and `tokens` at each repo's current `HEAD`. For agents it also returns `inherited` from globally enabled linked skills, in link order (AC-24). It also returns `repos[]` and the configured `budget`.
  - **Candidate builder** (pure): the agent's documents for the PR repo, then each enabled linked skill's documents in link order. The first occurrence of a path wins and keeps its source (`agent` or `skill:<id>`) (AC-41).
  - **Loader** `loadProjectContext({ git, tokenizer }, { repo, commitSha, attachments: [{ path, source }], budget: { totalTokens, perDocumentTokens } })` evaluates in order:
    1. absent → `missing`
    2. over 256 KiB → `too_large`
    3. not UTF-8 → `not_text`
    4. 0 tokens → `empty`
    5. over the per-document budget → `over_document_budget`
    6. `included + tokens > total` → `over_total_budget`
    7. otherwise include it whole and keep going.

    It returns `{ included: [{ repo_id, path, commit_sha, content_sha256, tokens, source, text }], skipped: [{ …, reason }] }`. It does no fencing, no trace write and no experiment check (AC-54). A clone read failure is surfaced to the caller as a typed error; the caller maps it to `unavailable`.
  - **`effectiveTotalBudget(configured, contextLength | null, restTokens, outputCap, margin)`** is pure, per AC-43.
  - **AC-39:** no duplicate route exists. The integration test asserts that the registered routes contain no agent duplicate or copy route.
- **Skills:** `fastify-best-practices`, `drizzle-orm-patterns`, `security`, `zod`.
- **Expected output:**
  - Registered routes, rejected input before handlers, 404 outside the workspace.
  - Unit and DB-backed tests as in §7.
  - If `routes-smoke.it.test.ts` enumerates registered routes, the new routes are covered there or in the new it test. The implementer checks this, and reports it rather than editing that file unless it fails.
- **Validation:**
  - `cd server && pnpm typecheck`
  - `pnpm exec vitest run test/project-context-discovery.test.ts test/project-context-loader.test.ts`
  - `pnpm exec vitest run test/project-context-routes.it.test.ts` (Docker)

#### A6 — Injection into review runs, budget, trace record

- **AC:** 40, 41, 42, 43, 48, 49, 50, 51, 52, 55, 56, 58 (server half).
- **Files owned:**
  - `server/src/modules/reviews/run-executor.ts`
  - `server/test/project-context-injection.test.ts` (new)
  - `server/test/project-context-runs.it.test.ts` (new)
  - `server/test/experiments.it.test.ts` (one added case)
- **Depends on:** A5.
- **Behaviour:**
  - `runOneAgent` builds `promptInput` as today.
  - **Only when `experiment` is undefined**, it calls a new `buildContextDocs(workspaceId, repo, agent, promptInput, runLog)`:
    1. Read the candidates from the A5 repository.
    2. Pin `git.currentHead(repo)` once. On failure, skip every candidate as `unavailable` and continue (AC-48).
    3. Compute the effective total (assumption 4: `contextLength` is null, so it equals the configured total).
    4. Call `loadProjectContext` with `container.config.projectContext` (AC-55).
    5. Set `promptInput.specs = included.map(d => d.text)`, only when non-empty.
  - `previewExperiment` and the experiment branch never call it, so `buildPromptInput` stays byte-identical for experiments (AC-51).
  - Any unexpected loader or DB error degrades to no context, with a log line (server `AGENTS.md`, graceful degradation).
  - Live Log lines hold counts, paths, short shas and `content_sha256` only, never `text` (AC-52).
  - `model_calls` is counted in the `onEvent` wrapper by the engine's per-chunk `tool` events (assumption 12).
  - **Trace:** the success trace adds `project_context` and sets `specs_read = included paths`. `traceFromBuffer` gets an optional record argument, so failed and cancelled runs that are past loading persist it too (AC-56). `failAll`, the pre-work failure, has no record.
  - No reviewer-core change.
- **Skills:** `security`, `typescript-expert`.
- **Expected output:** see §7.
- **Validation:**
  - `cd server && pnpm typecheck`
  - `pnpm exec vitest run test/project-context-injection.test.ts`
  - `pnpm exec vitest run test/project-context-runs.it.test.ts test/experiments.it.test.ts` (Docker)

#### A7 — 6a documentation (before 6a's verification)

- **AC:** none directly; it documents 1–20, 30–56 (server).
- **Files owned:** `server/README.md` (API map: the five routes and the two environment variables) and `server/docs/README.md` (index line, if the module docs are listed there).
- **Depends on:** A5, A6.
- **Expected output:** accurate route table and environment variables. The product-boundary row stays for 6c.
- **Validation:** check that every relative link resolves.

### PR 6b

#### B1 — Client data layer

- **AC:** 10, 17, 27, 30, 31 (client side); removes the unused re-index hook.
- **Files owned:**
  - `client/src/lib/hooks/project-context.ts` (new): `useContextListing`, `useContextFile`, `useAgentContext`, `useSetAgentContext`, `useSkillContext`, `useSetSkillContext`
  - `client/src/lib/hooks/core.ts`: delete `useContextFiles` and `useReindexContext`, and the now-unused imports
  - `client/src/lib/hooks/project-context.test.tsx` (new)
- **Depends on:** 6a merged.
- **Behaviour:**
  - TanStack Query hooks through `src/lib/api.ts`.
  - Setters `PUT` the whole list and invalidate the owner's query and the listing (for "used by").
  - Refresh is `refetch`.
- **Skills:** `react-best-practices`, `react-testing-library`.
- **Expected output:** with fetch mocked, the tests show the hooks call the right URLs, send the right `PUT` body, and invalidate after a save. `grep -r "context/reindex" client/src` finds nothing.
- **Validation:**
  - `cd client && pnpm typecheck && pnpm lint`
  - `pnpm exec vitest run src/lib/hooks/project-context.test.tsx`

#### B2 — Project Context page, preview, "Attach to…", sidebar entry

- **AC:** 3–18, 21, 22, 26.
- **Files owned:**
  - `client/src/app/repos/[repoId]/context/page.tsx` (new, thin)
  - `client/src/app/repos/[repoId]/context/_components/ContextPage/{ContextPage.tsx,ContextPage.test.tsx,helpers.ts,helpers.test.ts,styles.ts}`
  - `client/src/app/repos/[repoId]/context/_components/DocPreview/{DocPreview.tsx,DocPreview.test.tsx}`
  - `client/src/app/repos/[repoId]/context/_components/UsedByPopover/UsedByPopover.tsx`
  - `client/src/app/repos/[repoId]/context/_components/AttachMenu/AttachMenu.tsx`
  - `client/messages/en/context.json`: rewritten. "chunks" becomes tokens; the edit, reindex and `.devdigest/specs/` strings and the "Every agent reads them…" sentence go.
  - `client/src/vendor/ui/nav.ts`: data only. Add `{ key: "context", label: "Project Context", icon: <an existing IconName>, href: "/repos/:repoId/context" }` under WORKSPACE.
  - `client/src/components/app-shell/nav-sections.test.ts`
  - `client/src/components/app-shell/hooks/useShellContext.ts`: a `Link` wrapper that renders nothing for `/repos/_/context` (assumption 1)
  - `client/src/components/app-shell/hooks/useShellContext.test.tsx` (new, or the nearest existing test)
- **Depends on:** B1.
- **Behaviour:**
  - **States:** cloning (AC-4); unavailable, with a "Re-clone repo" action that calls `useRefreshRepo` (AC-5); empty, with the spec's text, a GitHub link and no create or upload (AC-6); error with Retry (AC-17).
  - **List:** grouped by folder, sorted, with a filter (AC-3). A "Not attachable" group shows reasons (AC-7). The footer shows files, tokens, short sha, last sync and "N more not listed" (AC-8, AC-9).
  - **Selection:** `?path=`, defaulting to the first document (AC-11).
  - **Preview:** read-only (AC-12), built with `react-markdown` plus `remark-gfm` and no `rehype-raw` (assumption 2):
    - a custom `a`: a relative link is resolved against the document's folder into the pinned-sha blob URL; an external link gets `target="_blank" rel="noopener noreferrer"`; `javascript:` and other unsafe schemes are inert, through react-markdown's `urlTransform`;
    - a custom `img` renders its `alt` as text and never sets `src` (AC-13, AC-14);
    - Open in GitHub uses the server's `github_url` (AC-15);
    - "not found at `<sha>`" on 404 (AC-18).
  - **"Used by N agents"** opens a keyboard-operable popover (AC-16).
  - **"Attach to…"** is a menu, keyboard-operable, of agents and skills. It reads the owner list, appends, saves, and shows the provider notice (AC-26).
  - **Tokens** are formatted with a thousands separator through next-intl number formatting (AC-22).
- **Skills:** `next-best-practices`, `react-best-practices`, `react-testing-library`, `security`.
- **Expected output:** component and helper tests as in §7, including the inert-HTML test.
- **Validation:**
  - `cd client && pnpm typecheck && pnpm lint`
  - `pnpm exec vitest run src/app/repos/[repoId]/context src/components/app-shell`

#### B3 — Context tab on agent and skill pages

- **AC:** 22–25, 27–29, 31, 33.
- **Files owned:**
  - `client/src/components/project-context/ContextTab/{ContextTab.tsx,ContextTab.test.tsx,helpers.ts,styles.ts}` (new; shared by both editors)
  - `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, plus its `TABS` constant file
  - `client/src/app/skills/_components/SkillEditor/SkillEditor.tsx`, plus its `SKILL_TABS` constant file
  - `client/messages/en/agents.json`, `client/messages/en/skills.json` (tab labels)
  - `client/messages/en/context.json` (a `tab.*` section; shared with B2, which runs first)
- **Depends on:** B1; B2 for the shared preview component and `context.json`.
- **Behaviour:**
  - A repository selector to browse attachable documents and add them; remove; up and down buttons with `aria-label` (AC-27, AC-28); a read-only preview through `DocPreview`.
  - Groups per repo with per-document tokens and a group total. The agent tab also shows the inherited read-only rows, counted in the total (AC-23, AC-24).
  - A "will be skipped" text or label warning against `budget` (AC-25).
  - The provider and trace notice (AC-29).
  - A "missing at `<sha>`" marker with a remove action (AC-33).
  - Optimistic save with revert and a toast with the server's reason on error (AC-30, AC-31), as in `SkillsTab`.
  - Both real call sites render the tab (client `INSIGHTS.md` 2026-10-19).
- **Skills:** `react-best-practices`, `react-testing-library`.
- **Expected output:** component tests as in §7.
- **Validation:**
  - `cd client && pnpm typecheck && pnpm lint`
  - `pnpm exec vitest run src/components/project-context src/app/agents src/app/skills`

#### B4 — Trace: Prompt Assembly → Project Context

- **AC:** 57–62.
- **Files owned:**
  - `…/RunTraceDrawer/_components/ProjectContextSection/{ProjectContextSection.tsx,ProjectContextSection.test.tsx,helpers.ts}` (new)
  - `…/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`
  - `…/TraceBody/TraceBody.test.tsx`
  - `client/messages/en/runs.json`
- **Depends on:** B1 (types only).
- **Behaviour:**
  - Rows show path, source (agent, or the skill name resolved through `useSkills`, with a "deleted skill" fallback; assumption 11), tokens, status and short commit (AC-57).
  - An included row opens its exact block. `helpers.ts` splits `prompt_assembly.specs` on the `<untrusted source="spec-<i>">…\n</untrusted>` fences. This is unambiguous, because `wrapUntrusted` escapes any inner `</untrusted>`. The i-th included document maps to `spec-i`, and the text is shown in a `<pre>` or the existing `PromptModalBody`, so it is never rendered as HTML (AC-58, AC-62).
  - A skipped row shows its reason and numbers, for example `over document budget: 5,120 > 4,000`, using `document_budget_tokens` and for over-total the running included sum. It has no open action (AC-59).
  - Summary line (AC-60). "No project context attached" when the record is absent or has no documents (AC-61).
- **Skills:** `react-testing-library`, `security`.
- **Validation:**
  - `cd client && pnpm typecheck && pnpm lint`
  - `pnpm exec vitest run src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer`

#### B5 — 6b documentation (before 6b's verification)

- **Files owned:** `client/README.md` (route map: the `/repos/[repoId]/context` page, the Context tabs, and the endpoints they use) and `client/docs/README.md` (only if it indexes screens).
- **Depends on:** B2–B4.
- **Validation:** check that every relative link resolves.

### PR 6c

#### C1 — e2e coverage (no LLM)

- **AC:** 1, 9, 21, 22, 26, 27 (journey proof).
- **Files owned:**
  - `scripts/e2e.sh`, **non-`--serve` mode only**: export a fresh `mktemp -d` `DEVDIGEST_CLONE_DIR` and build a fixture git repository at `<dir>/<owner>/<name>` for the seeded repo, with two committed `.md` files, one in `.devdigest/`. The `--serve` branch (`:70-74`) stays untouched.
  - `e2e/specs/15-project-context.flow.json` (new)
  - `e2e/specs/written/15-project-context.md` (new prose spec, derived from the flow)
- **Depends on:** 6b merged.
- **Behaviour:** open the sidebar entry, see both documents with token counts and the footer, attach one to a seeded agent through "Attach to…", open that agent's Context tab, and see it listed with its tokens.
- **Validation:**
  - `cd e2e && npm run typecheck && npm run e2e:hermetic`

#### C2 — Remaining docs and spec status

- **Files owned:**
  - `server/docs/review-runs.md` (the context step, budget, skip reasons, trace record, experiment exclusion)
  - `reviewer-core/docs/prompt-assembly.md` (the specs slot is now filled by the studio; no engine change)
  - `server/src/modules/project-context/README.md` (new module README)
  - `docs/ai-context/01_PRODUCT_BOUNDARY.md` (row → Operational)
  - `docs/architecture/00_ARCHITECTURE_OVERVIEW.md` (the new module in the run flow)
  - `specs/06-project-context.md` (`Status: implemented` and one changelog line; the only spec edit)
  - `specs/README.md` (index status, if listed)
- **Depends on:** C1.
- **Validation:** check that every relative link resolves, and re-read each cited `path:line` on the merged tree (root `LEARNINGS.md`, 2026-10-20).

#### C3 — Final plan-verifier on merged `main`

- **AC:** all 62.
- **Files owned:** `docs/plans/L05-project-context-verification.md`, saved by the orchestrator.
- **Depends on:** 6c merged to `main`.
- **Expected output:** `verified_sha` equal to the merged `main`, and every AC `met`.
- **Where it lands:** the report is committed with the Step 7 evidence PR, because a report on merged `main` cannot be part of 6c itself (§12, answer 12). Each PR's own verifier pass inside `/run-plan` still runs before that PR opens.

---

## 6. Contracts and migrations

### Server contracts

All in `server/src/vendor/shared`, all additive.

**1. `adapters.ts` — the `GitClient` port gains:**

- `listFilesAt(repo, sha): Promise<{ path; mode; type: 'blob' | 'tree' | 'commit'; oid; size: number | null }[]>`
- `readFileAt(repo, sha, path): Promise<Buffer>`

`readFile` stays for its existing callers.

**2. New `contracts/project-context.ts`:**

- `ContextRepoState = 'ready' | 'cloning' | 'unavailable'`
- `ContextSkipReason = 'missing' | 'too_large' | 'not_text' | 'empty' | 'over_document_budget' | 'over_total_budget' | 'unavailable'`
- `ContextListing`:
  - `repo_id`, `state`, `commit_sha | null`, `last_synced_at | null`
  - `docs[]`: `{ path, tokens, github_url, used_by: { agents: [{ id, name }], skills: [{ id, name }] } }`
  - `not_attachable[]`: `{ path, reason: 'too_large' | 'not_text', size_bytes }`
  - `not_listed_count`, `totals: { files, tokens }`
- `ContextFilePreview`: `{ path, commit_sha, body, tokens, github_url }`
- `ContextFileQuery`: `{ path: string(1..4096) }`
- `ContextAttachmentInput`: `{ repo_id: uuid, path: string(1..4096) }`
- `PutContextBody`: `{ docs: ContextAttachmentInput[] (max 20, no duplicate (repo_id, path)) }`
- `ContextAttachments`:
  - `entries[]`: `{ repo_id, path, position, present, tokens | null }`
  - `inherited[]`: `{ repo_id, path, skill_id, skill_name, present, tokens | null }` (empty for skills)
  - `repos[]`: `{ repo_id, full_name, state, commit_sha | null }`
  - `budget`: `{ total_tokens, per_document_tokens }`

**3. `contracts/trace.ts`:**

- `ProjectContextDoc`: `{ repo_id, path, commit_sha, content_sha256: string | null, tokens: int | null, source: 'agent' | /^skill:<uuid>$/, status: 'included' | 'skipped', reason?: ContextSkipReason }`
- `ProjectContextRecord`: `{ budget_tokens, document_budget_tokens, included_tokens, skipped_tokens, model_calls, docs: ProjectContextDoc[] }`
- `RunTrace.project_context: ProjectContextRecord.nullish()`. Historical traces still parse.

**4. `index.ts`:** export the new file.

### Client mirror

The same additions, copied into `client/src/vendor/shared/` **after** the server copy, in the same PR (6a). The existing `SpecFile` and `IndexStatus` stay; they are unused by this feature and removing them would not be additive.

### Migration

**Yes, one migration is needed.** No existing table stores attachments: `context.ts` holds only `code_chunks`, `symbols`, `references` and `onboarding`. Generate it with `pnpm db:generate` from the new `db/schema/project-context.ts`:

- `agent_context_docs`:
  - `id` uuid PK
  - `workspace_id` → `workspaces` on delete cascade
  - `agent_id` → `agents` on delete cascade
  - `repo_id` → `repos` on delete cascade
  - `path` text not null
  - `position` int not null
  - `created_at`
  - unique `(agent_id, repo_id, path)`
  - index `(workspace_id, repo_id)` for "used by"
- `skill_context_docs`: the same, with `skill_id` → `skills` on delete cascade, and unique `(skill_id, repo_id, path)`.

It only creates tables, so it touches no existing user data.

---

## 7. Tests

**Server, hermetic:**

| File | What it proves | ACs |
| --- | --- | --- |
| `git-pinned-reads.test.ts` | Real temp repo: hidden folders, `.MD`, symlink and gitlink excluded, unusual names readable, `../`, absolute and unlisted paths rejected with no spawn, resync after pin returns the pinned text. | 1, 2, 19, 40 |
| `project-context-discovery.test.ts` | Exclusions; 501 entries give 500 plus `not_listed_count` 1 in path order; over 256 KiB gives `too_large` without a read; invalid UTF-8 and NUL give `not_text`; tokens equal `tokenizer.count(body)` (same name, different bodies give different counts); GitHub URL encoding for spaces, unicode and leading `-`. | 1, 2, 7, 8, 15, 22 |
| `project-context-loader.test.ts` | Candidate order and dedup with the first source winning; skills of another repo ignored; every skip reason in order, and later smaller documents still included; no truncation (included text equals the body byte for byte; skipped documents carry no text); **a 1,000 / 300 budget** produces skips computed against those numbers; `effectiveTotalBudget` for null, large, small and negative cases (floor 0); determinism over two calls; the loader output has no fence markers and the loader never touches a trace or experiment config. | 41, 43, 46, 47, 53, 54 |
| `project-context-config.test.ts` | Defaults, overrides, invalid values each giving one warning, empty string. | 44, 45 |
| `project-context-injection.test.ts` | An injection document (instructions, a fake `</untrusted>`, a fake `## System` header) through the loader and `assemblePrompt`: one opening and one closing `spec-0` fence, the inner close escaped, the guard in the system message; a map-reduce `reviewPullRequest` with a stub LLM over three files gets an identical `## Project context` section in every call. | 49, 50 |

**Server, DB-backed:**

| File | What it proves | ACs |
| --- | --- | --- |
| `project-context-routes.it.test.ts` | Listing in each state (ready, cloning via a queued clone job, unavailable via a missing directory or failed job); refresh after a local commit shows the new sha and the git `sync`/`fetch` spy is not called; `used_by` with a disabled agent, a disabled skill and a two-skill overlap counted once; preview 404 for unlisted, `../`, absolute and symlink paths (a `readFileAt` spy is not called); **cross-workspace 404 on listing, preview, and agent and skill GET and PUT**, with nothing written; PUT atomic (a failing insert leaves the old list); 21 entries give 422; a new absent path gives 422 while an existing stale entry can be kept and reordered; a missing entry reads `present: false`; agent and skill `version` unchanged after a PUT, and skill restore leaves attachments; cascade on agent, skill and repo delete; two concurrent PUTs leave exactly one submitted list; no agent duplicate route is registered. | 1, 5, 10, 16, 19, 20, 26, 30, 32, 33, 34, 35, 36, 37, 38, 39 |
| `project-context-runs.it.test.ts` | Mock git delegating to a real temp repo, `diff: ''` (LEARNINGS 2026-10-19), `waitForRunTrace`. It covers: a git wrapper that commits and resets right after `currentHead`, so the run text is still the pinned version; a disabled skill's documents omitted; a disabled agent run alone gets its own documents; an unreadable clone means the run completes with every document `unavailable`; a captured pino logger plus `trace.log` hold no body sentinel and do hold the hash; a spy shows the loader called with `config.projectContext`; the record persisted on done, failed (provider error after loading) and cancelled; `specs_read` equals the included paths; `model_calls` equals the number of files for a map-reduce agent; `prompt_assembly.specs` block i equals `wrapUntrusted('spec-i', body)`. | 40, 42, 48, 50, 52, 55, 56, 58 |
| `experiments.it.test.ts` (one added case) | The same experiment slot preview and run, with and without attachments: identical prompt messages, identical `non_skill_fingerprint` and `skill_fingerprint`, and no `project_context` in the trace. | 51 |

**Client** (component tests, fetch mocked):

| File | What it proves | ACs |
| --- | --- | --- |
| `project-context.test.tsx` (hooks) | URLs, `PUT` body, invalidation, refetch on Refresh. | 10, 30 |
| `ContextPage.test.tsx` | Grouping and filter; cloning, unavailable plus "Re-clone repo" (`useRefreshRepo` called, resync hook not called), empty (exact text, GitHub link, no create or upload buttons), error plus Retry; "Not attachable" with reason and no attach control; footer text and "N more not listed"; `?path=` selection and the default first document; Refresh refetches; "Used by" popover agents and skills by keyboard; "Attach to…" appends and shows the notice; token formatting "1,240 tokens". | 3–11, 16, 17, 22, 26 |
| `DocPreview.test.tsx` | Read-only (no textbox or edit control); **inert HTML**: `<script>` not in the DOM as an element, `<img onerror>` with no `img` element, a `javascript:` link with no `href` attribute, asserted on the element and not only through `queryByRole` (client `LEARNINGS.md`, 2026-12-21); relative link resolves to the blob URL; external link has `target` and `rel`; image renders alt text with no `src`; Open in GitHub href; "not found at `<sha>`". | 12, 13, 14, 15, 18 |
| `helpers.test.ts` (page) | Folder grouping, sort, relative-URL resolution with `..`, encoding. | 3, 14, 15 |
| `nav-sections.test.ts` and `useShellContext.test.tsx` | The NAV entry exists; the `Link` wrapper renders nothing for `/repos/_/context` and renders the link with a repo. | 21 |
| `ContextTab.test.tsx` | Rendered from both editors; repo selector; add, remove, reorder by keyboard (up and down buttons); per-document and group totals including inherited rows; "will be skipped" as text or label; provider notice; error reverts plus toast with the reason; "missing at `<sha>`" plus remove. | 22–25, 27–29, 31, 33 |
| `ProjectContextSection.test.tsx` | Rows with the source skill name; open an included document shows its exact block text in a `<pre>` (with `<script>` inside it staying text); skipped row reason with numbers and no open button; summary line; "No project context attached". | 57–62 |

**e2e:** `15-project-context.flow.json` covers the journey (AC-1, 9, 21, 22, 26, 27). Injection is proven by the 6a tests, because the e2e browser agent runs without an LLM.

---

## 8. PR boundaries

1. **6a** — A1 → A2 → A3 → A4 → A5 → A6 → A7. It carries every server unit, DB-backed, security and experiment-regression test listed above.
   - **Validation routing on the merged result:**
     - `server`: typecheck, hermetic, and `.it.test`
     - `client`: typecheck, lint, test (for the contract mirror)
     - **`reviewer-core` and `mcp`: typecheck and test**, because both alias `server/src/vendor/shared` and their CI path filters fire (`.github/workflows/reviewer-core.yml:14`, `mcp.yml:15`)
   - The migration is applied with `pnpm db:migrate`.
2. **6b** — B1 → B2 → B3 → B4 → B5, cut from `main` after 6a merges. Client routing.
3. **6c** — C1 → C2, cut from `main` after 6b merges. Routing: e2e, plus a docs link check. After merge, run C3 on `main`.

---

## 9. Reviews required

The spec's Untrusted inputs section is not empty, so `security-reviewer` is required on every PR by the workflow rule.

| PR | architecture-reviewer | security-reviewer |
| --- | --- | --- |
| **6a** | Yes | Yes: routes, data access, prompt assembly, Git path handling |
| **6b** | Yes | Yes: renders untrusted document bodies, links and paths |
| **6c** | Yes | Yes, light scope: the `scripts/e2e.sh` change must not affect `--serve`, and the docs must not overstate security |

---

## 10. Traceability

| AC | Tasks | Tests |
| --- | --- | --- |
| 1 | A2, A5, B2, C1 | git-pinned-reads, discovery, routes.it, e2e 15 |
| 2 | A2, A5 | git-pinned-reads, discovery |
| 3 | B2 | ContextPage, page helpers |
| 4 | A5, B2 | ContextPage, routes.it (state) |
| 5 | A5, B2 | ContextPage, routes.it |
| 6 | B2 | ContextPage |
| 7 | A5, B2 | discovery, ContextPage |
| 8 | A5, B2 | discovery, ContextPage |
| 9 | A5, B2, C1 | ContextPage, e2e 15 |
| 10 | A5, B1, B2 | routes.it, hooks, ContextPage |
| 11 | B2 | ContextPage |
| 12 | B2 | DocPreview |
| 13 | B2 | DocPreview (inert HTML) |
| 14 | B2 | DocPreview, page helpers |
| 15 | A5, B2 | discovery, DocPreview, page helpers |
| 16 | A5, B2 | routes.it, ContextPage |
| 17 | B2 | ContextPage |
| 18 | B2 | DocPreview |
| 19 | A2, A5 | git-pinned-reads, routes.it |
| 20 | A5 | routes.it (cross-workspace) |
| 21 | B2, C1 | nav-sections, useShellContext, e2e 15 |
| 22 | A5, B2, B3, C1 | discovery, ContextPage, ContextTab, e2e 15 |
| 23 | B3 | ContextTab |
| 24 | A5, B3 | ContextTab, routes.it (inherited read) |
| 25 | B3 | ContextTab |
| 26 | A5, B2, C1 | ContextPage, routes.it, e2e 15 |
| 27 | B3, C1 | ContextTab, e2e 15 |
| 28 | B3 | ContextTab |
| 29 | B3 | ContextTab |
| 30 | A4, A5, B1 | routes.it, hooks |
| 31 | B1, B3 | ContextTab |
| 32 | A5 | routes.it |
| 33 | A5, B3 | routes.it, ContextTab |
| 34 | A1, A5 | routes.it |
| 35 | A5 | routes.it |
| 36 | A5 | routes.it (cross-workspace) |
| 37 | A4, A5 | routes.it |
| 38 | A5 | routes.it |
| 39 | A5 | routes.it (no duplicate route) |
| 40 | A2, A6 | git-pinned-reads, runs.it |
| 41 | A5, A6 | loader |
| 42 | A6 | runs.it |
| 43 | A3, A5, A6 | loader (`effectiveTotalBudget`) |
| 44 | A3 | config |
| 45 | A3 | config |
| 46 | A5 | loader |
| 47 | A5 | loader |
| 48 | A6 | runs.it |
| 49 | A6 | injection |
| 50 | A6 | injection, runs.it |
| 51 | A6 | experiments.it |
| 52 | A6 | runs.it |
| 53 | A5 | loader (1,000 / 300) |
| 54 | A5 | loader |
| 55 | A6 | runs.it (spy) |
| 56 | A1, A6 | runs.it |
| 57 | B4 | ProjectContextSection |
| 58 | A6, B4 | runs.it, ProjectContextSection |
| 59 | A1, B4 | ProjectContextSection |
| 60 | B4 | ProjectContextSection |
| 61 | B4 | ProjectContextSection |
| 62 | B4 | ProjectContextSection |

Every AC has at least one task and one test.

---

## 11. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | **Injection through a document.** Fencing is not a guarantee, and fence variants are not escaped (assumption 5). | Documents are opt-in with a visible notice; the trace shows the exact text; injection test (AC-49); security review on 6a and 6b. |
| R2 | **Cold listing of 500 files at one `git show` each** may exceed the 3 s p95. | `ls-tree --long` sizes skip large files without reading them; bounded concurrency; token cache by blob `oid` for warm listings. The implementer measures 500 synthetic files in the A5 test log. If it fails, raise open question 15 rather than add a port method on their own. |
| R3 | **The run path grows.** `buildPromptInput` is shared with the experiment path. | Context loads only in the non-experiment branch of `runOneAgent`; the experiment regression test (AC-51) checks it. |
| R4 | **Tenancy gaps** on a new repo-id route. | Ownership check before any Git call (LEARNINGS 2026-12-23); a cross-workspace test on every surface. |
| R5 | **Wrong "used by" counts** from unqualified SQL. | Use the query builder with qualified outer columns (LEARNINGS 2026-10-20); the DB-backed test has the overlap cases. |
| R6 | **Flaky run tests** from reading the trace before it is saved. | `waitForRunTrace` (LEARNINGS 2026-10-14). |
| R7 | **The react-markdown 9 raw-HTML behaviour** may drop HTML rather than show it as text, which would break AC-13's "as inert text". | The inert-HTML test asserts the visible text. If HTML is dropped, add a small local rehype step that turns `raw` nodes into text nodes. No `rehype-raw`. |
| R8 | **`scripts/e2e.sh`** is shared with the HW2 `--serve` path. | Change only the non-serve branch; the security and architecture reviews check that `--serve` is byte-unchanged. |
| R9 | **Contract-mirror drift** (root `LEARNINGS.md`). | Mirror only the new additions; the client typecheck runs in 6a. |
| R10 | **The context-length branch is untested end to end**, because no source exists yet (assumption 4). | Pure-function unit test; documented as a known limitation in `server/docs/review-runs.md` (6c). |
| R11 | **Clone dir mismatch across worktrees in dev** makes the page show "unavailable" (LEARNINGS 2026-10-14). | Documented in the module README; Step 7 sets an absolute `DEVDIGEST_CLONE_DIR`. |

---

## 12. Resolved questions

The human accepted the recommended answer to each question on 2026-12-24. These answers override the assumptions in §1.

| # | Question | Decision |
| --- | --- | --- |
| 1 | AC-21: hiding the sidebar entry | Hide it through the app-supplied `Link` wrapper in `useShellContext.ts`. No `vendor/ui` change. |
| 2 | AC-13/14: the preview renderer | A feature-local `react-markdown` + `remark-gfm` renderer with **no `rehype-raw`**, custom `a` and `img`. It keeps the no-raw-HTML property decision 13 asks for. |
| 3 | AC-50: "the reduce call" | Met when every map call gets the identical set; the reduce step makes no model call. SPEC-06 AC-50 is clarified. |
| 4 | AC-43: model context length | The review path passes `contextLength = null` in L05, so the configured total applies. The formula is unit-tested; the gap is a known limitation (SPEC-06 Edge cases, R10). |
| 5 | AC-49: fence variants | The exact `</untrusted>` escape is accepted for L05, with reviewer-core unchanged. Case and whitespace variants are a known limitation (SPEC-06 Edge cases, R1); hardening `wrapUntrusted` is separate later work, because it changes every prompt, experiment fingerprints included. |
| 6 | AC-32/33 and AC-7 on save | Only paths **newly added** to an owner's list are checked against `HEAD`, so a stale entry can still be kept and reordered. A newly added path that is not attachable is rejected too. SPEC-06 AC-32 is clarified. |
| 7 | AC-9: footer terms | "N files" is the number of attachable documents; "last sync" is when the newest successful clone or resync job finished, or none. SPEC-06 AC-9 is clarified. |
| 8 | AC-57: the skill's name | Resolved on the client from the workspace skills, with a "deleted skill" fallback. No `source_name` field. |
| 9 | Contract fields beyond decision 11 | Accepted: `document_budget_tokens`, `model_calls`, and nullable `content_sha256` / `tokens` for documents that were never read. All additive. |
| 10 | Cold-listing latency | If the measured cold p95 breaks 3 s, a batched blob read at the same pinned commit (`git cat-file --batch`) may be added as a third `GitClient` method. That is a recorded deviation from decision 6, allowed only after a failed measurement. |
| 11 | Product-boundary row | Stays "Scaffolded" until 6c sets it to Operational. |
| 12 | Where C3's report lands | Committed with the Step 7 evidence PR (see C3). |
| 13 | AC-5: the retry (added 2026-12-25) | "Re-clone repo" calls `POST /repos/:id/refresh` through `useRefreshRepo`, which queues the clone job again. The resync returns `no_clone` without a clone, so it cannot recover a failed one. SPEC-06 AC-5 is corrected. |

---

**Insight candidates (for the orchestrator):**

- The vendored `Sidebar` renders every `NAV` item, so "hide an entry without a repo" cannot be done through `nav.ts` data alone. The app-supplied `ctx.Link` is the only hook outside `vendor/ui`. Evidence: `client/src/vendor/ui/shell/Sidebar.tsx:10,45-67`; `NavItem.tsx:21`.
- The vendored `Markdown` primitive takes no `components` or `urlTransform` props, so it cannot control links or images. Any feature that renders untrusted Markdown with link or image rules needs its own renderer. Evidence: `client/src/vendor/ui/primitives/Markdown.tsx:6-36`.
- In hermetic mode, `scripts/e2e.sh` sets no `DEVDIGEST_CLONE_DIR`, so the server falls back to `server/.env` or `~/.devdigest/workspace`. That is not hermetic for any clone-dependent flow. Evidence: `scripts/e2e.sh:70-74`, where only the `--serve` branch exports it.