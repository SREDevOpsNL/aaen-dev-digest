**Status:** approved 2026-12-25 by the human, with all 12 questions answered as recommended (§12).

# L05 homework: PR Why + Risk Brief (SPEC-07) implementation plan

**Spec:** [`specs/07-pr-brief.md`](../../specs/07-pr-brief.md) (SPEC-07, approved, 112 acceptance criteria).
**Branch and PR:** `feat/l05-pr-brief`, cut from `origin/main` `208c5bb`. One PR, left open.
**Author:** `implementation-planner` (read-only; nothing was run). Facts marked "not verified" must be checked by the implementer.

---

## 1. Requirements check

### 1.1 The acceptance criteria, one line each

This table is the checklist the implementer gets before starting. Each task card in §5 names its AC IDs.

| AC | One line |
| --- | --- |
| 1 | No stored brief: the block shows **Generate brief**. |
| 2 | Success shows summary, Risk areas and Review focus. |
| 3 | A stored brief is shown on open, with no new generation. |
| 4 | Reading makes no model request, no GitHub request and no write. |
| 5 | No brief, or an unreadable one, reads as state `missing`, not an error. |
| 6 | **Regenerate** starts without a confirmation step. |
| 7 | While generating: button disabled, loading state, previous brief stays visible. |
| 8 | While this page's intent request runs: button disabled with "Waiting for intent…", free again when it ends either way. |
| 9 | Two requests for the same PR and snapshot share one generation. |
| 10 | A PR outside the workspace is not-found, and nothing else happens. |
| 11 | More than 10 generations a minute per client are refused without a model request. |
| 12 | Uses the provider and model of the `risk_brief` setting. |
| 13 | No API key: fails without a model request, names the provider, links to Settings. |
| 14 | Agreeing snapshot with no files: fails without a model request, says no files are loaded. |
| 15 | Order: banner; Intent with Risk areas beside Blast Radius; Review focus full width; description. Columns stack when narrow. |
| 16 | Banner shows the brief's summary, model, time, tokens and cost. |
| 17 | Cost not reported by the provider: "cost unknown", never $0. |
| 18 | Brief cost is not in the PR list's review cost. |
| 19 | Newest completed review's verdict, findings, blockers, score and agent, labelled; otherwise no verdict or score. |
| 20 | Blast card: symbols, callers, endpoints, distinct cron jobs; expandable symbols with callers as plain text. |
| 21 | Missing, partial or incomplete blast data is stated with its reason, never as "no impact". |
| 22 | The block states "Written from facts about the PR, not from its code. Lines show where to look." |
| 23 | A risk shows title, severity as text and files, and expands to its explanation. |
| 24 | Fresh intent: purpose, supported points, scope, discrepancies, confidence; never unverified statements. |
| 25 | Intent missing, failed, out of date or without a key: continue, and list it with that reason. |
| 26 | Generate never creates or refreshes an intent. |
| 27 | Blast input: totals, 10 symbols with most callers, up to 5 callers each as `file:line`, endpoints, cron jobs, unindexed files. |
| 28 | Partial index is marked partial in the request and the brief. |
| 29 | Otherwise unusable blast data: continue, and list it with the reason. |
| 30 | Exactly one closed issue of this repository: its title and text are read and included. |
| 31 | Unreadable in 10 s, or several issues: continue, and list it with the reason. |
| 32 | No closed issue: "none linked", not counted as missing. |
| 33 | Documents of every enabled agent and its enabled skills; agents by name then ID; review order inside an agent; repeats dropped. |
| 34 | Clone unreadable: continue without documents, listed as missing. |
| 35 | Each file: path, counts, usable lines as ranges. None: marked as unusable for Review focus. |
| 36 | No patch line and no text after `@@` in the request. |
| 37 | No review finding in the request. |
| 38 | More PR files than stored: the request and the brief say how many of how many. |
| 39 | The whole request never exceeds 8,000 tokens. |
| 40 | Each part stays within its maximum, cut by its rule. |
| 41 | Documents whole or not at all, in order, in the room left, at most 3,000; a later one is still tried. |
| 42 | Still too large without documents: cut issue text, then description, then files from the end. |
| 43 | Cannot fit even then: fail without a model request. |
| 44 | The brief lists every shortened, skipped or partly omitted input, with counts. |
| 45 | Same inputs, same request. |
| 46 | Schema mismatch or blank summary: the generation fails. |
| 47 | Remove risk files that are neither PR files nor in the blast data sent; exact paths. |
| 48 | Remove a risk with no file left or a blank title. |
| 49 | Omit a focus item with a non-PR file or a blank reason. |
| 50 | Line equals an added row: keep, even if a deleted row shows the same number. |
| 51 | Line shown by exactly one row, a deleted one: keep. |
| 52 | Line of a deleted row and a context row: omit as ambiguous. |
| 53 | Line of neither, file has added rows: move to the nearest; tie to the lower. |
| 54 | Line of neither, file has no added row: omit as having no usable line. |
| 55 | Two focus items on one file and line: keep the first. |
| 56 | Every stored focus item has a PR file, a line and a reason. |
| 57 | At most 5 risks; high, medium, low, then model order. |
| 58 | At most 8 focus items, in model order. |
| 59 | The brief shows how many risks, files and focus items were removed, by reason, over-limit ones included. |
| 60 | "No notable risks flagged." / "No review focus suggested."; the summary stays. |
| 61 | A focus item opens Files changed: file expanded and outlined, line in view and highlighted; pointer or keyboard. |
| 62 | Added and deleted rows with the same number: the added row is the target. |
| 63 | The address holds tab, file, line and commit; reload or a shared link opens the same target. |
| 64 | Back returns to the Overview tab. |
| 65 | The same item activated again scrolls again. |
| 66 | Opened line is no valid target: top of the file, with an explanation. |
| 67 | Opened file not in the diff: "File not in this PR's diff". |
| 68 | Risk file in the diff: opens expanded, top in view. |
| 69 | Risk file not in the diff: the notice, and stay on Overview. |
| 70 | At most one HTTP request of any kind to the provider, for all three providers; price and model lookups count. |
| 71 | Invalid JSON, 429, 5xx or no answer: fail after that one request. |
| 72 | All other model callers keep their repair and resend behaviour. |
| 73 | Over 60 s in total: cancel the open request and fail. |
| 74 | One log record per generation: PR, provider, model, HTTP requests, tokens, cost, duration, outcome. |
| 75 | The automatic intent request is logged separately, never in a brief's record. |
| 76 | Logs hold no prompt, model output, document or issue text. |
| 77 | Failure leaves the stored brief unchanged. |
| 78 | Failure shows the reason, a retry, and the previous brief. |
| 79 | A failure is not stored; it is gone after a reload. |
| 80 | A refresh stores files, patches, commits, description, statistics, snapshot SHA and known head as one change. |
| 81 | Stored only if GitHub reports the same head before and after files and commits are read. |
| 82 | Heads differ: start over once; differ again: store nothing. |
| 83 | List sync or polling updates the known head only. |
| 84 | A refresh never replaces a snapshot stored by a refresh that started later. |
| 85 | A refresh does not set the known head back when a sync stored another one after it started. |
| 86 | The detail answer returns files, description and head SHA of the one stored snapshot. |
| 87 | Files of unknown origin do not agree until a refresh replaces them. |
| 88 | GitHub unreachable or no token: detail still opens from storage. |
| 89 | A brief records snapshot SHA, prompt version and fingerprint. |
| 90 | Stale with every reason: SHA vs snapshot or known head, prompt version, fingerprint. |
| 91 | A new commit with the same paths and counts still makes it stale. |
| 92 | A stale brief stays visible and is never regenerated by itself. |
| 93 | Generated without fresh intent and one is fresh now: "Intent is now available. Regenerate to include it." |
| 94 | Snapshot does not agree: one refresh, continue only if it then agrees. |
| 95 | Still not agreeing: fail without a model request, keep the brief, say why. |
| 96 | Agreeing snapshot: never ask GitHub for the head; works without a token. |
| 97 | Head moved during a generation: save under the starting SHA, shown as stale. |
| 98 | Never replace a brief whose generation started later. |
| 99 | Head unchanged but snapshot gone or different: keep the old brief, report that freshness is not confirmed. |
| 100 | Fresh seed: #482's files get patches matching their counts and the findings' lines. |
| 101 | Fresh seed: a demo brief that meets every rule, reads as fresh, labelled as demo data. |
| 102 | #482 exists: change no files; add a demo brief only if none is stored and its lines exist. |
| 103 | From the demo brief, a focus item shows the exact line, with no model request. |
| 104 | The attachment notice says documents also go to the PR brief model. |
| 105 | The brief lists the documents that were sent. |
| 106 | Every untrusted input is inside markers, after a data-only instruction; an imitated closing marker stays inside. |
| 107 | HTML, Markdown and links in the answer are inert text. |
| 108 | After a generation refreshed the snapshot, the page shows it without a manual reload, on success or failure. |
| 109 | Until those files are loaded, a target does not open the older diff; it opens afterwards. |
| 110 | Address commit differs from the shown head, line still valid: open it and warn. |
| 111 | Line but no commit: open without that notice. |
| 112 | The address commit is only compared, never displayed or sent. |

