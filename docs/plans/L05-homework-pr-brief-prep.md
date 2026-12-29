# L05 homework preparation: PR Why + Risk Brief

**Status:** ready to start. The start gate passed on 2026-12-25.
**Checked against:** `origin/main` at `208c5bb` and the local dev database (read
only). No API route or model was called.
**Assignment:** the LMS page "Домашнє завдання 05", kept outside this repository
with its screenshots. `docs/course-data/L05-spec-driven-development.md` says that
no L05 assignment was found; this page is that assignment.

## What this document is, and is not

The assignment requires `spec.md` and `plan.md` to be **written by the agents**,
not by hand. So this is neither. It holds the start gate, the order of work, the
facts found in the code, and the input for `spec-creator`.

## The homework in short

One **PR Brief** block on the Overview tab. A **Generate brief** button makes one
model call and shows:
- a summary of what the PR does and why;
- **Risk areas**, each with a title and a file;
- **Review focus**, a list of `file:line` and a reason, where a click opens that
  file in Files changed.

Intent and Blast Radius stand beside it. The model gets prepared facts, never the
diff code. The brief is cached and can be regenerated. It is built through
`spec-creator → implementation-planner → run-plan → plan-verifier`.

**To submit:** an open PR in the fork with a description, and a 1–3 minute video.
All P1 items must be met and visible in the video. P2 and P3 do not block.

## Start gate

Checked on 2026-12-25 at `208c5bb`:

