# L05 lab plan (v2): the SDD agent chain, then Project Context built with it

**Status:** approved 2026-12-24. Steps 1–3 merged (#102, #103, #104; audit in [L05-workflow-audit.md](L05-workflow-audit.md)); Step 4 SPEC-06 approved (#105); Step 5 plan approved ([L05-project-context-plan.md](L05-project-context-plan.md), #106). This is v2; it applies all 12 corrections from the external review ("approve with changes").
**Checked against:** `origin/main` at `f8bc500`, read only. No API route was called live.
**Input:** `docs/course-data/L05-spec-driven-development.md` (merged in PR #101): Part 3 (lab), Part 4 (design N6), Part 5 (spec requirements).
**Decided with you:**
- Scope is Project Context only, as in the lab video. The Onboarding Tour and the homework ("PR Why + Risk Brief") are out of scope and get their own plans later.
- The lab evidence runs on DevDigest's own PRs.
- Spec files keep the repo numbering: `specs/06-project-context.md`, Spec ID `SPEC-06`.

## Context

L05 teaches spec-driven development (SDD) on the harness we already have. The lab has two halves:

1. **The harness.**
   - Add a `spec-creator`.
   - Make the planner and the verifier take a spec.
   - Audit the chain in a fresh session.
   - Encode how a plan is executed as a `run-plan` skill.
   - Add a `workflow-retro` skill that measures a run.
2. **A real feature built with that harness: Project Context.** Markdown documents from the repository are attached to review agents and skills. They go into the review prompt, and the run trace shows them with their provenance.

The workflow is the deliverable, not only the feature. Each SDD stage runs through the new agents, and its output (spec, plan, verification, retro) is committed as evidence. No embeddings, vector store, new MCP server or document-indexing subsystem is added.

## What main already has

**Harness**
- `implementation-planner` exists under that name. It is read-only and takes a brief, not a spec.
- `plan-verifier` checks plan requirements, not spec ACs.
- `test-writer` already covers React components and hooks, so the lab's "client tests belong to nobody" gap is closed.
- `pr-self-review` exists. The lab's overlap concern with `architecture-reviewer` stays open, as in the video.
- There is no `spec-creator`, no `run-plan` and no `workflow-retro`. `specs/README.md` has a thin template.
- The only Claude-specific hook is `.claude/hooks/engineering-insights-reminder.mjs`. `AGENTS.md` is the shared, client-neutral contract.

**Project Context in the product** (the product boundary marks it "Scaffolded")
- reviewer-core already renders `specs[]` as `## Project context` and fences each document as `untrusted source="spec-<i>"`. `wrapUntrusted` escapes `</untrusted>` (`reviewer-core/src/prompt.ts:56,155-176`). **No reviewer-core change is needed.**
- The trace contract has `prompt_assembly.specs` and `specs_read: string[]` (`contracts/trace.ts:136-141`). `run-executor.ts:350` writes `specs_read: []`.
- The trace drawer already renders a Specs block and a "specs read" list when they are filled (`TraceBody.tsx:41,90`).
- The client hooks `useContextFiles` and `useReindexContext` call `/repos/:id/context*`, which does not exist (`client/src/lib/hooks/core.ts:122-137`). `client/messages/en/context.json` has the page strings, with "chunks". There is no page yet; `app-shell/helpers.ts:30` already maps `/context`.
- The `SpecFile` contract exists (`contracts/platform.ts:264`).
- Skills attach to agents through `agent_skills` (`db/schema/agents.ts:51`). `run-executor.buildSkillBlocks` (`run-executor.ts:531`) is the pattern to copy.
- `GitClient.readFile` joins the path onto the clone directory (`adapters/git/simple-git.ts:129`). That is unsafe for this feature: it does not check `../`, follows symlinks, and sees a resync in progress. `currentHead` exists (`:90`).
- `Markdown` (`client/src/vendor/ui/primitives/Markdown.tsx`) uses react-markdown with GFM and **no raw HTML** (no `rehype-raw`), so HTML in a document renders as text.
- The model context length is known only on the experiment path (`_shared/experiment.ts:135`).

## Decisions (revised)

| # | Decision | Choice |
| --- | --- | --- |
| 1 | Spec template | **Approved as was.** The course skeleton goes in `specs/README.md`: header with Spec ID, Status `draft \| approved \| implemented`, and Supersedes; EARS ACs with IDs and a verification hint each; measurable NFRs; edge cases; Contracts and interactions; Inputs and provenance in repo terms (`[reused: <module>]`, `[deterministic: <module>]`, `[new: N LLM calls]`); Untrusted inputs; Deviations from design; `[NEEDS CLARIFICATION]`. Specs 01–05 are not rewritten. |
| 2 | spec-creator writes | Tools: Read, Grep, Glob, Edit, Write. Skills: zod, onion-architecture, frontend-ui-architecture, security, mermaid-diagram. Model opus. The prompt asks it to write only `specs/**` and `<package>/specs/**`. **That is guidance, not a permission boundary.** The boundary is a deterministic check: `scripts/check-changed-paths.mjs` takes `--allow` globs and the base ref, lists every changed and untracked file, and exits non-zero on anything outside them. The orchestrator runs it after every spec-creator turn and rejects the output on failure. spec-creator asks all clarifying questions in one round, across the six categories, and ends with a self-check and a traceability rule. It may delegate to `researcher`, and reads insights only for the modules the feature touches. |
| 3 | Planner and verifier | **Approved as was.** Both take a spec path. The planner verifies requirements first, asks single or multi agent, tags every task with AC IDs and a test, and falls back to a brief when there is no spec. It stays read-only; the orchestrator saves the plan to `docs/plans/`. The verifier writes one row per AC plus the AC → task → test → commit matrix. Its report starts with **`verified_sha`** (the commit it read) and the base ref. |
| 4 | `run-plan` skill | Manual only (`disable-model-invocation: true`). Sequence: **implement → architecture review (plus security review when the plan names it) → bounded fix loop, at most two rounds → test-writer and validation routing → final plan-verifier on the final commit.** If HEAD moves after the verifier report, the report is stale: run the verifier again, limited to the changed files and the ACs they touch. **Single implementer by default.** Parallel implementers run only when the plan marks tasks independent and gives each one its owned files, AC IDs, dependencies, expected output, validation commands and merge order. Worktrees do not isolate the database or ports, so parallel implementers run hermetic checks only, and DB-backed and e2e tests run once on the merged result. Every delegation passes `run_in_background: false` (LEARNINGS 2026-12-21). |
| 5 | `workflow-retro` skill | Manual only. Output: a chat summary, plus one file per run under `docs/retros/` and a row in `docs/retros/LEDGER.md`. `scripts/retro-usage.mjs` reads the session transcript JSONL, including subagent sidechains, and reports per agent and in total: **model, input, output, cache creation and cache read tokens, tool calls, duration, agent runs, parallel wall time, fix rounds, and the verification outcome**. Cost is recorded only when a source states it. A metric the transcript lacks is printed as `unavailable`, never `0`. Persisted output holds counts, names and proposals only, never message bodies. A redaction pass removes tokens, keys, emails and absolute home paths. A hermetic test uses a synthetic JSONL that includes a nested subagent, a missing usage block and a planted secret. |
| 6 | Document source and discovery | **Revised.** All reads go through git at **one pinned commit**, never through the working tree. Two new `GitClient` port methods are added. `listFilesAt(repo, sha)` runs `git ls-tree -r -z` and returns path and mode. `readFileAt(repo, sha, path)` runs `git show <sha>:<path>` and rejects a path that is not in the listing. Discovery takes `*.md` blobs only: symlinks (mode `120000`) and submodules are excluded, and so are `node_modules/`, `vendor/`, `dist/`, `.next/` and `.claude/worktrees/`. Caps are 500 files and 256 KB per file; anything over a cap is reported. The pinned commit is the clone's `HEAD` when the request or the run starts. This removes path traversal, symlink escapes and races with a resync in one move. |
| 7 | Editing | **View only, an intentional deviation from the course design.** Writing into the clone would be lost on the next resync and never reach GitHub. SPEC-06 records the deviation in its Deviations section. Each document gets an **Open in GitHub** link (`https://github.com/<repo>/blob/<sha>/<path>`). There is no commit or push workflow. |
| 8 | Counting | **Approved as was.** Tokens of each document body, counted with `container.tokenizer`, not chunks. The footer shows files and a token total. |
| 9 | Attachments | **Approved, with details added.** Two tables, `agent_context_docs` and `skill_context_docs`, each with `workspace_id`, `agent_id` or `skill_id`, `repo_id`, `path`, `position`. Foreign keys cascade on delete of the agent, skill, repo or workspace. Unique on (owner, repo, path). The PUT replaces the whole ordered list in **one transaction**. A run on a PR receives only documents of that PR's repo. Order: the agent's documents, then those of its enabled skills in link order, deduplicated by path. Attaching does not bump agent or skill versions; the trace records what was used. |
| 10 | Injection and budget | **Revised.** `run-executor.buildContextDocs` pins `HEAD` once and reads every document at that commit. A missing path is skipped and recorded; the run never fails because of one. The budget defaults are **8,000 tokens in total and 4,000 per document**, defined in one config place and overridable by environment variables; they are not constants in code. When the model's context length is known to the server, the effective total is the smaller of the default and the context length minus the rest of the prompt, the output cap and a margin; otherwise the default applies. Documents over the budget are skipped and recorded, not cut in half. |
| 11 | Trace and provenance | **Extended.** Additive contract field `project_context: { budget_tokens, included_tokens, skipped_tokens, docs: [{repo_id, path, commit_sha, content_sha256, tokens, source: "agent" \| "skill:<id>", status: "included" \| "skipped", reason?}] }`. `specs_read` lists the included paths. `prompt_assembly.specs` already holds the exact fenced text that was sent. There is no separate snapshot store. Run logs record paths and hashes only, never document bodies. The drawer's Prompt Assembly lists each document with its tokens and opens its full text. |
| 12 | Experiments (HW2) | **Approved as was.** Experiment runs never receive project context, so frozen fingerprints stay valid. A regression test asserts that an experiment run's prompt and fingerprints are byte-identical with and without attachments. |
| 13 | Security scope (new) | Fencing helps, but it is not a guarantee. These are required: tests for an injection document (instructions, a fake `</untrusted>`, a fake system header) proving it stays inside one fence and that the trusted guard comes first; path safety via decision 6, with tests for `../`, absolute paths, a symlink, an unlisted path, and a resync between pin and read; workspace authorization on list, preview, attach and injection (a DB-backed cross-workspace test for each); explicit opt-in, with the agent's and skill's Context tab saying that attached documents are **sent to the model provider on every run** and stored in the run trace; the preview keeps the no-raw-HTML `Markdown` primitive, with a component test that `<script>`, `<img onerror>` and `javascript:` links stay inert. `security-reviewer` runs on 6a and 6b. |
| 14 | Portability (new) | The SDD rules (spec criteria, plan and verify rules, run-plan sequence, retro metrics) live once in a client-neutral doc, `docs/workflow/spec-driven-development.md`, linked from `AGENTS.md`. `.claude/agents/*.md` and `.claude/skills/*` stay thin Claude Code adapters that point to it. The scripts (`check-changed-paths.mjs`, `retro-usage.mjs`) are plain Node. No `.codex/` adapter is built in L05. |

## Work order

Work in WSL, one new worktree and one PR per Step, from a fresh `origin/main`. Never stack PRs. Leave the uncommitted changes in `aaen-dev-digest-l01-feature` alone. Steps 1 and 2 are independent. Steps 3–7 run in order, and each needs the previous one merged.

### Step 1: spec-creator, the spec template and the portable workflow doc
- `docs/workflow/spec-driven-development.md` (decision 14), and the template in `specs/README.md` (decision 1).
- `.claude/agents/spec-creator.md` (decision 2). `scripts/check-changed-paths.mjs`, with a hermetic test: allowed, outside, untracked and renamed files.
- `implementation-planner.md` and `plan-verifier.md` (decision 3).
- `.claude/agents/README.md`: catalog, diagram with spec-creator first, and status. Update the root `AGENTS.md` lists and counts, and `scripts/verify-agent-instructions.mjs` if it checks them.
- Verify with `scripts/probe-dev-agents.mjs`, after checking `claude auth status`.

### Step 2: `run-plan` and `workflow-retro`
- `.claude/skills/run-plan/SKILL.md` (decision 4).
- `.claude/skills/workflow-retro/SKILL.md`, `scripts/retro-usage.mjs` and its test, and `docs/retros/README.md` (decision 5).
- `.claude/skills/README.md` index.

### Step 3: audit the chain in a fresh session
- Run the lab's audit prompt (Part 3, step 1d) over Steps 1–2 in a new session. Record every recommendation as applied, declined or open in `docs/plans/L05-workflow-audit.md`, and apply the agreed ones in the same PR.
- Subscription usage only.

### Step 4: SPEC-06 Project Context, with spec-creator — **your approval gate**
- Inputs:
  - design N6 and the Agent and Skill Context tabs (Part 4);
  - the lab's five user stories (Part 3, step 2b);
  - decisions 6–13 as known constraints;
  - the lab's answers: stale path is skipped and recorded; "used by" is a count; no snapshot.
- I relay its one question round to you unchanged. Then `check-changed-paths.mjs --allow 'specs/**'` runs.
- Output: `specs/06-project-context.md`, with EARS ACs across server, client and contracts. It covers security, provenance, the budget and the view-only deviation. You set it to `approved`.
- Run `workflow-retro` once here.

### Step 5: implementation plan, with implementation-planner — **your approval gate**
- Input: the approved SPEC-06. Output: `docs/plans/L05-project-context-plan.md`.
- Every task carries its AC IDs, owned files, dependencies and validation commands. The plan says single agent or justified parallel, and it fixes the PR boundaries below.
- You approve it before Step 6.

### Step 6: execute with `/run-plan`, as PRs 6a → 6b → 6c

Each PR carries its own tests, derived from the ACs it implements, and does not merge without them.

**6a — Contracts, backend, migration, injection.**
- Contracts first in `server/src/vendor/shared`, then the client mirror.
- The `GitClient` methods `listFilesAt` and `readFileAt`.
- New `modules/project-context/` (routes, service, repository, a pure discovery helper). Routes:
  - `GET /repos/:id/context`: listing with tokens, `used_by`, totals, skipped items and the pinned SHA;
  - `GET /repos/:id/context/file?path=`;
  - ordered list routes `GET` and `PUT` for `/agents/:id/context` and `/skills/:id/context`.
- The migration (decision 9). `buildContextDocs` with the budget and the trace field.
- Tests:
  - unit: discovery, caps, dedup and order, budget, stale path;
  - integration (DB-backed): scoping on every route, transactional reorder, cascade deletes;
  - security (decision 13);
  - the experiment regression (decision 12).
- Reviews: `security-reviewer` and `architecture-reviewer`.

**6b — UI.**
- The `repos/[repoId]/context/` page (N6): list, Preview, Open in GitHub, "Used by N agents", files and tokens footer, empty state. Plus a sidebar link.
- A Context tab in `AgentEditor` and on the skill page: add, remove, reorder, per-document and total tokens, and the provider notice.
- `context.json`: chunks replaced by tokens. Remove the unused reindex hook.
- Prompt Assembly → Project Context in `TraceBody`, with provenance.
- Tests: component tests for each, plus the inert-HTML test, and API-hook integration with mocked fetch.
- Reviews: `architecture-reviewer` and `security-reviewer`.

**6c — Cross-component verification and docs.**
- e2e: attach a document in the UI and see it listed with tokens. The agent-browser has no LLM, so injection is proven by the 6a tests.
- Docs: `server/docs/review-runs.md`, `reviewer-core/docs/prompt-assembly.md`, a module README, and the product boundary row set to Operational.
- The **final `plan-verifier` against SPEC-06 on the merged `main`**, with `verified_sha`, committed as `docs/plans/L05-project-context-verification.md`.

### Step 7: lab evidence ("Your task") — **your approval gate for the paid run**
- Resync DevDigest's index. Attach `TESTING.md` to the reviewer closest to test quality.
- **One paid review run** on one DevDigest PR, with your go-ahead. It shows inclusion, Prompt Assembly, the token count and provenance in the trace. Record the run id and its cost.
- Skipped and stale documents are proven by the 6a tests, not by a second paid run.
- `workflow-retro` over the whole L05 build, recording what to cut (models, agents, stages).
- `docs/plans/L05-lab-evidence.md`. README L05 row: "Lab done".

## Verification (done when)

- [ ] spec-creator and the updated planner and verifier pass `probe-dev-agents.mjs`. `verify-agent-instructions.mjs` and the `check-changed-paths.mjs` test pass.
- [ ] `run-plan` and `workflow-retro` are manual only. `retro-usage.mjs` reports `unavailable` for missing metrics, and its fixture's secret is redacted.
- [ ] The audit doc lists every recommendation with its outcome.
- [ ] SPEC-06 is `approved`, with no open `[NEEDS CLARIFICATION]`. Every AC maps to a task and a test in the approved plan.
- [ ] Each PR 6a–6c carries the tests for its ACs, passes the `AGENTS.md` validation routing and CI, and has its reviews recorded.
- [ ] The final verifier report marks every SPEC-06 AC `met`, with `verified_sha` equal to the merged `main` it read.
- [ ] Security tests pass: injection fence, path safety, cross-workspace on all four surfaces, inert HTML.
- [ ] The experiment regression test shows identical prompts and fingerprints.
- [ ] The paid run's trace lists the attached document as `included`, with `commit_sha`, `content_sha256` and tokens, and its full text opens.
- [ ] The retro ledger records per-agent tokens, cache, tool calls, duration and models for the L05 build.
- [ ] Findings worth keeping are in `LEARNINGS.md` or `INSIGHTS.md`.

## Risks

- **SDD overhead.** Opus planners and reviewers are costly. Step 3 and the retros may move a reviewer to Sonnet; any such change is recorded.
- **Spec drift.** A gap found in Step 6 goes back into SPEC-06 first, with a changelog line, then into code.
- **Model obedience.** Fencing lowers prompt-injection risk but does not remove it. Documents stay opt-in, and the trace shows exactly what was sent.
- **Clone in dev.** As in L04, set `DEVDIGEST_CLONE_DIR` to an absolute path, or the page shows the empty state.

## Needs your decision later

1. Answer spec-creator's question round, and approve SPEC-06 (Step 4).
2. Approve the implementation plan (Step 5).
3. Approve the one paid review run (Step 7).