### 1.2 Confirmed points

The human accepted every answer below on 2026-12-25 (§12).

| # | Point | Confirmed answer |
| --- | --- | --- |
| Q1 | **`SERVE=0` is not the production build.** `scripts/e2e.sh:35` sets `SERVE=0` itself, and the default run uses `next dev` (`:235`). Only CI serves a production build (`e2e-web.yml:128-139`). | T9 adds one opt-in variable, `E2E_WEB_PRODUCTION=1`, which runs `pnpm build` then `next start` on the same isolated ports. Without it the script is unchanged. The alternative is to rely on CI, which goes against your constraint. |
| Q2 | **The diff viewer misnumbers rows after `\ No newline at end of file`.** `parsePatch` treats that marker as a context row and advances both counters (`diff-viewer/helpers.ts:31-35`), so a following `+` row shows one number too high. The server would send the right number and the click would miss it (AC-61, AC-66). | The shared parser gives that row no number. This also corrects the number shown today and the line an inline comment on such a row is sent for. |
| Q3 | **AC-75 needs a new log line.** The intent service writes no record of its own today. | `ensure()` writes one `intent_generation` record, only when it really derives. Intent behaviour does not change. |
| Q4 | **The title is not part of a snapshot**, but it is part of the fingerprint. Only the list sync and polling store it. | A refresh does not write the title. The detail answer keeps taking title, status, branch, base and dates from the live reply when there is one, as today. Its optional `linked_issue` field is no longer filled: no client or server code reads it, an answer from storage never had it, and reading it can fail a good refresh. Files, commits, description, statistics and head SHA come from storage (AC-86). |
| Q5 | **AC-39 "the server's tokenizer".** The adapter is quadratic on long runs. After any caller counts special-token text, it also answers with estimates for the whole process, so equal inputs could give different requests (AC-45). | T5 fixes the cause in the adapter: special-token text is counted as ordinary text, and the estimate stays only for an encoder that cannot load. The brief counts through `countDocumentTokens` (`project-context/tokens.ts:39`) because of the long runs. |
| Q6 | **AC-106 marker variants.** `wrapUntrusted` escapes only the exact `</untrusted>` (`reviewer-core/src/prompt.ts:56-60`). | Accepted as in SPEC-06 (its plan, §12 row 5). Hardening it changes the review prompt, which is out of scope. |
| Q7 | **AC-102 "only if".** | One more condition is added: the snapshot must agree. Otherwise the seeded brief would be stale from the start. |
| Q8 | **Fixture PRs #501 and #502** have stored patches but would have no snapshot SHA. | Their seed code stays untouched, so their origin is unknown and Generate answers as in AC-95. They still open from storage. |
| Q9 | **AC-17 for OpenAI and Anthropic.** Those APIs report no cost, so their briefs always show "cost unknown", although a price-table estimate exists. | Follow the spec: provider-reported cost only. |
| Q10 | **No limit is given for a risk's `kind`, and none for repeated files in one risk.** | `kind` is cut like a title (120). A repeated file is removed and counted as `duplicate`. |
| Q11 | **AC-31 and AC-73 must stop GitHub reads too,** but the port takes no signal today. | T1 adds an optional `signal` to the three reads the brief makes. After it fires, no retry starts and no commit begins. A commit that is already running is awaited, so `snapshot_refreshed` is always the real result (D6). |
| Q12 | **Commit order.** Commits have no stored order, and the detail answer now always comes from storage. | Commits are ordered by date, files by path. The timeline sorts by date itself (`RunHistory.tsx:12-13`). |

---

## 2. Context

### 2.1 Problem and intended outcome

DevDigest holds the facts a reviewer needs but shows them apart. This work adds one block on the Overview tab: a summary, main risks with their files, and a short list of exact lines to read first. Code gathers and limits the facts, one model request explains them, and code checks the answer against real files and lines.

That only works if the stored files and the head SHA describe the same commit. Today they can differ, so the snapshot is fixed first, as its own task.

### 2.2 Design decisions

**D1. The snapshot SHA is a column on `pull_requests`, plus two ordering columns.**

| Column (all nullable, no default) | Written by | Needed for |
| --- | --- | --- |
| `snapshot_sha text` | a detail refresh; the fresh seed of #482 | which commit the files belong to (AC-80, 87) |
| `snapshot_started_at timestamptz` | a detail refresh | never replace a later refresh (AC-84) |
| `head_synced_at timestamptz` | list sync and polling, only when they store a *different* head | do not set the head back (AC-85) |

- **Why a column:** the SHA must change in the same row update as the head and statistics, under one row lock.
- **Why two more columns:** comparing head values alone cannot tell "a sync stored this head" from "an earlier refresh stored it". AC-80 requires setting the head in the second case, and AC-85 forbids it in the first.
- **Why a timestamp works:** the stamp uses the existing in-process clock that never runs backwards (`derivationStartedAt`, `intent/helpers.ts:83`). The API supports one process per database.
- **Stamps are taken under the PR row lock**, in both sync writers and at the start of a refresh. Otherwise a sync could take its stamp, wait for the lock, and store its head after a refresh had started, with a stamp that says "before". With the lock, one of the two is always complete first.
- **Existing rows** get `NULL` in all three, so they do not agree until a refresh replaces them (AC-87). Nothing is backfilled, because nobody knows where those files came from.

**D2. How a refresh works.** New `modules/pulls/snapshot.ts`:

1. In a short transaction, lock the PR row and take the start stamp.
2. Read `getPullRequest`: its metadata (the "before" SHA) is fetched before files and commits (`octokit.ts:74-90`). It no longer reads the linked issue. That read has its own retries and 30 s timeout inside this call (`octokit.ts:91,127-135`), so a slow issue could fail a good refresh.
3. Read a new small port method, `getPullHeadSha`, for the "after" SHA. If they differ, start over once, then give up.
4. In one transaction: lock the PR row; stop if `snapshot_started_at` is later than this start; replace files and commits; write description, statistics, `snapshot_sha` and `snapshot_started_at`. Also write `head_sha`, unless `head_synced_at` is later than this start and the current head is a different SHA.

A caller can pass a `signal`. It is checked before every GitHub read and retry, before step 4 begins, and again once the row lock is held. The wait for that lock is limited to the time left. After the last check the commit runs to its end and the caller waits for the outcome.

Reads of a snapshot (detail route and brief) use one read-only `repeatable read` transaction, so a reader never mixes two snapshots.

**D3. One request: an opt-in on the existing call.** `StructuredRequest` gains `singleRequest?: { onHttpRequest?: () => void }`.

