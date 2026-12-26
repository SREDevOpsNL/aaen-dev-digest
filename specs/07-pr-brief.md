# PR Why + Risk Brief

**Spec ID:** SPEC-07 · **Status:** implemented · **Supersedes:** —
**Packages touched:** server (new brief capability, existing PR import code, model adapters, demo seed), client, shared contracts (`@devdigest/shared`, both copies, including the adapter contract), e2e. Probably reviewer-core too, for the one-request rule on OpenRouter; the plan confirms it.
**Related:** [preparation notes](../docs/plans/L05-homework-pr-brief-prep.md) (this spec wins where they differ) · [SPEC-03 Intent](03-intent-layer.md) · [SPEC-05 Blast Radius](05-blast-radius.md) · [SPEC-06 Project Context](06-project-context.md) · [product boundary](../docs/ai-context/01_PRODUCT_BOUNDARY.md) row "PR Why + Risk Brief" (Operational)

## Problem and user

A reviewer who opens a pull request must work out alone what it does, why it
exists, what could go wrong and where to start reading. DevDigest already holds
most of the facts: the intent, the blast radius, file statistics, the
description, the linked issue and the project's own documents. Nothing brings
them together.

The PR Brief makes **one** model call over those prepared facts and shows a
summary, risk areas, and a short list of places to read first. Code gathers the
facts cheaply and checkably; the model only explains them. The diff code is
never sent.

The brief points at exact lines of a revision, so the stored files and the head
SHA must describe the same commit. Today they can disagree, so this spec also
fixes that.

## Goals / Non-goals

**Goals**
- One PR Brief block on the Overview tab: summary, Risk areas, Review focus, beside the Intent and Blast Radius cards.
- At most one request to the model provider per generation, within a fixed token budget, with no diff code.
- Every file is real, and every Review focus item opens the exact line in Files changed.
- Say plainly what was missing, cut, omitted or out of date.
- **PR snapshot (bounded change to existing code):** stored files and head SHA agree, or the disagreement is known.