- [x] Lab Step 6 is merged (PRs #107, #108, #109).
- [x] Lab Step 7 is merged (PR #110), and the README L05 row says "Lab done".
- [x] The lab session is idle, with no open L05 PR.
- [x] CI on `main` is green.

What the lab changed for this work:

- **Document loading is reusable**, as requested. `loadProjectContext` in
  `modules/project-context/loader.ts` takes a repo, a commit, an ordered list and
  the caller's own budget. It returns included and skipped documents. It does no
  fencing, so the brief must fence the text itself.
- `ProjectContextService.candidatesForRun` returns the documents of **one agent**,
  including those of its enabled skills. The brief has no agent, so it must combine
  several (gap 5).
- `brief.ts` is unchanged, and its two copies are identical.
- The next free spec number is **07**.

Open PR #100 edits many docs. If it merges first, update this branch from `main`.

## Facts from the code

| Topic | What the assignment says | What this fork has |
| --- | --- | --- |
| Blast route | `GET /pulls/:id/blast` | `GET /pulls/:id/blast-radius`, with `BlastService.forPull`. **No UI**, so the Overview needs a small Blast Radius card. `client/messages/en/blast.json` has labels. |
| Intent | `getIntent` in the reviews repository | A full module, `modules/intent/`, with freshness checks. `IntentCard` is on Overview and derives intent on first open. |
| Smart Diff | Role groups, if built | **Not built.** Use the plain statistics from `pr_files`. |
| Contract | Add `summary` and `review_focus` to `PrBrief` | Same. Both copies of `brief.ts` are identical today. `PrBrief` also requires `intent`, `blast` and `history`, so missing data has no valid form yet. Nothing uses `PrBrief` at runtime, so it is safe to change. |
| Cache | Table `pr_brief` | Exists with `pr_id` and `json`, and is empty. No migration is needed. |
| Model | `resolveFeatureModel(…, 'risk_brief')` | Exists. The default is OpenAI `gpt-4.1`, and this machine has **no OpenAI key**: PR #3's intent failed with `OPENAI_API_KEY is not configured`. No model override is stored. |
| Model call | One `completeStructured` | It repairs invalid JSON by calling again, up to 2 more times by default. |
| Labels | `client/messages/en/brief.json` | Exists. It has no text yet for the button, summary, review focus or missing data. |
| Go to file | Missing | Missing. A `FileCard` over 200 changed lines starts closed and has no anchor. `setParam` in `page.tsx` changes one query key at a time, so tab, file and line must be set together. |
| Attached documents | Documents attached to the reviewer | `loadProjectContext`, see [Start gate](#start-gate). Reading needs the repository clone. |
| Linked issue | An input | `identifyLinkedIssue` finds it from closing keywords. Reading the issue text needs a GitHub call. |

`modules/intent/` is the closest pattern for the whole feature: a view that never
bills, a rate-limited generation, one shared in-flight call per revision, a guard
so an older result never replaces a newer one, and a failed run that keeps the
previous result.

## Design gaps, with a recommended answer

`spec-creator` asks all its questions in one round. These are the ones to expect.

| # | Question | Recommended answer |
| --- | --- | --- |
| 1 | The model must name a **line** but never sees the code. Where do lines come from? | The server sends changed line ranges per file, computed from the patches as numbers only. Text after `@@` in a hunk header is code, so it is removed. |
| 2 | What if the model returns a line outside those ranges? | Move it to the nearest changed line of that file. If the file has no known lines, keep the file and show no line number. |
| 3 | Which files may appear? | Risks: files of the PR or of the blast map. Review focus: **PR files only**, because a click must open Files changed. This is stricter than the assignment. |
| 4 | What if every item is dropped? | Show the summary, "no notable risks", and how many items were removed. |
| 5 | Which attached documents, when a brief has no agent? | Documents attached to **enabled** agents for this repo, without duplicates, in agent order. |
| 6 | What is the input budget? | **8,000 tokens** for the whole request, counted by `container.tokenizer`, with at most 3,000 for documents. The lab's own document budget is also 8,000, so it must not be reused here. |
| 7 | What is cut first? | Whole documents, then the issue text, then the description, then the file list with a count of omitted files. The spec fixes the order, and the response lists what was cut. |
| 8 | What does "exactly one call" mean if JSON repair runs? | One `completeStructured` call with at most one repair. The log records the call, the number of attempts, tokens and cost. |
| 9 | Does Generate also derive a missing intent? | No, that would be a second call. It uses the cached intent, or reports it as missing or stale. |
| 10 | When is a brief stale? | When the PR head SHA or the prompt version differs. It stays visible with a "stale" badge and is not regenerated automatically. |
| 11 | What is stored? | Summary, risks, review focus, head SHA, prompt version, model, tokens, cost, time, and the inputs used, missing or cut. Intent and Blast Radius stay in their own live cards. |
| 12 | What if generation fails? | The previous brief stays, with the error shown. |
| 13 | Two clicks at once? | One shared call per PR revision. |
| 14 | Can review findings be an input? | No. The assignment does not list them. The design screenshot shows such details, but this model has no source for them. |
| 15 | Which P3 items? | Verdict banner, expandable risk, click on a risk, "File not in this PR's diff", skeleton, and labels from `brief.json`. Prior PRs are out. |

**Untrusted text:** the PR title and description, issue text, file paths, intent
text and attached documents. All of it is fenced with `wrapUntrusted`. The output
is shown as text, never as HTML.

## Input for `spec-creator`

Paste this after the start gate, in a session opened in the homework worktree:

> Use the spec-creator agent for the L05 homework feature "PR Why + Risk Brief".
> `Round: 1`. Read `docs/plans/L05-homework-pr-brief-prep.md`: "The homework in short", "Facts
> from the code", "Design gaps" and "Acceptance map" are the requirements and
> constraints. The design screenshots are at the paths I give you. Expected file:
> `specs/07-pr-brief.md`. Out of scope: Smart Diff, Prior
> PRs, the Onboarding Tour, publishing to GitHub, and changes to the review prompt.
> Return your question round first, and write no file yet.

## Order of work

**One branch, one PR, left open.** The lab merges several PRs; the homework needs
one open PR that contains the spec, the plan and the code, in that commit order.

**Exceptions to the lab's rules.** The SDD workflow merges an approved spec and
plan to `main` before a build, and `run-plan` creates its own worktree. The
assignment wants both files inside the submitted PR, so here they stay on
`feat/l05-pr-brief`, committed before the code, and `run-plan` works in this
worktree. Its gate only reads the `**Status:** approved` lines, so it passes. Tell
it about both exceptions when you start it, and mention them in the PR description.

**Lessons from the lab's retro.** Each lab build needed three fix rounds or a CI
fix. Give the implementer the acceptance criteria checklist at the start, keep
timing checks out of the default tests, and run the e2e suite against the
production build (`SERVE=0`) before pushing.

| Step | What happens | You |
| --- | --- | --- |
| 1. Worktree | **Done:** `/home/dmitri/projects/aaen-dev-digest-l05-homework`, branch `feat/l05-pr-brief` from `208c5bb`, with this file committed. Open a **new Claude session in that folder**. | |
| 2. Spec | `spec-creator` asks its questions, then writes the spec. `check-changed-paths.mjs` checks what it touched. | **Answer, then approve** |
| 3. Plan | `implementation-planner` turns the spec into `docs/plans/L05-pr-brief-plan.md`. Ask for one PR and a single implementer. | |
| 4. Cross-model review | Codex reviews the plan against the spec, read only. A short note records the model, what it found, and what was accepted or declined. | **Approve the plan** |
| 5. Commit | The spec and plan are committed and pushed **before any code**. Open the PR as a draft. | |
| 6. Build | You type `/run-plan docs/plans/L05-pr-brief-plan.md --spec specs/07-pr-brief.md`; Claude cannot start that skill. The plan must name `security-reviewer`. | **Start it** |
| 7. Verify | `plan-verifier` on the final commit, with no open requirement. The report is saved as `docs/plans/L05-pr-brief-verification.md`. | |
| 8. Demo data | **First remind Dmitri to choose the two models in Settings** (see [Demo setup](#demo-setup)). Then set the clone path, import the demo PR, attach a document, generate once. | **Choose the models, approve paid calls** |
| 9. Evidence | `/workflow-retro` with the cost report, PR description, video, then mark the PR ready. | **Record and submit** |

If the demo in Step 8 leads to a code change, the verifier report is out of date and must
be run again on the new commit.

### Tests the plan must contain

- **Pure:** line ranges from patches, header text removed, budget and cut order,
  dropping invented files, moving a line, missing-data list.
- **No code leak:** a unique marker string inside a patch never appears in the
  recorded model request. A positive control puts the same marker in the
  description and finds it.
- **DB-backed:** workspace scoping; GET never calls a model; a second GET after
  generation returns the same brief; a new head SHA marks it stale; a failure keeps
  the old brief; two parallel POSTs make one call. The mock must use the provider
  that `risk_brief` resolves to, or the test proves nothing.
- **Component:** empty, loading, ready, stale, failed and partial states; a click
  opens a file that starts closed.
- **e2e:** a seeded brief on PR #482, and a click that lands on the file. No model.

## Demo setup

Neither ready-made PR is suitable: PR #482 has no stored patches or index, and PR
#3 is one added file with no blast radius.

**Recommended: PR #91** (7 files, +854). It changes `repo-intel`, a shared helper,
so it should have callers. Import it, open it once, and confirm it has callers and
line ranges. **Fallback: PR #51** (3 files). It changes the API rate limit and has
a linked issue.

- In Settings, choose an OpenRouter model for both **Risk Brief** and **PR Review ·
  Intent**. Without this, both fail for lack of a key.
- The lab resynced the index on 25 December (`3315b5f6`).
- Set `DEVDIGEST_CLONE_DIR` in this worktree's `server/.env` to
  `/home/dmitri/projects/aaen-dev-digest-l01-feature/server/clones`, where the clone
  is. Otherwise the attached documents cannot be read.
- PR #91 is listed in the database but has no stored files until it is opened once.
- Attach a small document to an enabled agent. `specs/05-blast-radius.md` is about
  1,900 tokens and concerns the code that PR #91 changes.
- Paid calls: one intent and two briefs (generate and regenerate). Add one review
  if the PR has none and you want the verdict banner.

**Video:** Generate → the finished brief → click a focus item → reload → the spec,
plan and verifier report → one sentence on why the model gets facts: *the code
gathers facts cheaply and checkably, and the model only explains them.*

## Acceptance map

| Level | Requirement | Covered by |
| --- | --- | --- |
| P1 | Generate button when there is no brief | Component, e2e |
| P1 | Summary, Risk areas, Review focus; Intent and Blast beside them; missing data named | Component; gaps 9 and 11 |
| P1 | Every risk has a title and file; every focus item has `file:line` and a reason | Contract; gaps 1 and 2 |
| P1 | No invented paths | Pure tests; gap 3 |
| P1 | A click opens Files changed at the file | Component, e2e |
| P1 | A reload shows it at once; a button regenerates it | DB-backed, video |
| P1 | Agent-written spec and plan in the PR | Steps 2, 3 and 5 |
| P1 | Open PR with description and video | Step 9 |
| P2 | Spec and plan committed before code | Step 5 |
| P2 | Cross-model review note | Step 4 |
| P2 | Verifier report with nothing open | Step 7 |
| P2 | One model call, visible in logs | Gap 8 |
| P2 | Within budget, no hunk bodies | Gap 6, leak test |
| P2 | Validated output; both contract copies updated | Contract tests |
| P2 | Model from `risk_brief` | DB-backed |
| P2 | Cache tied to the SHA | Gap 10 |
| P2 | The click scrolls to the line | Component |
| P3 | Items in gap 15, plus the retro and cost report | Component, Step 9 |

## Risks

- **A focus item with no line.** P1 asks for `file:line`. Binary or very large
  files have no patch, so rank files with known lines first.
- **Weak briefs.** With only facts, a model may write general risks. The attached
  document, blast map and intent matter most. Judge this on the demo PR, and change
  the prompt, not the "no diff code" rule.
- **Intent may time out** on a large PR; it did on PR #2 after 35 s. This is another
  reason for a small demo PR.

## Needed from you

1. **Reminder, before the demo (Step 8):** in Settings, choose an OpenRouter model
   for **Risk Brief** and **PR Review · Intent**. Both default to OpenAI, and there
   is no OpenAI key. The session running Step 8 must raise this before any paid call.
2. When the plan review (Step 4) is due, the session asks you to run `codex login`
   in WSL. The review sends the spec and plan to OpenAI.
3. Approve the paid calls when Step 8 is ready.