- Each provider branches to a new private method at the top of `completeStructured`. The existing loop stays byte-for-byte the same, which is what protects AC-72.
- That method makes a throwaway SDK client with resends off and a counting `fetch`. It uses no `withRetry` and no reprompt, and never calls the injected cost estimator, because that can start a `/models` request (`price-book.ts:59`).
- `onHttpRequest` fires from inside that `fetch`, so the log counts real HTTP requests, not attempts.
- One abort signal covers headers and body. The SDK's own timeout stops at the headers (`reviewer-core/LEARNINGS.md`, 2026-10-23).
- The answer is parsed strictly: plain `JSON.parse`, then the schema. For Anthropic, the tool input is validated directly. `parseWithRepair` is not used here, because it accepts fenced or embedded JSON (`structured.ts:25,64`), which AC-71 counts as invalid. Other callers keep it.
- An answer that is not valid JSON or fails the schema throws `InvalidStructuredOutputError` with token and cost numbers and no text, so a failed generation still logs its usage (AC-74, AC-76).
- The locked SDK versions, `openai` 4.104.0 and `@anthropic-ai/sdk` 0.33.1, both accept a `fetch` constructor option (checked by the orchestrator).
- **In tests:** a loopback HTTP server counts requests, as `server/test/llm-abort.test.ts:33` does. The price-lookup case replaces global `fetch` and counts every call.

**D4. The prompt and request code lives in `reviewer-core/src/brief/`.** The engine owns prompt assembly and structured output, and the intent layer sets the pattern (`reviewer-core/src/intent/`). Everything there is pure: inputs arrive resolved, and the token counter is passed in as a function. Reading the database, GitHub, the clone and settings stays in a new `server/src/modules/brief/`. File facts reach the engine as paths, counts and ranges only, so patch text cannot reach the prompt by construction (AC-36).

**D5. Line rules live once, in `@devdigest/shared`.** A new pure file, `contracts/diff-lines.ts`, holds the patch parser and every number rule. The server picks targets with it, and the diff viewer numbers and finds rows with it.

- The number-to-row rule is part of the brief's contract: the spec drops the "side" field because the number alone finds the row. So this is a deliberate contract change, under the vendor exception in the root `AGENTS.md`.
- The client copy is mirrored by hand, so both packages get a test that the two files are identical. Each package's CI runs only on its own paths, so one test alone would miss an edit in the other package.

**D6. Freshness, ordering and the deadline of a brief.** All bookkeeping is in the `pr_brief.json` document. Saving locks the PR row, so the head check, the "later start wins" check and the write are one step (AC-97 to AC-99).

- **One 60 s deadline per request**, as an abort signal passed to the snapshot refresh, the issue read and the model request.
- **Reads** (database, clone, GitHub, model) stop being awaited when it fires.
- **Writes** (the snapshot commit and the save) are never abandoned halfway. Each limits its wait for the row lock to the time left (`lock_timeout`, at least 1 ms, because 0 means no limit), then checks the deadline again before the first write. Too late means nothing is written and the old brief stays (AC-73, AC-77). Once the first write starts, the request waits for the outcome and reports it.

**One captured snapshot.** The PR row and files are read once, together. Blast and intent freshness are computed from that capture, never from a second read, so a refresh in between cannot mix two snapshots.

**D7. Sharing a running generation (AC-9).** Every request first makes sure its snapshot agrees, refreshing once if needed (AC-94). Only then does it join or start a generation. The in-process map, one per container as in intent, is keyed by PR, snapshot SHA and fingerprint. The lookup and the registration happen with no `await` between them.

- Two requests that each refresh to the same commit share one provider request, because the refresh stamp is not in the key.
- A request that finds a newer head never joins a generation for the old snapshot.
- A joined request writes no log record of its own, and stops waiting at its own deadline without cancelling the shared generation.
- **Each request keeps its own `snapshot_refreshed`**, on success and on failure. It is true when the stored snapshot was replaced during this request's refresh step, by its own refresh or by a later one that superseded it.

**D8. Effects on what exists**

| Area | Effect |
| --- | --- |
| Other writers of `pr_files` or `head_sha` | None beyond `pulls/routes.ts`, `polling/routes.ts` and `seed.ts` (searched `server/src`). |
| Server tests | No test calls `GET /pulls/:id` today, so none depends on the live reply. `MockGitHubClient` gains `getPullHeadSha`. The Proxy double in `pulls-lookup.it.test.ts:25` needs no change. |
| Seed tests | `seed.it.test.ts` stays valid: counts, intent, review and findings of #482 do not change. The intent hash covers counts, not patches. |
| PR-list statistics backfill | Still runs for PRs never opened. It gets the condition `snapshot_sha IS NULL`, checked in the `UPDATE` too, so it cannot overwrite the statistics of a stored snapshot. A PR stored with zero files is refreshed by opening it, not by the list. |
| e2e flows on #482 | Flow 05 still finds the path, now with code under it. Flow 10 reads inside `data-testid="intent-card"`, which must stay. Flows find the tabs by button name, so no new button may contain "Files changed" or "Agent runs". Flow 15 waits for the current notice sentence, so AC-104 appends a sentence and keeps that one. |
| `mcp/` | Uses the lookup, blast, reviews and runs routes only. It is re-checked because it aliases the shared contracts. |
| Token counts elsewhere | After special-token text, the repo map, the Skills count and Project Context stay exact instead of changing to estimates. No test relies on the change to estimates (searched `server/test`). |
| `linked_issue` in the detail answer | No longer filled (Q4). The contract field stays. |

**D9. Opening a target while files may have changed (AC-109).** The server can replace the snapshot early in a generation, while the old brief is still clickable. So every activation first re-reads the brief view, which costs one local read and no GitHub or model request:

- `snapshot_sha` equals the loaded detail's head SHA, or is null because no refresh ever stored one: open at once.
- It differs, or the read fails: reload the PR detail, then open. If that reload fails, show an error and open nothing.
- Only the latest pending target is kept. Back, a manual tab change or leaving the page cancels it.

This runs on every activation, not only while this page knows of a running generation. A generation started before a page reload, or in another tab, is invisible to the page but can replace the snapshot just the same.

### 2.3 What was read

**Curated files:**

| File | Points used |
| --- | --- |
| `server/LEARNINGS.md` | Single-request facts (2026-12-25); the unsafe tokenizer (2026-12-24); start stamps and the WSL2 clock (2026-10-21) |
| `server/INSIGHTS.md` | Time the worst-case untrusted input (2026-12-24) |
| `client/LEARNINGS.md` | Failed mutations already show a toast (2026-12-25); assert on the element, not only on its role (2026-12-21) |
| `client/INSIGHTS.md` | Test optional props at the real call site (2026-10-19); shared components belong in `components/` (2026-12-25) |
| `reviewer-core/LEARNINGS.md` | The SDK timeout does not bound the body (2026-10-23); low reasoning effort (2026-10-14); SDK error messages are unsafe to log (2026-10-21) |
| `e2e/LEARNINGS.md` | The sticky header covers scrolled content (2026-10-19); CI does not run `e2e.sh` (2026-12-25) |
| Root `LEARNINGS.md` | Install `reviewer-core` first (2026-10-13, 2026-12-21) |
| Root `INSIGHTS.md` | List replaced mechanisms for the verifier (2026-12-25) |

**Source files reopened although the brief covered them,** because a design choice depends on the exact code: `pulls/routes.ts`, `polling/routes.ts`, `octokit.ts`, the three LLM adapters, `price-book.ts`, `seed.ts`, the intent, blast and project-context modules, the diff viewer, `page.tsx`, `scripts/e2e.sh`, and the e2e flows that use #482. For the revision: the tokenizer adapter and its tests, `e2e/run.ts`, and the README of the installed `agent-browser` 0.27.0.

---

## 3. Existing code to reuse