**Non-goals**
- Smart Diff, Prior PRs, the Onboarding Tour, publishing to GitHub, and any change to the review prompt.
- Creating or refreshing an intent as part of Generate.
- Using review findings as an input.
- A Tree/Graph switch in the Blast Radius card.
- Regenerating a brief automatically, or keeping a history of briefs.
- Changing how any other feature retries its model calls.
- Making reviews or intent refuse to run on a disagreeing snapshot. They only see a head SHA that is correct sooner (see [Effects](#effects-on-other-readers-of-the-head-sha)).
- Changing the experiment fixture PRs.

## User stories

- US-1: As a reviewer, I want a short summary of what a PR does and why, so that I understand it before I read code.
- US-2: As a reviewer, I want its main risk areas with their files, so that I know what could go wrong.
- US-3: As a reviewer, I want a list of places to read first that opens the exact line, so that I start where it matters.
- US-4: As a reviewer, I want Intent and Blast Radius beside the brief, so that I can check it against its sources.
- US-5: As a reviewer, I want to know what was missing, cut, omitted or out of date, so that I do not trust the brief too much.
- US-6: As the workspace owner, I want each generation to be one bounded, logged request to the model I chose, so that cost is predictable.
- US-7: As the workspace owner, I want diff code kept out and other people's text treated as data, so that the brief cannot leak code or be steered.
- US-8: As a reviewer, I want the stored files to belong to the shown commit, so that a brief and its lines describe one real revision.
- US-9: As a new user or tester, I want the demo PR to have a working brief, so that I can try it without a key.

## Terms

- **Snapshot:** the stored files, patches, commits, description and statistics of a PR, together with the **snapshot SHA**, the commit those files belong to.
- **Known head:** the newest head SHA DevDigest has learned for the PR.
- **Agreeing:** the snapshot SHA is known and equals the known head.
- **Fingerprint:** a hash of the PR title, description, and file list with added and deleted counts.
- **Generation start:** the moment a generation fixes the snapshot it works from.
- **Displayed number:** the one number the diff viewer shows on a row: the new-side number, or the old-side number for a deleted row.
- **Added row / deleted row / context row:** a row the diff adds, removes, or shows unchanged.
- **Shown diff:** the files of the snapshot the open page has loaded, and that snapshot's head SHA.

## Acceptance criteria (EARS)

### Generating and showing

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-1 | While a PR has no stored brief, the Overview tab shall show a **Generate brief** button in the PR Brief block. | US-1 | component |
| AC-2 | When a generation succeeds, the block shall show the summary, Risk areas and Review focus. | US-1, US-2, US-3 | component + integration |
| AC-3 | When the page is opened and a brief is stored, the block shall show that brief without a new generation. | US-1, US-6 | integration + e2e |
| AC-4 | Reading a brief shall make no model request, no GitHub request and no write. | US-6 | integration (recording doubles, with a positive control) |
| AC-5 | If no brief is stored, or the stored one cannot be read as a valid brief, then the read shall answer with the state `missing`, not with an error. | US-1 | integration |
| AC-6 | While a brief is stored, the block shall offer **Regenerate**, which starts a generation without a confirmation step. | US-1 | component |
| AC-7 | While a generation runs, the button shall be disabled, a loading state shall show, and a previous brief shall stay visible. | US-1 | component |
| AC-8 | While an intent request started from this page is running, the button shall be disabled with "Waiting for intent…". It becomes available when that request ends, whether it succeeds or fails. | US-1 | component |
| AC-9 | When Generate is requested while a generation for the same PR and snapshot is running, both requests shall share that generation and its result. | US-6 | integration (two parallel requests, one provider request) |
| AC-10 | If a read or a generation names a PR outside the caller's workspace, then the system shall answer not-found and do nothing else. | US-7 | integration (DB-backed, cross-workspace) |
| AC-11 | If more than 10 generations are requested within one minute by one client, then the system shall refuse the extra ones without a model request. | US-6 | integration |
| AC-12 | The generation shall use the provider and model chosen for the `risk_brief` setting. | US-6 | integration (DB-backed, a non-default choice) |
| AC-13 | If that provider has no API key, then the generation shall fail without a model request, and the block shall name the provider and link to Settings. | US-6 | integration + component |
| AC-14 | If the agreeing snapshot holds no files, then the generation shall fail without a model request and say that no changed files are loaded for this PR. | US-5 | integration |

### Page layout

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-15 | The Overview tab shall show, in order: the brief banner; Intent with Risk areas beside Blast Radius; Review focus at full width; the PR description. The two columns stack on a narrow screen. | US-4 | component + manual |
| AC-16 | The banner shall show the brief's own summary, model, generation time, tokens and cost. | US-1, US-6 | component |
| AC-17 | If the provider did not report a cost, then the banner shall show "cost unknown", never $0. | US-6 | component |
| AC-18 | Brief cost shall not be added to the review cost in the PR list. | US-6 | integration |
| AC-19 | Where the PR has a completed review, the banner shall also show the newest one's verdict, finding count, blocker count, score and agent name, labelled as coming from that review. Otherwise it shows no verdict and no score. | US-1 | component |
| AC-20 | The Blast Radius card shall show counts of symbols, callers, endpoints and distinct cron jobs, and an expandable list of changed symbols with their callers as plain text. | US-4 | component |
| AC-21 | If the blast data is missing, partial or incomplete, then the card shall say so with the reason, and shall not present it as "no impact". | US-4, US-5 | component |
| AC-22 | The block shall state: "Written from facts about the PR, not from its code. Lines show where to look." | US-5 | component |
| AC-23 | Each risk shall show its title, its severity as text, and its files, and shall expand to its explanation. | US-2 | component |

### Inputs

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-24 | When the cached intent is fresh, the request shall contain its purpose, supported points, scope, discrepancies and confidence, and not its unverified statements. | US-1 | unit |
| AC-25 | If the intent is missing, failed, out of date or lacks a key, then the generation shall continue without it, and the brief shall list intent as missing with that reason. | US-5 | integration (one case per reason) |
| AC-26 | Generate shall never create or refresh an intent. | US-6 | integration (intent provider recorder) |
| AC-27 | The request shall contain the blast totals, the 10 symbols with the most callers, up to 5 callers each as `file:line`, the affected endpoints and cron jobs, and the changed files that are not indexed. | US-2 | unit |
| AC-28 | When the index is partial, the request and the brief shall mark the blast data as partial. | US-5 | unit |
| AC-29 | If the blast data is otherwise unusable, then the generation shall continue without it, and the brief shall list it as missing with the reason. | US-5 | integration |
| AC-30 | When the description closes exactly one issue of this repository, the generation shall read that issue from GitHub and include its title and text. | US-1 | integration |
| AC-31 | If that issue cannot be read within 10 seconds, or the description closes several issues, then the generation shall continue, and the brief shall list the issue as missing with the reason. | US-5 | integration |
| AC-32 | When the description closes no issue, the brief shall show "none linked" and not count it as missing. | US-5 | component |
| AC-33 | The generation shall consider the documents attached, for this repository, to every enabled agent and to its enabled skills. Agents are taken by name, then by ID; within an agent, in the order a review uses; a repeated path is dropped. | US-1 | unit |
| AC-34 | If the repository clone cannot be read, then the generation shall continue without documents, and the brief shall list them as missing. | US-5 | integration |
| AC-35 | The request shall list each PR file with its path, added and deleted counts, and its usable lines (see [Line targets](#line-targets)) as number ranges. A file with none is marked as having no usable line and not to be chosen for Review focus. | US-3 | unit |
| AC-36 | The request shall contain no patch line and no text that follows `@@` in a hunk header. | US-7 | unit (a unique marker in a patch and one after `@@` are absent; the same marker in the description is found) |
| AC-37 | The request shall contain no review finding. | US-7 | unit |
| AC-38 | When the PR has more files than DevDigest stores, the request and the brief shall say how many of how many were loaded. | US-5 | unit + component |

### Token budget

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-39 | The whole request (instructions, response schema, untrusted-text markers and every input) shall never exceed 8,000 tokens, counted by the server's tokenizer on the final text. | US-6 | unit (every input far over its maximum) |
| AC-40 | Each part shall stay within its maximum in [Budget](#budget), cut by the rule given there for that part. | US-6 | unit (one case per part) |
| AC-41 | A document shall be included whole or not at all. Documents are tried in the order of AC-33 against the room left by all other parts, at most 3,000 tokens; one that does not fit is skipped and later ones are still tried. | US-6 | unit |
| AC-42 | If the request would still exceed the budget with no documents, then the system shall cut issue text, then the description, then files from the end of the list, until it fits. | US-6 | unit (reduced test budget) |
| AC-43 | If the request cannot fit even then, then the generation shall fail without a model request. | US-6 | unit (reduced test budget) |
| AC-44 | The brief shall list every input that was shortened, skipped or partly omitted, with counts where items were left out. | US-5 | unit + component |
| AC-45 | The same inputs shall always give the same request. | US-6 | unit |

### Checking the model's answer

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-46 | If the answer does not match the response schema, or its summary is blank, then the generation shall fail. | US-1 | integration |
| AC-47 | The system shall remove from each risk every file that is neither a PR file nor a file in the blast data that was sent. Paths must match exactly. | US-2 | unit |
| AC-48 | If a risk has no file left, or a blank title, then the system shall remove the risk. | US-2 | unit |
| AC-49 | If a Review focus item names a file that is not a PR file, or has a blank reason, then the system shall omit it. | US-3 | unit |
| AC-50 | When a focus line equals the number of an added row, the item shall keep that line, even if a deleted row shows the same number. | US-3 | unit |
| AC-51 | When a focus line equals no added row and is the displayed number of exactly one row, a deleted one, the item shall keep that line. | US-3 | unit (fully deleted file) |
| AC-52 | If a focus line is the number of a deleted row and also of a context row, then the item shall be omitted as ambiguous. | US-3 | unit |
| AC-53 | If a focus line belongs to no added and no deleted row, and the file has added rows, then the item shall move to the nearest added row of that file; on a tie, to the lower number. | US-3 | unit |
| AC-54 | If a focus line belongs to no added and no deleted row, and the file has no added row, then the item shall be omitted as having no usable line. | US-3 | unit (no patch; deletions only) |
| AC-55 | When two focus items end on the same file and line, the system shall keep the first and omit the other. | US-3 | unit |
| AC-56 | Every stored Review focus item shall have a PR file path, a line and a reason. | US-3 | unit (contract) |
| AC-57 | The brief shall hold at most 5 risks, ordered high, medium, low and then in the model's order. | US-2 | unit |
| AC-58 | The brief shall hold at most 8 Review focus items, in the model's order. | US-3 | unit |
| AC-59 | The brief shall show how many risks, files and focus items were removed or omitted, grouped by reason. Items over the limits of AC-57 and AC-58 count too. | US-5 | unit + component |
| AC-60 | When no risk remains, the block shall show "No notable risks flagged."; when no focus item remains, "No review focus suggested." The summary stays. | US-5 | component |

### Opening a file

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-61 | When the user activates a Review focus item, by pointer or keyboard, Files changed shall open with that file expanded and outlined, and with its line scrolled into view and highlighted. | US-3 | component (a file with a real patch that starts collapsed) + e2e |
| AC-62 | Where an added row and a deleted row show the same number, the added row shall be the target. | US-3 | component |
| AC-63 | For a Review focus target, the page address shall hold the tab, file, line and the commit the brief was generated from, so that a reload or a shared link opens the same target. | US-3 | component |
| AC-64 | When the user goes Back after such a click, the page shall return to the Overview tab. | US-3 | component or e2e |
| AC-65 | When the user activates the same item again, the page shall scroll to it again. | US-3 | component |
| AC-66 | If the line of an opened link is not the number of an added row or of exactly one other row in the shown diff, then the page shall open the top of that file and explain that the line is no longer in the diff. | US-3, US-5 | component |
| AC-67 | If the file of an opened link is not in the shown diff, then the page shall show "File not in this PR's diff". | US-5 | component |
| AC-68 | When the user activates a risk's file that is in the diff, Files changed shall open with that file expanded and its top in view. | US-2 | component |
| AC-69 | When the user activates a risk's file that is not in the diff, the page shall show "File not in this PR's diff" and stay on Overview. | US-2 | component |
| AC-110 | If the commit in an opened address differs from the head SHA of the shown diff, and the line is still a valid target there, then the page shall open that line and say that the link was made for an older commit and the line may have moved. If the line is not a valid target, AC-66 applies. | US-3, US-5 | component (same line number, different row after a new commit) |
| AC-111 | When an opened address holds a line but no commit, the page shall open the target without the notice of AC-110. | US-3 | component |
| AC-112 | The page shall use the commit in the address only to compare it with the head SHA of the shown diff. It shall not display it or send it to the API. | US-7 | component (a malformed value gives only the notice) |

### One request

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-70 | One generation shall send at most one HTTP request of any kind to the model provider, for each provider that `risk_brief` can use (OpenAI, Anthropic, OpenRouter). Price and model-list lookups count. | US-6 | HTTP-level test (counted requests, per provider) |
| AC-71 | If the provider answers with invalid JSON, 429 or a 5xx, or does not answer in time, then the generation shall fail after that one request, without a repair or a resend. | US-6 | HTTP-level test (4 outcomes × 3 providers) |
| AC-72 | All other model callers, including reviews, intent and conventions, shall keep their current repair and resend behaviour. | US-6 | HTTP-level regression test (request counts of an ordinary call, unchanged) |
| AC-73 | If a generation takes more than 60 seconds in total, input gathering included, then the system shall cancel its open request and fail the generation. | US-6 | integration (fake clock) |
| AC-74 | Each generation shall write one log record with PR, provider, model, number of HTTP requests sent, tokens, cost, duration and outcome. | US-6 | integration (0 and 1 requests) |
| AC-75 | The automatic intent request on first open shall be logged separately and never counted in a brief's record. | US-6 | integration |
| AC-76 | Logs shall contain no prompt text, model output, document text or issue text. | US-7 | unit (marker) |

### Failure

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-77 | If a generation fails, then the stored brief shall stay unchanged. | US-1 | integration (DB-backed) |
| AC-78 | If a generation fails, then the block shall show the reason and a way to try again, together with the previous brief if there is one. | US-5 | component |
| AC-79 | A failed generation shall not be stored; after a reload its error is gone. | US-5 | integration |

### PR snapshot

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-80 | When a PR detail refresh stores a snapshot, it shall store files, patches, commits, description, statistics, snapshot SHA and, unless AC-85 applies, the known head as one change. A concurrent reader sees all of the old snapshot or all of the new one. | US-8 | integration (DB-backed, reader during a refresh) |
| AC-81 | A detail refresh shall store a snapshot only if GitHub reports the same head SHA before and after the files and commits are read. | US-8 | integration (push between the two reads) |
| AC-82 | If those two SHAs differ, then the refresh shall start over once. If they differ again, it shall store no part of what it read and leave the previous snapshot unchanged. | US-8 | integration |
| AC-83 | When the PR list sync or polling learns a new head SHA, the system shall update the known head and leave the snapshot SHA unchanged, so the two no longer agree. | US-8 | integration (both writers) |
| AC-84 | If another refresh that started later has already stored a snapshot, then a refresh shall not replace it. | US-8 | integration |
| AC-85 | If the list sync or polling stored a different head SHA after a refresh started, then that refresh shall not set the known head back to its own SHA. | US-8 | integration |
| AC-86 | The PR detail answer shall return the files, description and head SHA of one single snapshot, the one that is stored. | US-8, US-3 | integration |
| AC-87 | While the origin of stored files is unknown (files stored before this feature), the system shall treat the snapshot as not agreeing until a detail refresh replaces it. | US-8 | integration |
| AC-88 | If GitHub is unreachable or no token is set, then the PR detail shall still open from the stored snapshot. | US-8 | integration (regression) |

### Freshness of a brief

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-89 | A stored brief shall record the snapshot SHA, prompt version and fingerprint it was generated from. | US-5 | integration |
| AC-90 | The block shall show a brief as stale, with every reason that applies, when its SHA differs from the snapshot SHA or the known head, its prompt version differs, or its fingerprint differs. | US-5 | integration + component |
| AC-91 | When a new commit changes the PR but leaves the same paths and the same added and deleted counts, the brief shall become stale. | US-5, US-8 | integration |
| AC-92 | A stale brief shall stay visible, and the system shall never regenerate it by itself. | US-5 | component |
| AC-93 | When a brief was generated without a fresh intent and one is fresh now, the block shall show "Intent is now available. Regenerate to include it." | US-5 | component |
| AC-94 | When Generate finds that the snapshot does not agree, it shall try one detail refresh and go on only if the snapshot then agrees. | US-8 | integration |
| AC-95 | If the snapshot still does not agree, then the generation shall fail without a model request, keep the previous brief, and say that the PR's files could not be matched to its latest commit. | US-8 | integration + component |
| AC-96 | When the stored snapshot agrees, Generate shall not ask GitHub for the current head, whether or not GitHub is reachable. Without a token or a connection it shall still run. | US-8, US-9 | integration (GitHub recorder; no token) |
| AC-97 | When a generation finishes and the known head has moved to another SHA, the system shall save the brief under its starting SHA and show it as stale, unless AC-98 applies or the stored brief belongs to the current snapshot. | US-5 | integration (including a force-push back to the stored brief's commit) |
| AC-98 | A finished generation shall never replace a brief whose generation started later. | US-5 | integration (late finish after a newer revision, and within one revision) |
| AC-99 | If, when a generation finishes, the known head is still its starting SHA but the snapshot is gone or belongs to another SHA, then the system shall keep the previous brief and report that freshness could not be confirmed. | US-8 | integration |
| AC-108 | When a generation has refreshed the snapshot, the page shall show that snapshot's files, description and head SHA without a manual reload, whether the generation then succeeded or failed. | US-8 | component (both outcomes) |
| AC-109 | While the page has not yet loaded a snapshot that a generation refreshed, activating a Review focus item or a risk's file shall not open the older diff. It opens once the refreshed files are loaded. | US-3, US-8 | component |

### Demo data, disclosure and untrusted text

| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-100 | A fresh seed shall give each stored file of demo PR #482 a patch whose added and deleted counts equal that file's statistics and that contains the lines its seeded findings name. | US-9 | integration |
| AC-101 | A fresh seed shall store a brief for PR #482 that meets every rule for a generated brief, reads as fresh, and is labelled as demo data. | US-9 | integration + e2e |
| AC-102 | If PR #482 already exists, then the seed shall change none of its files and add a demo brief only if none is stored and all its lines exist in the stored files. | US-9 | integration |
| AC-103 | From the demo brief, activating a Review focus item shall show the exact line in Files changed, with no model request. | US-9, US-3 | e2e |
| AC-104 | The notice shown where documents are attached shall say that they are also sent to the model that writes PR briefs. | US-7 | component |
| AC-105 | The brief shall list the documents that were sent. | US-5, US-7 | component |
| AC-106 | The request shall carry every text input listed under [Untrusted inputs](#untrusted-inputs) inside untrusted-text markers, after an instruction to treat it as data. Text that imitates a closing marker shall stay inside. | US-7 | unit (an injection text in each input) |
| AC-107 | The block shall show HTML, Markdown and links in the model's answer as inert plain text. | US-7 | component |

### Line targets

A **usable line** is an added row's new-side number, or a deleted row's
displayed number that no other row of the file shows. The rules AC-50 to AC-54
in one table:

| The model's number is… | Result |
| --- | --- |
| an added row (a deleted row may show it too) | keep; the added row is the target |
| a deleted row only | keep; the deleted row is the target |
| a deleted row and a context row | omit: ambiguous |
| neither, and the file has added rows | move to the nearest added row |
| neither, and the file has no added row | omit: no usable line |

A deletion is therefore never moved to unrelated context. The contract needs no
"side" field, because the number alone finds one target.

### Budget

Maximums, not reservations. Each includes the part's own untrusted-text markers.

| Part | Maximum tokens | How it is cut |
| --- | --- | --- |
| Instructions and response schema | 1,500 | Fixed text; a test keeps it within this size |
| Title | 200 | End removed, marked as shortened |
| Description | 1,500 | End removed, marked |
| Linked issue | 1,000 | Title kept (at most 200), end of the text removed, marked |
| Intent | 800 | Whole statements dropped from the end, in this order: out of scope, in scope, supported points, discrepancies. Then the end of the purpose |
| Blast summary | 800 | Totals always kept. Dropped in this order: names of unindexed files, cron jobs, endpoints, callers, symbols, each from the end, with a count |
| File list | 2,000 | Files with a usable line first, then most changed lines, then path. At most 10 ranges per file, the rest counted. A file that does not fit is skipped, later ones are still tried, and skipped files are counted |
| Documents | 3,000 | Whole documents only (AC-41) |

Everything except documents adds up to at most 7,800, so in practice only
documents lose their place. AC-42 and AC-43 are the guard that keeps AC-39 true
in every case. The provider counts tokens its own way, so its number may differ.

## Edge cases

- **No line at all** (binary, very large or renamed-only files): marked in the input, may appear in Risk areas, never in Review focus (AC-35, AC-54).
- **Fully deleted file:** its old lines are usable (AC-51).
- **PR text is edited but the commit is the same:** stale through the fingerprint (AC-90).
- **Force-push back to an earlier commit:** the SHA matches again, so a brief for it reads as fresh.
- **A linked issue, document, index or model changes:** the brief does not become stale. It names what it used and when.
- **First import while the PR keeps moving:** no snapshot exists to keep, so the PR opens without files, and Generate fails as in AC-95.
- **A new commit reuses a saved line number for other code:** the line opens with a notice (AC-110). A line number that is gone opens the top of the file (AC-66).
- **Demo patches and secret scanners:** the seeded "Stripe key" line uses an obviously fake value that no key scanner matches.
- **Known limits:**
  - Generate does not look for a push that DevDigest has not learned of yet (AC-96). Opening the PR already refreshes the snapshot, and the list sync runs every 60 s while the page is open. A push missed in between makes the brief stale at the next sync, and the page shows that when it next reads the brief.
  - If a branch is force-pushed away and back between the two checks of AC-81, the change is not noticed.
  - GitHub's file read returns one page of 100 files (AC-38 reports it).
  - After a timeout, the provider may still have billed the request; its cost is logged as unknown.
  - Reviews and intent can still read a snapshot that does not agree, as today.

## Non-functional requirements

- **Requests:** at most 1 HTTP request to the model provider per generation.
- **Time:** at most 60 s per generation; 10 s for the linked issue. Reading a stored brief: p95 at most 200 ms on a local stack, measured, not asserted in CI.
- **Rate:** 10 generations per minute per client.
- **Size:** 8,000 input tokens. At most 5 risks and 8 focus items. Stored text is cut to 600 characters for the summary and for an explanation, 120 for a title and 300 for a reason. The instructions ask for a summary of at most 3 sentences.
- **Security:** all routes are workspace-scoped. The model's output is shown as plain text: no HTML, no Markdown, no active links.
- **Accessibility:** every action works from the keyboard. Severity, staleness and missing inputs are never shown by colour alone.
- **Texts:** all new texts live in the client's message files, not in components.
- **Tests:** no test calls a real model or GitHub.

## Contracts and interactions

Contract changes land in `server/src/vendor/shared` first, then in the client copy.

- **Response schema** (what the model returns): `{ summary, risks[], review_focus[] }`. A risk keeps today's shape: `kind`, `title`, `explanation`, `severity`, `file_refs[]`. `file_refs` holds exact paths only. A focus item is exactly `{ file, line, reason }`.
- **Stored contract `PrBrief`:** gains `summary` and `review_focus`. `risks` becomes a flat list, because the assignment itself uses `risks[]` and nothing reads `PrBrief` at runtime. `intent`, `blast` and `history` become optional and are not stored, because Intent and Blast Radius are live cards and Prior PRs are out of scope.
- **Stored with the brief, in the same JSON:** snapshot SHA, prompt version, fingerprint, start and finish times, provider, model, tokens, cost, inputs used, missing or cut, counts of omitted items by reason, and a demo-data mark. No prompt, document or issue text. Only the latest brief is kept.
- **Adapter contract:** a way for one caller to ask for a single request with no repair and no resend. Without it, behaviour is unchanged (AC-72).
- **PR snapshot:** the snapshot SHA becomes known to the server. The `pr_brief` table needs no migration; whether the snapshot SHA needs a column is a plan decision. Any migration is generated with Drizzle, never hand-edited, and loses no data.

| Route | Behaviour |
| --- | --- |
| `GET /pulls/:id/brief` | State `missing` or `ready`, the brief, whether it is stale and why, and whether a fresh intent is now available. |
| `POST /pulls/:id/brief` | Generates and returns the same view. Failures carry a distinct code: files not loaded, snapshot not agreeing, no API key, provider error, invalid answer, timeout, freshness not confirmed, rate limit. After either outcome the page can tell that the snapshot was refreshed (AC-108). |
| `GET /pulls/:id`, `GET /repos/:id/pulls`, `POST /repos/:id/poll` | Same shapes as today; storage follows AC-80 to AC-88. |

```mermaid
sequenceDiagram
    participant UI as Overview tab
    participant B as Brief
    participant S as PR snapshot
    participant F as Intent, Blast, Context, Issue
    participant M as Model provider
    UI->>B: Generate
    B->>S: fix the snapshot
    opt it does not agree
        B->>S: one detail refresh
    end
    alt still not agreeing
        B-->>UI: error, previous brief kept, no model request
    else agreeing
        B->>F: read cached or prepared facts
        F-->>B: facts, or a reason they are missing
        B->>M: one request, at most 8,000 tokens, no diff code
        M-->>B: summary, risks, review_focus
        B->>B: check files and lines, count omissions
        B->>S: did the PR move on?
        B-->>UI: brief, stored under its starting SHA, or the stored one if it is kept (AC-97, AC-98)
    end
    opt the snapshot was refreshed
        UI->>S: load the refreshed files, description and head SHA
    end
```

### Effects on other readers of the head SHA

Opening a PR now also updates the known head. Today only the list sync and
polling do.

- **Review status:** a reviewed PR can turn to "needs review" as soon as it is opened after a push, not only after the next list sync.
- **Intent freshness:** a cached intent can show "head changed" at that same moment. How intent is created does not change.
- **Review runs and inline comments:** both use the known head, which is now correct sooner. Their behaviour does not change.

## Inputs and provenance

- Files, patches, title, description, statistics `[reused: pulls]`; line ranges `[deterministic: brief]`
- Intent `[reused: intent, cached only]`
- Blast radius `[reused: blast, index only]`
- Attached documents `[reused: project-context loading operation, with the brief's own budget]`
- Linked issue `[reused: GitHub adapter]`
- Token counts `[deterministic: server tokenizer]`
- Summary, risks, review focus `[new: 1 LLM call]`

## Untrusted inputs

| Input | Owner | How it stays data |
| --- | --- | --- |
| Title and description | PR author | Marked as untrusted in the request (AC-106); shown as text |
| Issue title and text | issue author | Same; never logged (AC-76) |
| File paths, symbol names, endpoints and cron names | repository authors | Same; output paths must match known paths exactly (AC-47, AC-49) |
| Intent text | an earlier model, from PR content | Same; only a fresh intent is used (AC-24) |
| Attached documents | repository authors | Same; included whole, never logged (AC-41, AC-76) |
| Patches | PR author | Used only to compute numbers; never sent (AC-36) |
| The model's answer | the model, which may be steered by the above | Checked against the schema, known files and real lines (AC-46 to AC-59); shown as plain text (AC-107) |
| File, line and commit in the page address | whoever shared the link | File and line are matched against the shown diff only (AC-66, AC-67). The commit is only compared, never displayed or sent to the API (AC-112) |

## Deviations from the design

| Design or assignment | This spec | Reason |
| --- | --- | --- |
| Texts such as "live Stripe key committed" | More general texts; findings are not an input (AC-37) | The assignment does not list findings, and the model sees no code. |
| Risks show `file:12-18` | Paths only | The model cannot know a risk's exact lines, and the contract has no field for them. |
| Banner shows a review verdict and its summary | The brief's own summary; the review's verdict and score are added and labelled (AC-19) | The brief does not produce a verdict. |
| Tree/Graph switch, Prior PRs, Smart Diff order, "Compose review" | Left out | Out of scope. |
| Blast route `/blast` | The existing `/blast-radius` | It already exists. |
| No text for missing, cut or stale data | Shown in the block | Trust (US-5). |
| Demo PR #482 shows 9 files | 4 stored files, now with patches | The seed holds a subset; the brief says "4 of 9". |

## Open questions

None.

## Changelog

- 2026-12-25: First draft, from the preparation notes, the design screenshots, the 37 round-1 answers and the human's changes to them (line targets, one request, snapshot agreement, budget cuts, risk paths, demo patches).
- 2026-12-25: Three edits from the human's review. (1) The open question is closed: Generate does not ask GitHub for the current head when the stored snapshot agrees (AC-96, known limits). (2) The page shows a snapshot that Generate refreshed (AC-108, AC-109). (3) A link carries the brief's commit and warns when the line may have moved (AC-63 extended, AC-110 to AC-112). Existing AC numbers are unchanged, so the new ones are out of order in their sections.
- 2026-12-25: Approved by the human, with the three edits above.
- 2026-12-26: Status set to `implemented`; no criterion changed.
- 2026-12-26: AC-97 changed, with the human's approval: a finished generation also does not replace a stored brief that belongs to the current snapshot. The final verification found that the code already does this when a branch is force-pushed back during a generation, and a brief for the current files should not give way to one for older files. The diagram and the product boundary reference in the header were corrected to match.