| What | Where |
| --- | --- |
| View that never bills, single flight, failure keeps the old result | `server/src/modules/intent/service.ts:68,89,238` |
| Start stamp that never runs backwards | `server/src/modules/intent/helpers.ts:83` |
| Linked issue from closing keywords | `server/src/modules/intent/helpers.ts:24` |
| "Newest start wins" write rule | `server/src/modules/intent/repository.ts:93` |
| Rate-limited POST with a response schema | `server/src/modules/intent/routes.ts:27` |
| Deadline that aborts the work | `server/src/platform/resilience.ts:32` |
| Model choice for `risk_brief` | `server/src/modules/settings/feature-models.ts:51` |
| Blast data without LLM or GitHub | `server/src/modules/blast/service.ts:23` |
| Document loading and per-agent candidates | `server/src/modules/project-context/loader.ts:63`, `service.ts:242`, `candidates.ts:21` |
| Safe token count | `server/src/modules/project-context/tokens.ts:39` |
| Fencing; low reasoning effort | `reviewer-core/src/prompt.ts:56`; `reviewer-core/src/intent/derive.ts:32` |
| JSON schema of a Zod schema (not `parseWithRepair`, see D3) | `reviewer-core/src/llm/structured.ts:19` |
| Single-request precedent | `reviewer-core/src/llm/openrouter.ts:238` |
| Added and deleted counts of a patch | `patchStats` in `server/src/db/seed-fixtures.ts` |
| Verdict display; blocker count rule | `VerdictBanner.tsx:12`; `ReviewRunAccordion.tsx:59` |
| Open and scroll to a target with a nonce | `ReviewRunAccordion.tsx:50-56` |
| Page test with a mocked router | `client/src/app/agents/[id]/page.test.tsx:11` |
| Short-deadline test pattern | `server/test/intent-timeout.it.test.ts:12` |

---

## 4. Execution mode

**Single implementer, tasks in order**, as decided. The tasks also depend on each other in a chain, so parallel work would gain nothing.

**Checkpoint after T1.** The orchestrator commits T1 alone, runs its checks, and has both reviewers read that commit before T2 starts. This is a planned gate, not a fix round.

---

## 5. Tasks

**Setup, once** (dependencies are not installed in this worktree):

```bash
(cd reviewer-core && npm ci)
(cd server && pnpm install --frozen-lockfile)
(cd client && pnpm install --frozen-lockfile)
(cd e2e && npm ci)
(cd mcp && npm ci)
```

**Rules for every task**

- Copy the task's ACs from §1.1 into the handoff file.
- The implementer writes the tests its card lists. `test-writer` then fills gaps against §10.
- No timing assertion in a default test.
- Subagents write no `LEARNINGS.md` or `INSIGHTS.md`. They list insight candidates in their report.
- Report every mechanism that differs from this plan, not only moved files.

### T1. PR snapshot

- **AC:** 80, 81, 82, 83, 84, 85, 86, 87, 88; the abortable GitHub reads for 31, 73 and 94.
- **Depends on:** none.
- **Files owned:**
  - `server/src/db/schema/pulls.ts` and the generated `server/src/db/migrations/0014_*.sql`, `meta/0014_snapshot.json`, `meta/_journal.json`
  - `server/src/vendor/shared/adapters.ts`, then `client/src/vendor/shared/adapters.ts` (the GitHub port only, see §6)
  - `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`, `server/src/platform/resilience.ts` (a `signal` for `withRetry`)
  - `server/src/modules/_shared/start-stamp.ts` (new), `server/src/modules/intent/helpers.ts` (re-export only)
  - `server/src/modules/pulls/snapshot.ts` (new), `pulls/repository.ts`, `pulls/routes.ts`, `server/src/modules/polling/routes.ts`
  - `server/src/db/seed.ts` (`snapshotSha` on a fresh #482 only)
  - `server/test/pulls-snapshot.it.test.ts` (new), `server/test/github-pull.test.ts` (new)
- **Behaviour:**
  - Implement D1 and D2.
  - `getPullRequest` stops reading the linked issue, for every caller, and `resolveLinkedIssue` goes.
  - `withRetry` checks an optional `signal` before each attempt and ends its wait when it fires. Check the signal before the error's status: an aborted Octokit request may carry status 500, which counts as retryable (not verified). Without a signal nothing changes.
  - The refresh result is one of `stored`, `superseded`, `unstable`, `unavailable`, plus the live reply when there was one.
  - `GET /pulls/:id` refreshes, then answers from the stored snapshot (Q4). Its `head_sha` is `snapshot_sha`, or the known head when that is null.
  - List sync and polling share one write helper. For each PR, in its own transaction: lock the row, take the stamp, then update, setting `head_synced_at` only when the head really changes. If the row does not exist, insert it with "do nothing" on conflict, and go back to the lock if another writer was first. Polling still leaves `opened_at` unset, as today.
  - Where a stamp goes through a `sql` template: Pass the stamp as an ISO string cast to `timestamptz`; a raw `Date` in a `sql` template is rejected.
  - Move the start-stamp body to `_shared` and re-export it as `derivationStartedAt`, so intent and its test do not change.
  - Inside the transaction use only `tx`.
- **Skills:** `drizzle-orm-patterns`, `postgresql-table-design`, `fastify-best-practices`.
- **Expected output:** one generated migration with exactly three `ADD COLUMN` statements, and a detail route that never mixes two commits.
- **Validation:**
  ```bash
  cd server
  pnpm db:generate          # read the SQL: three nullable columns, nothing else
  pnpm typecheck
  pnpm exec vitest run test/intent-helpers.test.ts test/adapters.test.ts test/github-pull.test.ts test/llm-abort.test.ts
  pnpm exec vitest run test/pulls-snapshot.it.test.ts test/intent.it.test.ts test/reviews.it.test.ts test/integration.it.test.ts test/seed.it.test.ts
  cd ../client && pnpm typecheck
  ```

### T2. Contracts and shared line rules

- **AC:** 50, 51, 52, 53, 54, 56, 62; the shapes for 5, 38, 44, 59, 74, 89, 90, 93, 105, 108.
- **Depends on:** T1.
- **Files owned:** server copy first, then the client copy:
  - `{server,client}/src/vendor/shared/contracts/diff-lines.ts` (new), `contracts/brief.ts`, `adapters.ts`, `index.ts`
  - `client/src/components/diff-viewer/{helpers.ts,constants.ts,styles.ts}`, `CodeLine/CodeLine.tsx`
  - `server/test/diff-lines.test.ts` (new), `server/test/contracts.test.ts`, `client/src/lib/diff-lines.test.ts` (new)
- **Behaviour:**
  - The contracts in §6.
  - `diff-lines.ts` exports the row parser, the usable lines, number ranges, the focus-line rule (the spec's Line targets table), and the row finder for an opened address: the added row with that number, else the only row showing it, else none.
  - The client's `parsePatch` delegates to the shared parser. The "no newline" marker is a row without a number (Q2).
  - Mirror only these additions. The two `adapters.ts` copies already differ; do not resync the rest.
- **Skills:** `zod`, `typescript-expert`.
- **Expected output:** both packages compile, and one table of line cases passes in both.
- **Validation:**
  ```bash
  cd server && pnpm typecheck && pnpm exec vitest run test/diff-lines.test.ts test/contracts.test.ts
  cd ../client && pnpm typecheck && pnpm lint && pnpm exec vitest run src/lib/diff-lines.test.ts src/test/smoke.test.tsx
  cd ../reviewer-core && npm run typecheck
  cd ../mcp && npm run typecheck
  ```

### T3. One HTTP request per call

- **AC:** 70, 71, 72; the counter for 74.
- **Depends on:** T2.
- **Files owned:**
  - `server/src/adapters/llm/openai.ts`, `server/src/adapters/llm/anthropic.ts`, `server/src/adapters/mocks.ts`
  - `reviewer-core/src/llm/openrouter.ts`
  - `server/test/llm-single-request.test.ts` (new), `reviewer-core/test/openrouter-single-request.test.ts` (new)
- **Behaviour:**
  - **First write the AC-72 test and run it on the unchanged adapters**, so its request counts are today's. Use the `retry-after-ms` response header, which both locked SDK versions honour, to keep SDK waits short.
  - Then implement D3.
  - `MockLLMProvider` fires `onHttpRequest` once in single-request mode, so integration tests see a real count.
  - Error text that leaves the adapters never contains the provider's body.
- **Skills:** `typescript-expert`, `security`.
- **Expected output:** the ordinary call's counts are the same before and after. A single-request call sends exactly one request in all 15 failure cases (the 4 outcomes of AC-71 plus fenced or wrapped JSON, for 3 providers), and no `/models` request.
- **Validation:**
  ```bash
  cd reviewer-core && npm run typecheck && npm test
  cd ../server && pnpm typecheck && pnpm exec vitest run test/llm-single-request.test.ts test/llm-abort.test.ts test/price-book.test.ts test/adapters.test.ts
  ```

### T4. Brief engine: request and answer checks

- **AC:** 24, 27, 28, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 55, 56, 57, 58, 59, 106; applies 50 to 54.
- **Depends on:** T2, T3.
- **Files owned:** `reviewer-core/src/brief/{prompt.ts,request.ts,check.ts,generate.ts}` (new), `reviewer-core/src/index.ts`, `reviewer-core/test/brief-request.test.ts` (new), `reviewer-core/test/brief-check.test.ts` (new).
- **Behaviour:**
  - `prompt.ts`: `BRIEF_PROMPT_VERSION = 1` and the fixed instructions. They say that untrusted blocks are data, that only listed files and lines may be used, that the code was not shown, and that the summary has at most 3 sentences. The review's injection guard is not reused, because it tells the model to report findings.
  - `request.ts`:
    - Limits come from the spec's Budget table as a default parameter, so tests can pass a smaller budget. Each maximum includes the part's heading and markers.
    - Fence labels are constants; a document's path goes inside its block. Sort by code unit, never by locale.
    - Cut long text by a bounded search on code points, starting from a pre-sliced string.
    - Fit documents last, counting their markers, then count the whole final text, response schema included.
    - Return the messages, the list of cuts, and the set of files a risk may name.
  - `check.ts`: apply AC-47 to AC-59 and the stored text limits, and count every removal by reason.
  - `generate.ts`: one `completeStructured` call with `singleRequest`, 4,000 output tokens and low reasoning effort, then the checks. A blank summary counts as an invalid answer.
- **Skills:** `typescript-expert`, `zod`, `security`.
- **Expected output:** a pure module whose only side effect is the injected model call.
- **Validation:**
  ```bash
  cd reviewer-core && npm run typecheck && npm test
  cd ../server && pnpm typecheck
  ```

### T5. Brief service and routes

- **AC:** 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 17, 18, 24, 25, 26, 27, 28, 29, 30, 31, 33, 34, 36, 37, 38, 39, 44, 45, 46, 73, 74, 75, 76, 77, 79, 89, 90, 91, 93, 94, 95, 96, 97, 98, 99, 105; the server half of 108.
- **Depends on:** T1 to T4.
- **Files owned:**
  - `server/src/modules/brief/{constants,errors,helpers,inputs,repository,service,routes}.ts` (new), `server/src/modules/index.ts`
  - `server/src/modules/project-context/{candidates.ts,service.ts}` (candidates of all enabled agents)
  - `server/src/modules/intent/{service.ts,routes.ts}` (the AC-75 record, and a view for a captured snapshot)
  - `server/src/modules/blast/service.ts` (blast for captured paths and counts)
  - `server/src/adapters/tokenizer/index.ts`, `server/src/modules/project-context/{tokens.ts,README.md}`, `server/test/project-context-tokens.test.ts` (Q5)
  - `server/test/{brief-request.test.ts,brief.it.test.ts,brief-snapshot.it.test.ts,brief-rate-limit.it.test.ts}` (new)
- **First, the tokenizer.** `encode` gets empty allowed and disallowed special sets, so special-token text is ordinary text and never throws (`encode(text, [], [])` per `server/LEARNINGS.md`, 2026-12-24; check the installed signature). Only a failed encoder load leads to the estimate. `countDocumentTokens` keeps its slicing and drops its `<|` replacement, whose only reason is gone, so it counts the exact text. Its comment and the module README's "Tokenizer guard" section change with it.
- **Behaviour, in order for one request:**
  1. Find the PR in the workspace, else 404.
  2. Start this request's 60 s deadline (D6). It covers everything below.
  3. Capture the snapshot. If it does not agree, refresh once through T1 with the deadline signal and capture again, else `snapshot_not_agreeing`.
  4. Join or start the generation for this PR, snapshot SHA and fingerprint (D7).
  5. Take the start stamp. No files: `files_not_loaded`.
  6. Resolve `risk_brief` and its provider. A `ConfigError` becomes `no_api_key` with the provider's name.
  7. Gather inputs, each degrading on its own:
     - **Intent:** the cached intent, judged against the captured title, description, files and SHA. `IntentService.view` keeps its behaviour and shares the code.
     - **Blast:** a new `BlastService` method that takes the captured paths and file count. `forPull` reads the PR and calls it, so the route does not change. Cron jobs are counted without repeats.
     - **Issue:** `identifyLinkedIssue` on the captured description, then `getIssue` with a 10 s limit that aborts the read. This is the only issue read in a generation.
     - **Documents:** the loader with 3,000 tokens per document and no total limit, because T4 does the exact fitting with markers.
  8. Convert patches to counts and ranges here, so nothing later sees patch text.
  9. Call T4 with the deadline signal. Check the deadline again just before dispatch.
  10. Save under the PR row lock, with the bounded wait and the last check of D6.
- **Rules:**
  - Every failure is an `AppError` with a code from §6 and `details.snapshot_refreshed`, the real result for this request (D7), after a timeout too.
  - `finally` writes the one `pr_brief_generation` record. It holds codes and numbers, never an error message.
  - The rate limit is a route `config.rateLimit` whose error builder returns the `rate_limited` code. Check on version 11 that the built error is thrown.
  - Store `providerCostUsd` only. Store no issue title, because it is issue text.
- **Skills:** `fastify-best-practices`, `drizzle-orm-patterns`, `security`, `zod`.
- **Expected output:** `GET` and `POST /pulls/:id/brief`, registered and workspace-scoped.
- **Validation:**
  ```bash
  cd server
  pnpm typecheck
  pnpm exec vitest run test/brief-request.test.ts test/project-context-loader.test.ts test/project-context-tokens.test.ts test/project-context-discovery.test.ts test/repo-intel-rank-map.test.ts
  pnpm exec vitest run test/brief.it.test.ts test/brief-snapshot.it.test.ts test/brief-rate-limit.it.test.ts test/intent.it.test.ts test/blast-route.it.test.ts test/project-context-runs.it.test.ts test/skills-prompt.it.test.ts
  ```

### T6. Demo data

- **AC:** 100, 101, 102.
- **Depends on:** T5.
- **Files owned:** `server/src/db/seed-demo-pr.ts` (new: patches and brief), `server/src/db/seed.ts`, `server/test/seed-demo-brief.it.test.ts` (new).
- **Behaviour:**
  - Four patches with exactly +84/-0, +31/-6, +4/-0 and +7/-2. `src/config.ts` line 12 is an added row holding the fake key, and `src/api/users.ts` shows lines 45 to 52.
  - The fake key is `sk_live_xxx`, already used in `mocks.ts:184` and too short for key scanners.
  - The demo brief says what is true of the seed: intent used, blast missing (no index), no issue, no documents, 4 of 9 files, marked as demo data.
  - For an existing #482, apply AC-102 with Q7. `seedExperimentFixtures` is not touched.
- **Skills:** `drizzle-orm-patterns`.
- **Expected output:** a fresh seed whose brief reads as `ready` and not stale.
- **Validation:**
  ```bash
  cd server && pnpm typecheck && pnpm exec vitest run test/seed-content.test.ts
  pnpm exec vitest run test/seed.it.test.ts test/seed-demo-brief.it.test.ts test/integration.it.test.ts
  ```

### T7. Opening a file at a line

- **AC:** 61, 62, 63, 64, 65, 66, 67, 68, 69, 90, 93, 108, 109, 110, 111, 112; the data for 8.
- **Depends on:** T2, T5.
- **Files owned:**
  - `client/src/lib/hooks/brief.ts` (new: brief, generate, blast), `hooks/index.ts`, `hooks/intent.ts`, `hooks/brief.test.tsx` (new)
  - `client/src/lib/diff-target.ts` (new: address reading and building)
  - `client/src/components/diff-viewer/{DiffViewer/DiffViewer.tsx,FileCard/FileCard.tsx,CodeLine/CodeLine.tsx,styles.ts,index.ts}`, `FileCard/FileCard.test.tsx` (new)
  - `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `page.test.tsx` (new)
  - `…/_components/DiffTab/DiffTab.tsx`, `DiffTab.test.tsx` (new)
  - `client/messages/en/shell.json`
- **Behaviour:**
  - A focus item uses `router.push` with tab, file, line and commit in one address, so Back returns to Overview. A risk's file sends no line and no commit. Changing tabs by hand removes the three target values.
  - The target card opens whatever its size, gets an outline, and scrolls its line to the middle of the view. The sticky PR header hides content scrolled to the top (`e2e/LEARNINGS.md`, 2026-10-19). The scroll follows the navigation, not a data refetch.
  - Notices for AC-66 and AC-110 sit next to the target, so they are visible after scrolling. AC-67's notice is at the top of the tab.
  - After a generation that refreshed the snapshot, on success or failure, reload the PR detail **first**. Reload the brief view, blast and intent only when it has finished. The detail route asks GitHub again and can store a newer snapshot, so a brief view read earlier could still look fresh. Do the same when a successful answer's `snapshot_sha` differs from the loaded head SHA.
  - The reload has its own state, apart from "generating". A target activated meanwhile waits for it. If the reload fails, show an error and do not open the old diff.
  - Every activation of a focus item or a risk's file follows D9. The check for "File not in this PR's diff" (AC-69) comes after it. Items stay clickable during a generation.
  - The intent mutations get a mutation key, so the block can see a running request for this PR. When one ends, reload the brief view (AC-93).
- **Skills:** `next-best-practices`, `react-best-practices`, `react-testing-library`.
- **Expected output:** links that open the right row, tested through the real page.
- **Validation:**
  ```bash
  cd client && pnpm typecheck && pnpm lint
  pnpm exec vitest run src/lib src/components/diff-viewer DiffTab "pulls/[number]/page.test.tsx" IntentCard
  ```

### T8. The Overview block

- **AC:** 1, 2, 3, 6, 7, 8, 13, 15, 16, 17, 19, 20, 21, 22, 23, 32, 38, 44, 59, 60, 78, 90, 92, 93, 95, 104, 105, 107; the entry point for 61, 68 and 69.
- **Depends on:** T7.
- **Files owned:**
  - `…/pulls/[number]/_components/PrBrief/**` (new: banner, risks, focus, notes, tests)
  - `…/_components/BlastRadiusCard/**` (new)
  - `…/_components/OverviewTab/{OverviewTab.tsx,styles.ts,OverviewTab.test.tsx}`
  - `…/pulls/[number]/page.tsx` (props only)
  - `client/messages/en/{brief.json,blast.json,context.json}`
  - `client/src/app/repos/[repoId]/context/_components/ContextPage/ContextPage.test.tsx`, `client/src/components/project-context/ContextTab/ContextTab.test.tsx`
- **Behaviour:**
  - The layout of AC-15, as a grid that stacks when narrow. `IntentCard` keeps its test id and content.
  - The review line uses the newest `kind = 'review'` record with a verdict, through `VerdictBanner` without its summary, under a "From the latest review" label.
  - Map error codes, staleness reasons, blast reasons and omission reasons to message texts. An unknown code gets a general text.
  - Severity, staleness and missing inputs are text or labelled icons, never colour alone. Expanders and targets are real buttons.
  - All model text is a React text node. No `Markdown` component.
  - AC-104 appends a sentence to `providerNotice` and keeps the current one.
  - No timer or effect starts a generation (AC-92).
- **Skills:** `react-best-practices`, `react-testing-library`, `security`.
- **Expected output:** the block in all its states: empty, loading, ready, stale, failed, partly missing.
- **Validation:**
  ```bash
  cd client && pnpm typecheck && pnpm lint
  pnpm exec vitest run PrBrief BlastRadiusCard OverviewTab ContextPage ContextTab "pulls/[number]/page.test.tsx"
  ```

### T9. Browser flow

- **AC:** 3, 61, 64, 101, 103.
- **Depends on:** T6, T8.
- **Files owned:** `e2e/specs/16-pr-brief.flow.json` (new), `scripts/e2e.sh` (Q1 only).
- **Behaviour:** open PR #482; see the demo brief and its label; activate a focus item; check that the exact row is highlighted and really visible with `elementFromPoint`; go Back to Overview; reload and see the brief again. Never press Generate.
- **Proof that nothing was generated (AC-3, AC-103):** before the first `open`, register an init script with `agent-browser addinitscript <js>`. It wraps `fetch` before any page script runs, on every new document, and appends each request's method and path to `sessionStorage`, which survives the reload. At the end, assert that the list holds no request other than GET.
  - **Positive control:** the list holds a GET of `/brief` from the first visit and another one after the reload. If the script did not run, this fails instead of passing with an empty list.
  - **Why this one:** the wrapper of flow `07a` is lost on reload. The API log is written to different places by `e2e.sh` and CI, and a flow cannot read a file. The app sends every request through `fetch` (`client/src/lib/api.ts`), so the wrapper sees them all.
  - The command is in the README of the installed 0.27.0. That CI's pinned 0.45.1 still has it is not verified: check it first. The script stays registered until the runner closes the browser, which is harmless because this flow runs last and the script only records.
- **Expected output:** all 17 flows pass on the production build.
- **Validation:**
  ```bash
  cd e2e && npm run typecheck
  E2E_WEB_PRODUCTION=1 npm run e2e:hermetic
  ```

### T10. Documentation, before the final verification

- **AC:** none directly; it documents all of them.
- **Depends on:** T9.
- **Files owned:**
  - `docs/ai-context/01_PRODUCT_BOUNDARY.md`: PR brief becomes operational with its limits; Blast Radius has a UI card; the feature-model row; what goes to the LLM; remove `pr_brief` from the "not evidence" tables. Smart Diff and PR history stay scaffolded.
  - `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`: the brief flow, the snapshot rule, the routes and persistence tables
  - `server/README.md`, `server/docs/README.md`, `server/docs/architecture.md`, `server/docs/pr-brief.md` (new)
  - `reviewer-core/README.md`, `reviewer-core/docs/review-engine.md`
  - `client/README.md`, `client/docs/pr-review-screens.md`
  - `e2e/README.md`, `e2e/AGENTS.md` (flow counts), `e2e/docs/seed-and-flows.md`, `e2e/docs/agent-browser-usage.md` (`addinitscript`), `e2e/specs/README.md`
  - `README.md` (L05 row), `specs/README.md`, `specs/07-pr-brief.md` (status `implemented` and one changelog line only)
- **Expected output:** documents that match the final code, each new file listed in its index.
- **Validation:** check that every relative link resolves, re-read each cited `path:line`, then run `node scripts/verify-agent-instructions.mjs`.

### Final validation, once, on the merged result

```bash
(cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test)
(cd reviewer-core && npm run typecheck && npm test)
(cd client && pnpm typecheck && pnpm lint && pnpm test)
(cd mcp && npm run typecheck && npm test && npm run build)
(cd e2e && npm run typecheck && E2E_WEB_PRODUCTION=1 npm run e2e:hermetic)
```

**By hand, before the PR is marked ready:** the two columns stack on a narrow screen (AC-15), and p95 of `GET /pulls/:id/brief` is at most 200 ms on a local stack.

---

## 6. Contracts and migrations

### Contracts, server copy first, then the client mirror

**`adapters.ts`**

- `GitHubClient.getPullHeadSha(repo, n, options?: { signal? }): Promise<string>`
- The same optional `{ signal? }` on `getPullRequest` and `getIssue`
- `StructuredRequest.singleRequest?: { onHttpRequest?: () => void }`
- `InvalidStructuredOutputError` with `usage { tokensIn, tokensOut, providerCostUsd | null }` and no answer text

**`contracts/diff-lines.ts`** (new): see T2.

**`contracts/brief.ts`**

| Contract | Shape |
| --- | --- |
| `PrBriefAnswer` (from the model) | `summary`, `risks: Risk[]`, `review_focus: { file, line, reason }[]` |
| `PrBrief` (stored) | the same three with `risks` as a flat list; optional `intent`, `blast`, `history`; `meta` |
| `PrBriefMeta` | snapshot SHA, prompt version, fingerprint, started and finished times, provider, model, tokens in and out, cost or null, `inputs`, `cuts[]`, `omitted[]`, `demo` |
| `inputs` | files (loaded, total); intent, blast, issue and documents, each with a status and reason; the documents sent |
| `PrBriefView` | `state`, `brief`, `stale`, `stale_reasons[]`, `intent_available`, `snapshot_sha`, `snapshot_refreshed` |
| Staleness reasons | `snapshot_changed`, `head_changed`, `prompt_changed`, `context_changed` |

`Risks` stays exported, because `server/test/contracts.test.ts` imports it.

**Error codes:** `files_not_loaded` 409, `snapshot_not_agreeing` 409, `freshness_not_confirmed` 409, `no_api_key` 422, `request_too_large` 422, `rate_limited` 429, `provider_error` 502, `invalid_answer` 502, `timeout` 504. Each is listed in the spec except `request_too_large`, which AC-43 needs.

### Migration

**One migration is needed**, for the three columns of D1. `pr_brief` needs none. Expected SQL, generated by `pnpm db:generate` and never edited:

```sql
ALTER TABLE "pull_requests" ADD COLUMN "snapshot_sha" text;
ALTER TABLE "pull_requests" ADD COLUMN "snapshot_started_at" timestamp with time zone;
ALTER TABLE "pull_requests" ADD COLUMN "head_synced_at" timestamp with time zone;
```

It changes no existing value. The orchestrator runs `cd server && pnpm db:migrate` on the dev database before the demo.

---

## 7. Tests

Tests come from the ACs. No test calls a real model or GitHub.

| Code | File | What it proves |
| --- | --- | --- |
| S1 | `server/test/pulls-snapshot.it.test.ts` | A reader during a refresh held open by a slow insert trigger sees the old snapshot, then the new one. Also: a push between the two head checks, once and twice; both sync writers; a late refresh; a head stored mid-refresh by a sync, and by an earlier refresh; both sync writers held at the row lock across the refresh's start; a signal that fires during the GitHub reads or the lock wait, after which a released refresh stores nothing; unknown origin; no token. |
| S10 | `server/test/github-pull.test.ts` | The real GitHub adapter with `fetch` replaced: `getPullRequest` requests no issue for a body with `#12` or `closes #12`, and after an abort none of the three reads starts another attempt. |
| S2 | `server/test/diff-lines.test.ts` | The spec's line table, the "no newline" marker, ranges, and identical copies in both packages. |
| S3 | `server/test/llm-single-request.test.ts` | OpenAI and Anthropic over loopback: one request in each of the 4 failure cases, and for fenced JSON (OpenAI) or a tool input that is a JSON string (Anthropic), which must fail. Today's counts for ordinary calls. OpenRouter through the container: no `/models` request. |
| S4 | `server/test/brief-request.test.ts` | The real tokenizer: 8,000 with every input far over its limit, special-token text and long runs. The same inputs give identical bytes and counts before and after another caller counts special-token text on the shared tokenizer. A marker in a patch and after `@@` is absent; the same marker in the description is found. |
| S5 | `server/test/brief.it.test.ts` | Routes, tenancy, sharing, model choice, each missing input, one record per generation with 0 and 1 requests, no text in logs, failures keep the old brief, the 60 s deadline. The row lock held past the deadline and then released: the old brief is unchanged. A provider that reports no cost stores null. The view carries the loaded and total file counts. |
| S6 | `server/test/brief-snapshot.it.test.ts` | Staleness reasons, one refresh, no GitHub head read when agreeing, head moved during a generation, late finish, freshness not confirmed. A refresh between capture and gathering leaves the blast paths and the intent check on the captured files. Two requests that both refresh to one commit make one provider request, each with its own `snapshot_refreshed`, on success and on failure. A request that sees a newer head while an older generation runs refreshes and starts its own. |
| S7 | `server/test/brief-rate-limit.it.test.ts` | The 11th request in development mode gets 429 `rate_limited` and no model call. The limiter is off under `NODE_ENV=test`. |
| S8 | `server/test/seed-demo-brief.it.test.ts` | Patch counts and lines, no scannable key, the demo brief passing T4's checks with nothing removed, an existing #482 left alone. |
| S9 | `server/test/contracts.test.ts` | The stored brief contract: every focus item needs a file, line and reason. |
| R1 | `reviewer-core/test/openrouter-single-request.test.ts` | The same one-request cases for OpenRouter, fenced JSON and a stalled body included; the estimator is never called. |
| R2 | `reviewer-core/test/brief-request.test.ts` | Contents, one cut case per part, document order, reduced budgets, an injection text in every input, byte-equal repeats. |
| R3 | `reviewer-core/test/brief-check.test.ts` | Every removal, move, order and limit rule, with counts. |
| C1 | `client/src/lib/diff-lines.test.ts` | The same line table in the client, and identical copies. |
| C2 | `…/diff-viewer/FileCard/FileCard.test.tsx` | A file over 200 changed lines opens, is outlined, highlights the added row, scrolls. |
| C3 | `…/DiffTab/DiffTab.test.tsx` | The three notices, and a malformed commit that is never shown. |
| C4 | `…/PrBrief/*.test.tsx` | Every state and text of the block; HTML and links stay text, asserted on the elements. |
| C5 | `…/BlastRadiusCard/BlastRadiusCard.test.tsx` | Counts, distinct cron jobs, expanding, each reason. |
| C6 | `…/OverviewTab/OverviewTab.test.tsx` | Order of the parts, and the latest review's line. |
| C7 | `…/pulls/[number]/page.test.tsx` | Address, push, Back, repeat, waiting for refreshed files, the older-commit notice. A click while the provider's answer is pending: the same snapshot opens at once, a newer one reloads the detail first. The latest pending target wins; Back and a tab change cancel it. A failed reload opens nothing. Also: no commit sent to the API. |
| C8 | `client/src/lib/hooks/brief.test.tsx` | Reload after a refresh, on success and on failure, the detail first. A head change between the POST and the detail reload leaves the brief shown as stale. The running-intent signal. |
| C9 | `ContextPage.test.tsx`, `ContextTab.test.tsx` | The extended notice at both places. |
| E1 | `e2e/specs/16-pr-brief.flow.json` | The journey in a real browser. Only GET requests across first load, navigation and reload, with a positive control. |

**Test rules**

- For "no model call" tests, inject the provider that `risk_brief` really resolves to, and add a positive control (`server/LEARNINGS.md`, 2026-10-19).
- For the 60 s case, fake only `setTimeout` and `clearTimeout`, and assert the constant is 60,000. If that disturbs the Postgres client, use the short-constant pattern of `intent-timeout.it.test.ts:12`. The held-lock cases always use short constants, because Postgres measures its lock timeout in real time.

---

## 8. PR boundaries

One PR from `feat/l05-pr-brief`, left open. Commits in this order:

1. Spec and plan, before any code.
2. T1 alone, reviewed at the checkpoint.
3. T2 to T9, one commit per task or per close pair.
4. T10, then the final verification, saved as `docs/plans/L05-pr-brief-verification.md`.

The PR carries the tests for all its ACs. Its description links the spec, plan and verifier report and names the recorded workflow exceptions. `server/LEARNINGS.md` belongs to the orchestrator and is not part of any task's commit.

---

## 9. Reviews required

| When | architecture-reviewer | security-reviewer |
| --- | --- | --- |
| After T1 | Yes | Yes: data access, a route, untrusted patches |
| Whole PR | Yes | Yes: routes, prompt assembly, provider requests, logging, untrusted text on screen, address values |

`plan-verifier` runs on the final commit. Give it both review reports, per-file test output, and every deviation.

---

## 10. Traceability

| AC | Tasks | Tests |
| --- | --- | --- |
| 1 | T8 | C4 |
| 2 | T5, T8 | S5, C4 |
| 3 | T5, T8, T9 | S5, C4, E1 |
| 4 | T5 | S5 |
| 5 | T2, T5 | S5 |
| 6 | T8 | C4 |
| 7 | T8 | C4 |
| 8 | T7, T8 | C4, C8 |
| 9 | T5 | S5 |
| 10 | T5 | S5 |
| 11 | T5 | S7 |
| 12 | T5 | S5 |
| 13 | T5, T8 | S5, C4 |
| 14 | T5 | S5 |
| 15 | T8 | C6, manual |
| 16 | T8 | C4 |
| 17 | T5, T8 | S5, C4 |
| 18 | T5 | S5 |
| 19 | T8 | C6 |
| 20 | T8 | C5 |
| 21 | T8 | C5 |
| 22 | T8 | C4 |
| 23 | T8 | C4 |
| 24 | T4, T5 | R2, S6 |
| 25 | T5 | S5 |
| 26 | T5 | S5 |
| 27 | T4, T5 | R2, S6 |
| 28 | T4, T5 | R2, S5 |
| 29 | T5 | S5 |
| 30 | T5 | S5 |
| 31 | T1, T5 | S5, S10 |
| 32 | T8 | C4 |
| 33 | T5 | S4, S5 |
| 34 | T5 | S5 |
| 35 | T4 | R2 |
| 36 | T4, T5 | R2, S4 |
| 37 | T4, T5 | R2, S5 |
| 38 | T4, T5, T8 | R2, S5, C4 |
| 39 | T4, T5 | S4 |
| 40 | T4 | R2, S4 |
| 41 | T4 | R2 |
| 42 | T4 | R2 |
| 43 | T4 | R2 |
| 44 | T4, T5, T8 | R2, C4 |
| 45 | T4, T5 | R2, S4 |
| 46 | T4, T5 | S5 |
| 47 | T4 | R3 |
| 48 | T4 | R3 |
| 49 | T4 | R3 |
| 50 | T2, T4 | S2, R3 |
| 51 | T2, T4 | S2, R3 |
| 52 | T2, T4 | S2, R3 |
| 53 | T2, T4 | S2, R3 |
| 54 | T2, T4 | S2, R3 |
| 55 | T4 | R3 |
| 56 | T2, T4 | S9, R3 |
| 57 | T4 | R3 |
| 58 | T4 | R3 |
| 59 | T4, T8 | R3, C4 |
| 60 | T8 | C4 |
| 61 | T7, T8, T9 | C2, C7, E1 |
| 62 | T2, T7 | C1, C2 |
| 63 | T7 | C7 |
| 64 | T7, T9 | C7, E1 |
| 65 | T7 | C7 |
| 66 | T7 | C3 |
| 67 | T7 | C3 |
| 68 | T7, T8 | C7 |
| 69 | T7, T8 | C7 |
| 70 | T3 | S3, R1 |
| 71 | T3 | S3, R1 |
| 72 | T3 | S3, R1 |
| 73 | T1, T5 | S1, S5, S10 |
| 74 | T3, T5 | S5 |
| 75 | T5 | S5 |
| 76 | T5 | S5 |
| 77 | T5 | S5 |
| 78 | T8 | C4 |
| 79 | T5 | S5 |
| 80 | T1 | S1 |
| 81 | T1 | S1 |
| 82 | T1 | S1 |
| 83 | T1 | S1 |
| 84 | T1 | S1 |
| 85 | T1 | S1 |
| 86 | T1 | S1 |
| 87 | T1 | S1 |
| 88 | T1 | S1 |
| 89 | T5 | S6 |
| 90 | T5, T7, T8 | S6, C4, C8 |
| 91 | T5 | S6 |
| 92 | T8 | C4 |
| 93 | T5, T7, T8 | S6, C4, C8 |
| 94 | T1, T5 | S6, S10 |
| 95 | T5, T8 | S6, C4 |
| 96 | T5 | S6 |
| 97 | T5 | S6 |
| 98 | T5 | S6 |
| 99 | T5 | S6 |
| 100 | T6 | S8 |
| 101 | T6, T9 | S8, E1 |
| 102 | T6 | S8 |
| 103 | T9 | E1 |
| 104 | T8 | C9 |
| 105 | T5, T8 | S5, C4 |
| 106 | T4 | R2 |
| 107 | T8 | C4 |
| 108 | T5, T7 | S6, C7, C8 |
| 109 | T7 | C7 |
| 110 | T7 | C3, C7 |
| 111 | T7 | C7 |
| 112 | T7 | C3, C7 |

All 112 have a task and a test.

---

## 11. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | The snapshot change touches a route every PR page uses. | First and alone, with its own review; the offline path is tested (AC-88). |
| R2 | A provider SDK resends in a way the code does not show. | Requests are counted at a loopback server, not from code or `attempts`. |
| R3 | An ordinary caller changes by accident. | The regression test is written and run before the adapters change; the existing loop is not edited. |
| R4 | Untrusted text blocks the process or breaks token counting. | The adapter no longer changes to estimates on special tokens; the counter slices long runs; text is cut before counting; worst-case inputs in S4. |
| R5 | The two copies of the line rules drift. | Identical-copy tests in both packages. |
| R6 | jsdom passes while the row is hidden behind the sticky header. | E1 checks real visibility in a browser. |
| R7 | One more GitHub request per PR opening. | A single metadata read. For a PR that mentions an issue, the dropped issue read makes up for it. When a read fails, the stored snapshot is served. |
| R8 | Two copies of the PR data look inconsistent right after Generate. | The detail reloads before the brief view, and every activation compares snapshots first (D9). |
| R9 | A brief built only from facts is vague. | Judge it on the demo PR. Change the prompt and raise its version, never the "no diff code" rule. |
| R10 | A long PR uses up the two fix rounds. | The checklist up front, the T1 checkpoint, targeted checks per task. |
| R11 | A failed generation shows both a toast and the inline message, because the client toasts every failed mutation. | Accepted: the inline message is the one that stays. |
| R12 | A save or refresh waits for a row lock that another writer holds. | The wait is limited to the time left, and the deadline is checked again before the first write (D6). Sync writers hold a lock for one PR at a time. |

---

## 12. Resolved questions

The human approved the plan on 2026-12-25 and accepted the recommended answer to all 12 questions. §1.2 holds each answer in full.

1. **Q1:** yes, T9 adds the opt-in `E2E_WEB_PRODUCTION=1` to `scripts/e2e.sh`.
2. **Q2:** yes, the diff viewer's numbering is corrected for files without a final newline.
3. **Q3:** yes, the intent module writes one new log line for AC-75.
4. **Q4 to Q12:** the answers in §1.2 are accepted as written.

Nothing in the spec has to change for the build. A later change to the answer for Q7, Q9 or Q10 is a spec edit with a changelog line.

### Amendments after the final verification

On 2026-12-26 the human approved one extra round, beyond the two fix rounds, to close the gaps of the [first verification](L05-pr-brief-verification.md):

- **D6 and AC-97:** a finished brief also does not replace a stored brief that belongs to the current snapshot. The spec wording was changed to match.
- **"No timing assertion in a default test":** one exception, the linear-time test of the closing-keyword expression in `server/test/intent-helpers.test.ts`. Its limit is 2 s; the old expression took about 11 s and the new one takes under 1 ms.

### Amendment after merging `main` (2026-12-28)

[#111](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/111) merged first and added the same fact under another name. The human approved bringing the branch up to date.

- **D1:** the column is `pull_requests.files_head_sha`, from migration `0014_pr_files_head_sha`, instead of `snapshot_sha`. Wherever this plan names the column `snapshot_sha`, read `files_head_sha`. The API field `snapshot_sha` keeps its name. T1's migration is now `0015` and adds only `snapshot_started_at` and `head_synced_at`.
  A development database that ran this branch's earlier `0014_furry_human_cannonball` cannot run `0015`, because the columns exist. There, once: copy `snapshot_sha` into `files_head_sha` if that column exists, drop the three earlier columns, delete that migration's row from `drizzle.__drizzle_migrations`, then run `pnpm db:migrate`. Databases that come from `main` need nothing.
- **D2:** `refreshSnapshot` replaces the detail refresh of #111. It stores the files and their head in one transaction too, and also orders overlapping refreshes and syncs.
- **Blast route:** it keeps the new reason `stale_pr_files` when the stored files are not of the known head, and the Blast Radius card shows it (AC-21). A generation reads blast data only for a snapshot that agrees, so the brief never stores this reason. The card asks again when the commit on screen changes: otherwise a request that ran just before a detail refresh would keep saying "stale".
