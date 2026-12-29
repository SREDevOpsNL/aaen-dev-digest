# PR Why + Risk Brief (SPEC-07): verification report

- **verified_sha:** `aa5d4fcca1c2f0139d348ab6ffe8aa885ff433a5` (branch `feat/l05-pr-brief`)
- **Base ref:** `5b5c5fc` (`origin/main` after [#111](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/111))
- **Spec:** [`specs/07-pr-brief.md`](../../specs/07-pr-brief.md)
- **Plan:** [`docs/plans/L05-pr-brief-plan.md`](L05-pr-brief-plan.md), including its two amendment sections

This report is valid only for that commit. It replaces the report on `f9b469a`. The verifier read the code, the tests and the supplied output, and ran nothing.

`main` was merged into the branch after the last report. For this commit, the verifier read the diff of every file changed since `f9b469a`, except the retro files. The generated migration snapshots were checked only for their IDs and the snapshot columns. The changed source files behind the rows below were read again. All other rows are carried over, because their files did not change.

**Names after the merge:** the column is `pull_requests.files_head_sha` (`filesHeadSha` in code). Where a quoted requirement says `snapshot_sha` for the column, read `files_head_sha`. The API field `snapshot_sha` keeps its name.

**Tests:** all test results come from new runs on the merge commit `2447c08`. The commit after it, `aa5d4fc`, is reported to change only Markdown.

## Final update of 2026-12-29: PASS on `f6213f6`

- **verified_sha:** `f6213f64be35261fabad6118d91cbc1ca8b772bf` (branch `feat/l05-brief-skeleton`). Only Markdown changed after it.
- **Scope:** everything since `4fde6ab`: the intent derivation's time limits, no intent from patches of an older head, and 38 corrected line references in documents.
- **Counts:** 112 of 112 acceptance criteria met; 137 of 141 plan rows met, 4 not verifiable (45, 103, 130, 135), as before.

The verifier judged again the criteria on the intent, the snapshot and the "no diff code" rule (AC-8, 24 to 26, 36, 75, 80 to 99). All are met. The brief module did not change.

**Supplied results** on `f6213f6`: server typecheck clean, 605 unit tests passed, 340 tests with Postgres passed (1 skipped). On `7459a50`, after which no client file changed: client lint clean and 283 tests passed. Browser flows were not run locally on this commit; CI runs them.

**Architecture review** of the whole branch, skeleton included: three rounds. Its findings (abandoned git fetches, intents from older patches) are fixed, and nothing above a suggestion is open. No separate security review was run.

**Closed:** both findings of the update below. **Known and accepted:**

- If GitHub cannot be reached on the first opening of a PR whose head has moved, the intent shows as failed until Recompute or a review.
- Stored patches with no recorded commit (PRs stored before that column existed) still count as current.

## Update of 2026-12-29: PASS on `4fde6ab`

- **verified_sha:** `4fde6ab5c4721c6d1f6e137c9e976aba580bf5a9` (branch `feat/l05-brief-skeleton`)
- **Scope:** everything changed since `aa5d4fc`: the last merge of `main` into #112 (#100, #113, #114, #115), #116, and the loading skeleton for the first generation.
- **Counts:** 112 of 112 acceptance criteria met; 137 of 141 plan rows met, 4 not verifiable (45, 103, 130, 135), as before.

The verifier read the diff again and judged 52 criteria and 27 plan rows whose files it touches. The other rows are carried over from the report below, which describes `aa5d4fc`; its line numbers can have moved.

| Row | Result | Evidence |
| --- | --- | --- |
| AC-7 | met | The skeleton shows only without a stored brief: `BriefBanner.tsx:96`, `OverviewTab.tsx:27,38,52`. Tests in `PrBrief.test.tsx`: first generation, regeneration keeps the brief, gone after a failure. |
| AC-9 | met | Sharing is unchanged on the server; `useLastGeneration` in `hooks/brief.ts` is the old query, moved. |
| AC-36 | met | No file in `modules/brief/` uses the new `fetchPullHead` or `loadDiff` from #115. |
| AC-80 to 99 | met | #115 only reads `filesHeadSha`, to log a warning. |
| Plan row 94 | met | Was partial on `558bf97`: `client/docs/pr-review-screens.md` said the two lists appear only with a stored brief. Fixed in `4fde6ab`. |

**Supplied results** on `558bf97` (`4fde6ab` changes one Markdown file): client typecheck and lint clean, 283 client tests passed, 17 of 17 browser flows passed on a production build without keys. The other packages equal the last commit of #112, on which all CI checks passed.

**Not done:** no separate architecture or security review of the skeleton.

**Findings, not blocking:** since #115, deriving an intent on first open fetches from GitHub before its own time limit starts, so "Waiting for intent…" can last longer on a slow network. `server/docs/review-runs.md` cites line numbers in `run-executor.ts` that #115 moved.

Below this update is the report on `aa5d4fc`.

## 1. Verdict

**PASS.** All 112 acceptance criteria are met. No plan requirement is partial or missing.

Four plan rows could not be verified, because they are process steps or state outside the repository. They are not counted as met, and none of them supports an acceptance criterion. Section 6 lists them.

## 2. Counts

| | Met | Partial | Missing | Could not verify | Total |
| --- | --- | --- | --- | --- | --- |
| Acceptance criteria | 112 | 0 | 0 | 0 | 112 |
| Plan requirements | 137 | 0 | 0 | 4 | 141 |

Rows 139 to 141 are new: they come from the plan's amendment after the merge.

### Supplied results used

| Suite | Result |
| --- | --- |
| `reviewer-core` | 200 passed |
| `server`, hermetic | 588 passed, in a second run (see below) |
| `server`, with Postgres | 337 passed, 1 skipped |
| `client` | 283 passed |
| `mcp` | 71 passed |
| Browser flows, production build, no keys | 17 of 17 passed |

**First hermetic run:** it ran beside the client suite, and two tests in `server/test/project-context-tokens.test.ts` went over their 3 s limit. Run alone, the suite passed completely. This PR does not change that file, and no criterion depends on it.

### Judgement of the reported deviations

| # | Deviation | Criteria | Judgement |
| --- | --- | --- | --- |
| 1 | T1: the deadline is `{ signal, at }`, reads stop being awaited at the signal, NUL is replaced, start stamps are later than the stored ones | AC-80 to 88, 31, 73 | Still met |
| 2 | T3: one shared transport, redirects refused, body read through a cancelled reader | AC-70 to 72 | Still met; a followed redirect would have been a second request |
| 3 | T4: tokens estimated in segments | AC-39, 40, 45 | Still met; the final text is really counted, and the request is rebuilt with whole counts if they disagree |
| 4a | T5: a brief of the current snapshot is not replaced by one of another snapshot | AC-97 | Met with the wording the human approved on 2026-12-26 (note 4) |
| 4b | The same rule | AC-98 | Still met; a later-started brief is still never replaced |
| 4c | T5: a request that fails before joining a generation writes its own log record | AC-74 | Still met, and now tested. Each generation has one record, and a joined request writes none. |
| 4d | T5: start stamp taken at capture; code `internal_error`; bad characters replaced | AC-77, 98 | Still met |
| 5 | T7/T8: D9 lives in `useOpenDiffTarget`; no scroll nonce; loaded data is kept on a failed refetch | AC-65, 108, 109 | Still met; the diff tab mounts again on every opening, so it scrolls again |
| 6 | T9: the browser tool's request log instead of an init script | AC-3, 103 | Still met. The log is cleared before each visit, must hold that visit's GET of `/brief`, and must hold no POST, PUT, PATCH or DELETE. The API log shows no write request in this flow either. |
| 7 | Q1: a separate `next start` line | none | Fine |
| 8 | Workflow differences | none | Outside the criteria |
| 9 | Merge: `files_head_sha` from `main` replaces `snapshot_sha`; the migration was generated again as `0015`; the card shows `stale_pr_files` and asks again for another commit | AC-20, 21, 80 to 99, 108 | Still met. The rename changes no rule, and the plan's amendment records it. |

## 3. Acceptance criteria

**Paths.** `PR/` is `client/src/app/repos/[repoId]/pulls/[number]/`. `brief/` is `server/src/modules/brief/`. `core/` is `reviewer-core/src/`. `dv/` is `client/src/components/diff-viewer/`.

**Test codes** are those of plan section 7:

| Code | File | Code | File |
| --- | --- | --- | --- |
| S1 | `server/test/pulls-snapshot.it.test.ts` | R1 | `reviewer-core/test/openrouter-single-request.test.ts` |
| S2 | `server/test/diff-lines.test.ts` | R2 | `reviewer-core/test/brief-request.test.ts` |
| S3 | `server/test/llm-single-request.test.ts` | R3 | `reviewer-core/test/brief-check.test.ts` |
| S4 | `server/test/brief-request.test.ts` | C1 | `client/src/lib/diff-lines.test.ts` |
| S5 | `server/test/brief.it.test.ts` | C2 | `dv/FileCard/FileCard.test.tsx` |
| S6 | `server/test/brief-snapshot.it.test.ts` | C3 | `PR/_components/DiffTab/DiffTab.test.tsx` |
| S7 | `server/test/brief-rate-limit.it.test.ts` | C4 | `PR/_components/PrBrief/PrBrief.test.tsx` |
| S8 | `server/test/seed-demo-brief.it.test.ts` | C5 | `PR/_components/BlastRadiusCard/BlastRadiusCard.test.tsx` |
| S9 | `server/test/contracts.test.ts` | C6 | `PR/_components/OverviewTab/OverviewTab.test.tsx` |
| S10 | `server/test/github-pull.test.ts` | C7 | `PR/page.test.tsx` |
| E1 | `e2e/specs/16-pr-brief.flow.json` | C8 | `client/src/lib/hooks/brief.test.tsx` |
| | | C9 | `ContextPage.test.tsx`, `ContextTab.test.tsx` |

**Commits**, from the branch history and the list of files per commit:

| Task | Commit |
| --- | --- |
| T1 | `1519862`, fixes in `212cfbd` |
| T2 | `9ece5f1` |
| T3, T4 | `1c7d008`; T4 speed fix in `aa760ae` |
| T5 | `8511604` |
| T6 | `0e41ca0` |
| T7, T8 | `d79e90c` |
| T9 | `ea586ad` |
| T10 | `7f0b8b2` |
| Test gaps (S4, S5, C7) | `9123b75` |
| Review findings (T2, T4, T5, T7, T8, T9 files) | `149e22c` |
| Extra round | `0736730` (AC-44 and tests), `f9b469a` (spec and plan) |
| First final report | `f20f9eb` |
| Merge of `main` (#111): column name, migration `0015`, blast reason in the card | `2447c08` |
| Upgrade note and known limit after the merge | `aa5d4fc` |

The rows below name the commit that brought the behaviour, and a later one where it changed the behaviour.

### Generating and showing

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | "show a **Generate brief** button" | met | `PR/_components/PrBrief/BriefBanner.tsx:39-53` | C4 "offers Generate when nothing is stored…" | T8 | `d79e90c` |
| 2 | "show the summary, Risk areas and Review focus" | met | `BriefBanner.tsx:129`; `PR/_components/OverviewTab/OverviewTab.tsx:31-48` | C4 same test; S5 "generates, stores and reads back…" | T5, T8 | `8511604`, `d79e90c` |
| 3 | "show that brief without a new generation" | met | `brief/service.ts:94-97` | S5 same test; E1 (reload, no POST) | T5, T8, T9 | `8511604`, `d79e90c`, `ea586ad` |
| 4 | "no model request, no GitHub request and no write" | met | `brief/service.ts:204-247` | S5 "reads without a model request…", with positive control | T5 | `8511604` |
| 5 | "answer with the state `missing`, not with an error" | met | `brief/helpers.ts:24-27`; `brief/service.ts:214-224` | S5 "reads an unreadable stored brief as missing" | T2, T5 | `9ece5f1`, `8511604` |
| 6 | "**Regenerate** … without a confirmation step" | met | `BriefBanner.tsx:44,53` | C4 "regenerates on one click…" | T8 | `d79e90c` |
| 7 | "button shall be disabled, a loading state shall show, and a previous brief shall stay visible" | met | `BriefBanner.tsx:38,64` | C4 same test; C7 "opens the same snapshot at once while a generation is still running" | T8 | `d79e90c` |
| 8 | "disabled with 'Waiting for intent…'" | met | `client/src/lib/hooks/intent.ts:26-48` | C4 "waits for the intent request until it succeeds / fails"; C8 "signals a running intent request…" | T7, T8 | `d79e90c` |
| 9 | "share that generation and its result" | met (note 1) | `brief/service.ts:138-152` | S5 "shares one generation between two requests"; S6 "makes one provider request for two requests that both refresh…" | T5 | `8511604` |
| 10 | "answer not-found and do nothing else" | met | `brief/service.ts:177-183` | S5 "answers not-found for a PR of another workspace…" | T5 | `8511604` |
| 11 | "refuse the extra ones without a model request" | met | `brief/routes.ts:28-34`; `brief/constants.ts:10` | S7 "refuses the 11th generation…" | T5 | `8511604` |
| 12 | "provider and model chosen for the `risk_brief` setting" | met | `brief/service.ts:282-287` | S5 "uses the provider and model chosen for risk_brief" | T5 | `8511604` |
| 13 | "name the provider and link to Settings" | met | `brief/service.ts:288-289`; `BriefBanner.tsx:146-160` | S5 "names the provider without a key…"; C4 "names the provider without a key and links to Settings" | T5, T8 | `8511604`, `d79e90c` |
| 14 | "no changed files are loaded for this PR" | met | `brief/service.ts:279`; `brief/errors.ts:6` | S5 "fails without a model request when the snapshot holds no files" | T5 | `8511604` |

### Page layout

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 15 | "in order: the brief banner; Intent with Risk areas beside Blast Radius; Review focus…" | met | `OverviewTab.tsx:31-56`; `OverviewTab/styles.ts:5` | C6 "orders banner, Intent with Risk areas…"; manual at 1440 and 640 px | T8 | `d79e90c` |
| 16 | "summary, model, generation time, tokens and cost" | met | `BriefBanner.tsx:129-140` | C4 "shows the brief's model, time, tokens and cost" | T8 | `d79e90c` |
| 17 | "'cost unknown', never $0" | met | `BriefBanner.tsx:138`; `brief/service.ts:373` | C4 "says cost unknown, never $0"; S5 "stores only a provider-reported cost…" | T5, T8 | `8511604`, `d79e90c` |
| 18 | "not be added to the review cost in the PR list" | met | `server/src/modules/pulls/routes.ts:148-189` reads run costs only | S5 "stores only a provider-reported cost and keeps it out of the PR list" | T5 | `8511604` |
| 19 | "the newest one's verdict, finding count, blocker count, score and agent name" | met | `PR/_components/PrBrief/LatestReview.tsx:11-33`; `PrBrief/helpers.ts` | C6 "shows the newest completed review…", "says there are no blockers", "shows no verdict and no score…" | T8 | `d79e90c` |
| 20 | "symbols, callers, endpoints and distinct cron jobs, and an expandable list" | met | `PR/_components/BlastRadiusCard/BlastRadiusCard.tsx:43-118`; its `helpers.ts:18` | C5 "counts symbols, callers, endpoints and distinct cron jobs…" | T8 | `d79e90c` |
| 21 | "say so with the reason, and shall not present it as 'no impact'" | met (note 7) | `BlastRadiusCard.tsx:34-63`; its `helpers.ts:3-12` | C5 "says why the data is missing" (5 reasons, `stale_pr_files` included); "names every gap of incomplete data"; "asks again when a detail refresh brings another commit" | T8 | `d79e90c`, `2447c08` |
| 22 | "Written from facts about the PR, not from its code…" | met | `BriefBanner.tsx:62`; `client/messages/en/brief.json` | C4 first test (exact text) | T8 | `d79e90c` |
| 23 | "title, its severity as text, and its files, and shall expand" | met | `PR/_components/PrBrief/RiskAreas.tsx:43-75` | C4 "lists risks with severity in text…" | T8 | `d79e90c` |

### Inputs

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 24 | "not its unverified statements" | met | `core/brief/request.ts:361-416`; `brief/inputs.ts:57-69` | R2 "a fresh intent without its unverified statements"; S5 "sends a fresh intent…" | T4, T5 | `1c7d008`, `8511604` |
| 25 | "continue without it … list intent as missing with that reason" | met | `brief/inputs.ts:61-68` | S5 "goes on without it and says %s" (4 reasons) | T5 | `8511604` |
| 26 | "never create or refresh an intent" | met | `brief/inputs.ts:59` (read only) | S5 "never derives one…", with positive control | T5 | `8511604` |
| 27 | "the 10 symbols with the most callers, up to 5 callers each" | met | `core/brief/request.ts:426-542` | R2 "blast totals, the 10 symbols…"; S5 "is sent with callers, endpoints…" | T4, T5 | `1c7d008`, `8511604` |
| 28 | "mark the blast data as partial" | met | `core/brief/request.ts:466-469`; `brief/inputs.ts:78-80` | R2 "a partial index, marked"; S5 "is marked partial in the request and the brief" | T4, T5 | `1c7d008`, `8511604` |
| 29 | "list it as missing with the reason" | met | `brief/inputs.ts:81,163-167` | S5 "is missing with the reason %s when unusable" (4) | T5 | `8511604` |
| 30 | "read that issue from GitHub and include its title and text" | met | `brief/inputs.ts:85-102` | S5 "reads the one closed issue once…" | T5 | `8511604` |
| 31 | "cannot be read within 10 seconds, or the description closes several issues" | met | `brief/inputs.ts:90-113`; `brief/constants.ts:6` | S5 "goes on and says why…", "aborts the issue read itself at 10 seconds"; S10 "after an abort" | T1, T5 | `1519862`, `8511604` |
| 32 | "show 'none linked' and not count it as missing" | met | `brief/inputs.ts:89-90`; `PR/_components/PrBrief/BriefNotes.tsx:18` | C4 "lists inputs, cuts, omissions…"; S5 "says none…" | T5, T8 | `8511604`, `d79e90c` |
| 33 | "by name, then by ID … a repeated path is dropped" | met | `server/src/modules/project-context/candidates.ts:44-60`; its `service.ts:258-263` | S4 "takes agents by name then ID…"; S5 "sends the documents of every enabled agent…" | T5 | `8511604` |
| 34 | "continue without documents … list them as missing" | met | `brief/inputs.ts:124-148` | S5 "goes on without them when the clone cannot be read" | T5 | `8511604` |
| 35 | "usable lines … as number ranges" | met | `core/brief/request.ts:553-579` | R2 "each PR file with counts and usable ranges…" | T4 | `1c7d008` |
| 36 | "no patch line and no text that follows `@@`" | met | `brief/service.ts:295-300`; `BriefFileFact` in `core/brief/request.ts:60-65` | R2, S4 (marker absent, found in the description); S5 "sends counts and ranges only" | T4, T5 | `1c7d008`, `8511604` |
| 37 | "no review finding" | met | `core/brief/request.ts:67-81` has no such field | R2 "nothing but the named inputs…"; S5 same test | T4, T5 | `1c7d008`, `8511604` |
| 38 | "how many of how many were loaded" | met | `core/brief/request.ts:575`; `BriefNotes.tsx:41` | R2 "says how many of how many…"; S5; C4 "100 of 130 files loaded" | T4, T5, T8 | `1c7d008`, `8511604`, `d79e90c` |

### Token budget

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 39 | "never exceed 8,000 tokens, counted by the server's tokenizer on the final text" | met | `core/brief/request.ts:686-738`; `brief/service.ts:319` | S4 "stays within 8,000 tokens with every input far over its maximum" (3 kinds of text) | T4, T5 | `1c7d008`, `aa760ae`, `8511604` |
| 40 | "Each part shall stay within its maximum" | met | `core/brief/request.ts:42-53,311-596` | R2 "each part stays within its maximum"; S4 "keeps every part and the fixed text within its maximum" | T4 | `1c7d008`, `aa760ae` |
| 41 | "included whole or not at all … later ones are still tried" | met | `core/brief/request.ts:667-684` | R2 "documents: whole or not at all…"; S4 "keeps the documents within 3,000 tokens…" | T4 | `1c7d008` |
| 42 | "cut issue text, then the description, then files from the end" | met | `core/brief/request.ts:652-664` | R2 "cuts documents out, then issue text…" | T4 | `1c7d008`, `149e22c` |
| 43 | "fail without a model request" | met | `core/brief/request.ts:665`; `core/brief/generate.ts:56` | R2 "fails when nothing left to cut…"; R3 "makes no model call when the request cannot fit" | T4 | `1c7d008` |
| 44 | "list every input that was shortened, skipped or partly omitted" | met (note 5) | `core/brief/request.ts:403-415,527-536,590-596`; `brief/helpers.ts:43-89`; `BriefNotes.tsx:49-71` | R2 "a sent %s name over 200 characters is listed" (3), "shortened names are listed once…", "a sent statement clipped to a prefix is listed with its list"; S4 "marks the blast data as used in part…"; C4 "long names shortened" | T4, T5, T8 | `1c7d008`, `8511604`, `d79e90c`, `0736730` |
| 45 | "The same inputs shall always give the same request" | met | `core/brief/request.ts:111-112`; `server/src/adapters/tokenizer/index.ts:43` | R2 "gives the same bytes…"; S4 "gives the same bytes and counts before and after…" | T4, T5 | `1c7d008`, `8511604` |

### Checking the model's answer

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 46 | "does not match the response schema, or its summary is blank" | met | `core/llm/openrouter.ts:193-201`; `core/brief/generate.ts:78` | S5 "an answer outside the schema", "a blank summary"; R3 "fails on a blank summary" | T4, T5 | `1c7d008`, `8511604` |
| 47 | "Paths must match exactly" | met | `core/brief/check.ts:64-69` | R3 "keeps only exact paths…" | T4 | `1c7d008` |
| 48 | "no file left, or a blank title" | met | `core/brief/check.ts:59-73` | R3 "removes a risk with no file left or a blank title" | T4 | `1c7d008` |
| 49 | "not a PR file, or has a blank reason" | met | `core/brief/check.ts:90-99` | R3 AC-49 cases | T4 | `1c7d008` |
| 50 | "even if a deleted row shows the same number" | met | `server/src/vendor/shared/contracts/diff-lines.ts:92-128` | S2, C1 table; R3 AC-50 | T2, T4 | `9ece5f1`, `1c7d008` |
| 51 | "the displayed number of exactly one row, a deleted one" | met | `diff-lines.ts:104-108,128` | S2, C1; R3 AC-51 (fully deleted file) | T2, T4 | `9ece5f1`, `1c7d008` |
| 52 | "omitted as ambiguous" | met | `diff-lines.ts:129` | S2, C1; R3 AC-52 | T2, T4 | `9ece5f1`, `1c7d008` |
| 53 | "nearest added row … on a tie, to the lower number" | met | `diff-lines.ts:130-136` | S2, C1; R3 AC-53 (3 cases) | T2, T4 | `9ece5f1`, `1c7d008` |
| 54 | "omitted as having no usable line" | met | `diff-lines.ts:136` | S2, C1; R3 AC-54 (2 cases) | T2, T4 | `9ece5f1`, `1c7d008` |
| 55 | "keep the first and omit the other" | met | `core/brief/check.ts:105-110` | R3 "keeps the first of two items…" | T4 | `1c7d008` |
| 56 | "a PR file path, a line and a reason" | met | `server/src/vendor/shared/contracts/brief.ts:308-312` | S9 "stored PR brief: every focus item needs…"; R3 | T2, T4 | `9ece5f1`, `1c7d008` |
| 57 | "at most 5 risks, ordered high, medium, low" | met | `core/brief/check.ts:82-84,117` | R3 "holds at most 5, high first…" | T4 | `1c7d008` |
| 58 | "at most 8 Review focus items, in the model's order" | met | `core/brief/check.ts:113,118` | R3 "holds at most 8, in the model order…" | T4 | `1c7d008` |
| 59 | "how many … were removed or omitted, grouped by reason" | met | `core/brief/check.ts:48-55`; `BriefNotes.tsx:71` | R3 (counts in each case); C4 "Removed from the model's answer" | T4, T8 | `1c7d008`, `d79e90c` |
| 60 | "No notable risks flagged." / "No review focus suggested." | met | `RiskAreas.tsx:30`; `PR/_components/PrBrief/ReviewFocus.tsx:32` | C4 "says when no risk and no focus item remain…" | T8 | `d79e90c` |

### Opening a file

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 61 | "expanded and outlined, and with its line scrolled into view and highlighted" | met | `dv/FileCard/FileCard.tsx:56-96` | C7 "pushes one address…" (keyboard, 250-line file that starts collapsed); C2; E1 checks real visibility | T7, T8, T9 | `d79e90c`, `ea586ad` |
| 62 | "the added row shall be the target" | met | `diff-lines.ts:143-151`; `FileCard.tsx:83` | C2 "targets the added row…"; C1 | T2, T7 | `9ece5f1`, `d79e90c` |
| 63 | "the tab, file, line and the commit" | met | `client/src/lib/diff-target.ts:19-43`; `PR/page.tsx:74-75` | C7 exact address; "opens a shared link with…" | T7 | `d79e90c` |
| 64 | "return to the Overview tab" | met | `PR/page.tsx:75` (`push`) | C7 same test; E1 "Back returns to the Overview tab" | T7, T9 | `d79e90c`, `ea586ad` |
| 65 | "scroll to it again" | met | `FileCard.tsx:90-92` | C7 (second activation scrolls again) | T7 | `d79e90c` |
| 66 | "open the top of that file and explain" | met | `FileCard.tsx:83-120` | C3 "opens the top of the file…"; C7 "opens the top of the file for line=…" (4) | T7 | `d79e90c` |
| 67 | "File not in this PR's diff" | met | `PR/_components/DiffTab/DiffTab.tsx:60,94` | C3 "says at the top that the file is not in the diff…" | T7 | `d79e90c` |
| 68 | "that file expanded and its top in view" | met | `RiskAreas.tsx:60-72`; `FileCard.tsx:92` | C7 "opens a risk's file at its top…" | T7, T8 | `d79e90c` |
| 69 | "stay on Overview" | met | `client/src/lib/hooks/brief.ts:250-252` | C7 "stays on Overview for a risk's file that is not in the diff" | T7, T8 | `d79e90c` |
| 110 | "made for an older commit and the line may have moved" | met | `DiffTab.tsx:66`; `FileCard.tsx:127-132` | C7 "does not open the older diff…" (same number, another row); C3 "warns beside the row…" | T7 | `d79e90c` |
| 111 | "without the notice of AC-110" | met | `DiffTab.tsx:66` | C7 "opens a shared link with no commit" | T7 | `d79e90c` |
| 112 | "shall not display it or send it to the API" | met | `diff-target.ts:19-25`; `DiffTab.tsx:66` | C3, C7 (malformed commit gives only the notice, no request carries it) | T7 | `d79e90c` |

### One request

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 70 | "at most one HTTP request of any kind" | met | `core/llm/openrouter.ts:167-190,353-414`; `server/src/adapters/llm/openai.ts:152-203`; `anthropic.ts:166-218` | S3, R1 (counted at a loopback server); S3 "OpenRouter: one request and no model-list lookup" | T3 | `1c7d008` |
| 71 | "fail after that one request, without a repair or a resend" | met | Same | S3, R1 "fails after one request"; hang and stalled body cases | T3 | `1c7d008` |
| 72 | "keep their current repair and resend behaviour" | met | The ordinary loops are unchanged in the diff | S3, R1 "an ordinary call keeps its repair and resend behaviour" | T3 | `1c7d008` |
| 73 | "more than 60 seconds in total, input gathering included" | met | `brief/service.ts:102-105,277-335`; `brief/repository.ts:58-61` | S5 "the 60 second deadline" (6 cases, one with a fake clock); S1 deadline tests; S10 | T1, T5 | `1519862`, `8511604` |
| 74 | "one log record with PR, provider, model, number of HTTP requests…" | met (note 2) | `brief/service.ts:154-160,250-269` | S5: 1 request ("generates, stores…"), 0 requests ("names the provider without a key…"); S6 "writes one record for a request that fails before it joins a generation" | T3, T5 | `1c7d008`, `8511604`; test `0736730` |
| 75 | "logged separately and never counted in a brief's record" | met | `server/src/modules/intent/service.ts:121-126,293-321` | S5 "never derives one; the first-open derivation is logged apart" | T5 | `8511604` |
| 76 | "no prompt text, model output, document text or issue text" | met | `brief/service.ts:408-418`; `brief/errors.ts` (fixed texts) | S5 "logs and answers with codes and numbers only" | T5 | `8511604` |

### Failure

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 77 | "the stored brief shall stay unchanged" | met | `brief/repository.ts:45-68` | S5 "failures keep the stored brief" (10 cases) | T5 | `8511604` |
| 78 | "the reason and a way to try again, together with the previous brief" | met | `BriefBanner.tsx:69,146-164` | C4 "explains %s, offers a retry and keeps the previous brief" (9 codes) | T8 | `d79e90c` |
| 79 | "not be stored; after a reload its error is gone" | met | `brief/service.ts:153-163` stores nothing | S5 same group (GET after the failure) | T5 | `8511604` |

### PR snapshot

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 80 | "as one change" | met | `server/src/modules/pulls/repository.ts:123-178` | S1 "stores every part…", "shows a concurrent reader the old snapshot…", "leaves the old snapshot whole…" | T1 | `1519862`, `212cfbd` |
| 81 | "the same head SHA before and after" | met | `server/src/modules/pulls/snapshot.ts:65-77` | S1 "starts over once when a push lands…"; S10 "requests files and commits only after the PR metadata" | T1 | `1519862`, `212cfbd` |
| 82 | "start over once … store no part of what it read" | met | `snapshot.ts:35,65-79` | S1 "stores nothing after two pushes…" | T1 | `1519862`, `212cfbd` |
| 83 | "update the known head and leave the snapshot SHA unchanged" | met | `pulls/repository.ts:188-237`; `server/src/modules/polling/routes.ts:33` | S1 "updates the known head and leaves the snapshot…" (both writers) | T1 | `1519862`, `212cfbd` |
| 84 | "a refresh shall not replace it" | met | `pulls/repository.ts:133` | S1 "never replaces the snapshot of a refresh that started later" | T1 | `1519862`, `212cfbd` |
| 85 | "not set the known head back to its own SHA" | met | `pulls/repository.ts:161-173` | S1 "keeps the head it stored while a refresh was reading" (both writers) | T1 | `1519862`, `212cfbd` |
| 86 | "of one single snapshot, the one that is stored" | met | `pulls/routes.ts:328-374`; `pulls/repository.ts:50-69` | S1 "never mixes two snapshots in one answer…" | T1 | `1519862`, `212cfbd` |
| 87 | "not agreeing until a detail refresh replaces it" | met (note 6) | `snapshot.ts:30-32` | S1 "treats files of unknown origin as not agreeing…" | T1 | `1519862`, `212cfbd` |
| 88 | "still open from the stored snapshot" | met | `snapshot.ts:80-83`; `pulls/routes.ts:341` | S1 "opens the PR … without a token", "…when %s cannot reach GitHub" (2) | T1 | `1519862`, `212cfbd` |

### Freshness of a brief

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 89 | "record the snapshot SHA, prompt version and fingerprint" | met | `brief/service.ts:363-367` | S5 "generates, stores…" | T5 | `8511604` |
| 90 | "stale, with every reason that applies" | met | `brief/helpers.ts:30-40`; `BriefBanner.tsx:110` | S6 "is stale with every reason that applies"; C4 "keeps a stale brief on screen with every reason…" | T5, T7, T8 | `8511604`, `d79e90c` |
| 91 | "the same paths and the same added and deleted counts" | met | `brief/helpers.ts:35-36` | S6 "becomes stale after a commit that keeps the paths and counts" | T5 | `8511604` |
| 92 | "never regenerate it by itself" | met | `client/src/lib/hooks/brief.ts:158-186` (only a click calls it) | C4 stale test (10 minutes of timers); C7 "never generates by itself…" | T8 | `d79e90c` |
| 93 | "Intent is now available. Regenerate to include it." | met | `brief/service.ts:231-237`; `BriefBanner.tsx:123` | C4 "says when an intent is now available"; S6 | T5, T7, T8 | `8511604`, `d79e90c` |
| 94 | "try one detail refresh and go on only if the snapshot then agrees" | met | `brief/service.ts:113-131` | S6 "refreshes once and goes on" (2 cases) | T1, T5 | `1519862`, `8511604` |
| 95 | "could not be matched to its latest commit" | met | `brief/service.ts:130`; `brief/errors.ts:7-10` | S6 "fails without a model request and keeps the brief when…" (3); C4 | T5, T8 | `8511604`, `d79e90c` |
| 96 | "shall not ask GitHub for the current head" | met | `brief/service.ts:114` | S6 "never asks GitHub when the snapshot agrees, also without a token" | T5 | `8511604` |
| 97 | "save the brief under its starting SHA and show it as stale, unless AC-98 applies or the stored brief belongs to the current snapshot" | met (note 4) | `brief/repository.ts:50-66` | S6 "saves under its starting SHA…", "stores a late brief over an older one…", "keeps the stored brief when the PR returns to its snapshot during a generation" | T5 | `8511604`, `149e22c`; wording `f9b469a`, test `0736730` |
| 98 | "never replace a brief whose generation started later" | met | `brief/repository.ts:51-57`; `brief/service.ts:198-200` | S6 "never replaces a brief that started later" (newer revision; within one revision) | T5 | `8511604`, `149e22c` |
| 99 | "keep the previous brief and report that freshness could not be confirmed" | met | `brief/repository.ts:50`; `brief/service.ts:382` | S6 "keeps the old brief when the snapshot is gone / of another commit…" | T5 | `8511604` |
| 108 | "without a manual reload, whether the generation then succeeded or failed" | met | `client/src/lib/hooks/brief.ts:73-104,158-176`; `brief/errors.ts:38-48` | C7 "shows the refreshed files and description…" (both outcomes); C8; S6 | T5, T7 | `8511604`, `d79e90c`, `149e22c` |
| 109 | "shall not open the older diff. It opens once the refreshed files are loaded." | met (note 3) | `hooks/brief.ts:202-257` | C7 "does not open the older diff…", "makes a target wait…", "still does not open the older diff after the reload … failed" | T7 | `d79e90c`, `149e22c` |

### Demo data, disclosure and untrusted text

| AC | Requirement (short quote) | Status | Code | Test | Task | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | "a patch whose added and deleted counts equal that file's statistics" | met | `server/src/db/seed-demo-pr.ts`; `server/src/db/seed.ts:166` | S8 "gives every file a patch that matches its statistics…" | T6 | `0e41ca0` |
| 101 | "meets every rule …, reads as fresh, and is labelled as demo data" | met | `seed.ts:461-500` | S8 "stores a fresh, labelled brief…"; E1 "demo label true, stale false" | T6, T9 | `0e41ca0`, `ea586ad` |
| 102 | "change none of its files and add a demo brief only if…" | met | `seed.ts:461-500` | S8 "an existing #482" (5 cases) | T6 | `0e41ca0` |
| 103 | "the exact line in Files changed, with no model request" | met | As AC-61 | E1 (line 48 highlighted and visible; no write request) | T9 | `ea586ad` |
| 104 | "also sent to the model that writes PR briefs" | met | `client/messages/en/context.json:10`, used in `AttachMenu.tsx:78` and `ContextTab.tsx:75` | C9 (both places, exact text) | T8 | `d79e90c` |
| 105 | "list the documents that were sent" | met | `brief/helpers.ts:86`; `BriefNotes.tsx:49` | C4 "Documents sent"; S5 "sends the documents of every enabled agent in order and lists them" | T5, T8 | `8511604`, `d79e90c` |
| 106 | "inside untrusted-text markers, after an instruction to treat it as data" | met | `core/brief/request.ts:289-290,598-599`; `core/brief/prompt.ts:20-21` | R2 "every text input inside untrusted markers…" | T4 | `1c7d008` |
| 107 | "inert plain text" | met | React text nodes in `BriefBanner.tsx:129`, `RiskAreas.tsx`, `ReviewFocus.tsx` | C4 "shows HTML, Markdown and links of the model as inert text" | T8 | `d79e90c` |

### Notes on met rows

1. **AC-9.** The sharing key also holds the fingerprint, which includes the title. A title change during a generation therefore starts a second generation for the same snapshot. The approved plan says so (D7).
2. **AC-74.** The record's duration starts when the snapshot has been fixed, so a snapshot refresh before that is not in it. Provider and model are `null` when the failure came before the model was chosen.
3. **AC-109.** The waiting cases are tested with a Review focus item. A risk's file uses the same function (`useOpenDiffTarget`).
4. **AC-97.**
   - **The test proves the case.** It stores a real brief for the first commit, moves the PR to a second one, and holds a generation there. The PR then returns to the first commit, with matching files. The held generation started later, so AC-98 does not apply; without the new rule, its brief would have been stored. The test checks the answer, the unchanged stored brief, and the `superseded` record.
   - **The wording is slightly wider than the code.** The code keeps the stored brief only if the finished one belongs to *another* snapshot. If both belong to the current snapshot and only the known head has moved, the newer brief is saved. The criterion allows this, because its exception lifts the duty to save and forbids nothing. The changelog sentence reads as stricter. Adding "and the finished one does not" would remove the doubt. This does not block.
5. **AC-44.** The verifier read every place in the request builder that removes text. Each now reports it: title, description, issue title and text, intent purpose and statements, blast names and lists, file ranges, files and documents. A shortened entry that is then dropped is counted only as left out.
6. **AC-87.** Files without a stored SHA do not agree. Files stored by `main` after #111 do have one, so they can agree at once. #111 read the head only once, so a push during its read could have labelled them wrongly. Opening the PR with GitHub reachable replaces them. AC-81 holds for every refresh made by this code.
7. **AC-21.** For a PR whose files had no stored SHA, the card can keep saying they are not current after the refresh that confirms them, if both requests ran together. A page reload corrects it. The card is then too careful, but never says "no impact". `server/docs/pr-brief.md` lists it as a known limit.
8. **Plan Q8.** `main` now gives fixture PRs #501 and #502 a `files_head_sha`. Their snapshots agree, so Generate can run on them. Q8 still says it answers as in AC-95, and the amendment does not mention the change. No criterion depends on it.

### Effect of the extra round on met rows

- **AC-24, 27, 40, 45:** the text sent to the model is the same as before for the same inputs. Statements are cut by the same function and limit. Names are now cut while the text is written instead of before, so the result and the fitting decisions do not change.
- **AC-39:** the final count is untouched.
- **AC-98 and the server code:** no server source file changed, only tests.
- **S5:** one deadline test now uses 3 s for the limit and 4 s for the write, instead of 0.7 s and 1 s. The write still outlasts the limit, so it proves the same rule.

### Effect of the merge on met rows

- **AC-80 to 99 and 100 to 102:** in the pulls and brief modules, the server changes are the column's new name and nothing else. In the seed, the demo part only uses the new name. The same rules are tested under the new name: S1 37, S5 49, S6 26 and S8 7 passed.
- **AC-28, 29:** the brief's use of blast data did not change.
- **AC-20:** the counts and the list did not change. The card only receives the head SHA.
- **AC-3, 61, 64, 101, 103:** flow 16 passed on the merged code, with no POST, PUT, PATCH or DELETE.

## 4. Plan requirements

Numbered in plan order. "Unverified" rows are explained in section 6.

### Answers Q1 to Q12

| # | Requirement (short quote) | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| 1 | Q1 "one opt-in variable, `E2E_WEB_PRODUCTION=1`" | met | `scripts/e2e.sh:237-253` | |
| 2 | Q2 "gives that row no number" | met | `diff-lines.ts:58-59`; S2, C1 | |
| 3 | Q3 "writes one `intent_generation` record, only when it really derives" | met | `intent/service.ts:121-126,293-321` | |
| 4 | Q4 "A refresh does not write the title … `linked_issue` field is no longer filled" | met | `pulls/repository.ts:163-175`; `pulls/routes.ts:345-374` | |
| 5 | Q5 "special-token text is counted as ordinary text" | met | `server/src/adapters/tokenizer/index.ts:34-43`; `brief/service.ts:319` | |
| 6 | Q6 "Accepted as in SPEC-06" (marker variants) | met | `reviewer-core/src/prompt.ts` not changed | |
| 7 | Q7 "the snapshot must agree" | met | `seed.ts:463`; S8 | |
| 8 | Q8 fixture PRs "stay untouched" | met (note 8) | This PR's `seed.ts` diff does not touch the fixture code; `main` itself added `filesHeadSha` there (`seed.ts:528`) | |
| 9 | Q9 "provider-reported cost only" | met | `openai.ts:186`; `anthropic.ts:207`; `openrouter.ts:395-396` | |
| 10 | Q10 "`kind` is cut like a title … counted as `duplicate`" | met | `core/brief/check.ts:20,67,75` | |
| 11 | Q11 "optional `signal` … no retry starts and no commit begins" | met | `octokit.ts:26,82-141,368`; `snapshot.ts:59-77` | |
| 12 | Q12 "ordered by date, files by path" | met | `pulls/repository.ts:59,64` | |

### Decisions D1 to D9

| # | Requirement (short quote) | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| 13 | D1 three nullable columns, as amended | met | `server/src/db/schema/pulls.ts:21-25` (`files_head_sha`, from `main`) and `34-37` (the two stamps) | |
| 14 | D1 "Stamps are taken under the PR row lock" | met | `pulls/repository.ts:107-116,200-224`; S1 | |
| 15 | D1 existing rows "get `NULL` … Nothing is backfilled" | met | Migrations `0014` and `0015` hold only `ADD COLUMN`, with no default and no update | |
| 16 | D2 the four refresh steps | met | `snapshot.ts:45-84`; `pulls/repository.ts:123-178` | |
| 17 | D2 signal "checked before every GitHub read and retry…"; lock wait limited | met | `snapshot.ts:59-76`; `pulls/repository.ts:84-101`; S1 | |
| 18 | D2 "one read-only `repeatable read` transaction" | met | `pulls/repository.ts:50-69` | |
| 19 | D3 "existing loop stays byte-for-byte the same" | met | Diffs add one branch line and one method per adapter | |
| 20 | D3 "throwaway SDK client", counting `fetch`, no estimator | met | `openrouter.ts:167-190,369-386`; R1 | |
| 21 | D3 "One abort signal covers headers and body" | met | `openrouter.ts:130-146,172-177`; stalled-body tests | |
| 22 | D3 "parsed strictly" and an error with usage and no text | met | `openrouter.ts:193-201,398-403`; `server/src/vendor/shared/adapters.ts` | |
| 23 | D4 prompt and request code pure, in `reviewer-core/src/brief/` | met | `prompt.ts`, `request.ts`, `check.ts`, `generate.ts` | |
| 24 | D5 "Line rules live once"; identical copies tested in both packages | met | `contracts/diff-lines.ts`; S2, C1 "is the same file in both packages" | |
| 25 | D6 "the head check, the 'later start wins' check and the write are one step (AC-97 to AC-99)", as amended | met | `brief/repository.ts:46-67`; plan, "Amendments after the final verification" | |
| 26 | D6 "One 60 s deadline"; reads stop; writes bounded and awaited | met | `brief/service.ts:102-172`; `brief/repository.ts:58-66`; S5 | |
| 27 | D6 "One captured snapshot" | met | `brief/service.ts:186-202`; S6 "judges blast, intent and the fingerprint against one captured snapshot" | |
| 28 | D7 key and "no `await` between" lookup and registration | met | `brief/service.ts:138-149` | |
| 29 | D7 joined request: own deadline, no record, own `snapshot_refreshed` | met | `brief/service.ts:143-162`; S6 "sharing across refreshes" | |
| 30 | D8 backfill condition `snapshot_sha IS NULL`, "in the `UPDATE` too" | met | `pulls/routes.ts:113-127`; `pulls/repository.ts:243-254`; S1 | |
| 31 | D8 existing flows and seed tests stay valid | met | 17 of 17 flows; `seed.it.test.ts` 12 passed | |
| 32 | D9 every activation re-reads the brief view first; latest target only | met | `hooks/brief.ts:202-257`; C7 (6 tests) | |

### Tasks

| # | Requirement (short quote) | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| 33 | All tasks: "No timing assertion in a default test", as amended | met | One recorded exception: `server/test/intent-helpers.test.ts`, "reads a long run of spaces after a keyword in linear time". The timing tests in `project-context-tokens.test.ts` were there before; this PR does not change that file | |
| 34 | T1 `getPullRequest` "stops reading the linked issue"; `resolveLinkedIssue` goes | met | `octokit.ts:86-138`; S10 | |
| 35 | T1 `withRetry` checks the signal "before the error's status" | met | `server/src/platform/resilience.ts:97-125`; S10 | |
| 36 | T1 result `stored`, `superseded`, `unstable`, `unavailable`, plus the live reply | met | `snapshot.ts:21-27` | |
| 37 | T1 `head_sha` is `snapshot_sha`, or the known head | met | `pulls/routes.ts:357` | |
| 38 | T1 one write helper for list sync and polling | met | `pulls/repository.ts:188-237`; S1 | |
| 39 | T1 start stamp moved and re-exported | met | `_shared/start-stamp.ts`; `intent/helpers.ts:78` | |
| 40 | T1 "Inside the transaction use only `tx`" | met | `pulls/repository.ts:51-67,112-115,130-177,200-234` | |
| 41 | T1 owned files | met | File list of `1519862` | |
| 42 | T2 `diff-lines.ts` exports | met | `diff-lines.ts:42-151` | |
| 43 | T2 `parsePatch` delegates | met | `dv/helpers.ts:7-9` | |
| 44 | T2 "Mirror only these additions" | met | Diffs of both `adapters.ts` copies | |
| 45 | T3 AC-72 test first, "on the unchanged adapters" | unverified | The loops are unchanged in the diff | Test and code are in one commit |
| 46 | T3 one request "in all 15 failure cases", no `/models` | met | S3, R1 | |
| 47 | T3 `MockLLMProvider` fires `onHttpRequest` once | met | `mocks.ts:99`; S3 | |
| 48 | T3 errors "never contain the provider's body" | met | `openrouter.ts:92-100,184-189`; S3, R1 | |
| 49 | T4 `prompt.ts` version 1 and fixed instructions | met | `core/brief/prompt.ts:9-35` | |
| 50 | T4 limits as default parameter, constant labels, code-unit sort | met | `request.ts:42-53,111,598,730` | |
| 51 | T4 "bounded search on code points" | met | `request.ts:115-123,245-270` | |
| 52 | T4 documents last; return messages, cuts, risk files | met | `request.ts:667-718` | |
| 53 | T4 `check.ts` | met | `check.ts:44-121`; R3 | |
| 54 | T4 `generate.ts`: one call, 4,000 output tokens, low effort | met | `generate.ts:18-78`; R3 | |
| 55 | T5 tokenizer first, comment and README | met | `tokenizer/index.ts`; `project-context/tokens.ts:39`; module README | |
| 56 | T5 steps 1 to 4 | met | `brief/service.ts:99-152` | |
| 57 | T5 steps 5 and 6 | met | `brief/service.ts:200,279-291` | Stamp taken earlier, at capture (reported) |
| 58 | T5 step 7 intent, judged against the capture | met | `intent/service.ts:105-113`; `brief/inputs.ts:57-69` | |
| 59 | T5 step 7 blast for captured paths | met | `forFiles` in `server/src/modules/blast/service.ts:52-69`, called by `brief/inputs.ts:73` | |
| 60 | T5 step 7 issue, 10 s, aborted | met | `brief/inputs.ts:85-114` | |
| 61 | T5 step 7 documents, 3,000 each, no total limit | met | `brief/inputs.ts:117-149` | |
| 62 | T5 steps 8 and 9 | met | `brief/service.ts:294-335` | |
| 63 | T5 step 10 save, bounded wait, last check | met | `brief/repository.ts:45-68` | |
| 64 | T5 every failure an `AppError` with code and `snapshot_refreshed` | met | `brief/errors.ts:39-48`; S5, S6 | |
| 65 | T5 `finally` writes the one record, codes and numbers only | met | `brief/service.ts:265-268` | Extra record before a generation (reported, tested in S6) |
| 66 | T5 rate limit answers `rate_limited` | met | `brief/routes.ts:28-34`; S7 | |
| 67 | T5 "Store `providerCostUsd` only. Store no issue title" | met | `brief/service.ts:363-378`; S5 | |
| 68 | T6 four patches with the given counts | met | `seed-demo-pr.ts`; S8 | |
| 69 | T6 fake key `sk_live_xxx` | met | `seed-demo-pr.ts`, config patch line 12; S8 scanner check | |
| 70 | T6 demo brief "says what is true of the seed" | met | `seed.ts:473-498`; S8 | |
| 71 | T6 existing #482; fixtures not touched | met (note 8) | `seed.ts:461-500`; S8 | |
| 72 | T7 one `push`; risk without line or commit; tab change removes the target | met | `PR/page.tsx:74-84`; C7 | |
| 73 | T7 card opens, outline, middle of the view, "not a data refetch" | met | `FileCard.tsx:56-96`; C2 | |
| 74 | T7 notices next to the target or at the top of the tab | met | `FileCard.tsx:118-132`; `DiffTab.tsx:94`; C3 | |
| 75 | T7 reload the detail first, then brief, blast and intent | met | `hooks/brief.ts:73-104`; C8. The blast key holds the head SHA of the loaded detail, so it changes only after the detail has arrived | |
| 76 | T7 the reload has its own state; a target waits; a failure opens nothing | met | `hooks/brief.ts:126-144`; C7 | |
| 77 | T7 activations follow D9; AC-69 check after it; items stay clickable | met | `hooks/brief.ts:223-254`; C7 | |
| 78 | T7 mutation key; brief reloaded when an intent request ends | met | `hooks/intent.ts:9-48`; C8 | |
| 79 | T8 grid that stacks; `IntentCard` keeps its test id | met | `OverviewTab/styles.ts:5`; C6; flow 10 passed | |
| 80 | T8 review line through `VerdictBanner`, labelled | met | `LatestReview.tsx`; C6 | |
| 81 | T8 codes mapped to texts, unknown gets a general one | met | `PrBrief/constants.ts`, `helpers.ts`; C4 | |
| 82 | T8 text or labelled icons; real buttons | met | `RiskAreas.tsx:51-71`; `ReviewFocus.tsx:37` | |
| 83 | T8 model text is a React text node | met | C4 inert-text test | |
| 84 | T8 AC-104 "appends a sentence" | met | `context.json:10`; flow 15 passed | |
| 85 | T8 "No timer or effect starts a generation" | met | `hooks/brief.ts:158-186`; C4, C7 | |
| 86 | T9 the journey, Generate never pressed | met | `16-pr-brief.flow.json`; browser log | |
| 87 | T9 proof that nothing was generated | met | Flow steps for POST, PUT, PATCH, DELETE | Other mechanism than `addinitscript` (reported) |
| 88 | T9 positive control on both visits | met | Flow steps "the brief was read" and "read again" | |
| 89 | T9 "all 17 flows pass on the production build" | met | Browser log: `next start`, 17/17 | |
| 90 | T10 product boundary | met | `docs/ai-context/01_PRODUCT_BOUNDARY.md` diff | |
| 91 | T10 architecture overview | met | `docs/architecture/00_ARCHITECTURE_OVERVIEW.md` diff | |
| 92 | T10 server documents | met | `server/README.md`, `server/docs/README.md`, `architecture.md`, `pr-brief.md` | |
| 93 | T10 `reviewer-core` documents | met | `README.md`, `docs/review-engine.md` | |
| 94 | T10 client documents | met | `README.md`, `docs/pr-review-screens.md` | |
| 95 | T10 e2e documents | met | Five files updated; they describe the request log | |
| 96 | T10 `README.md`, `specs/README.md`, spec status and changelog | met | Diffs | |
| 97 | T10 links, cited lines, `verify-agent-instructions` | met | Reported at T10: 268 links in 29 files with 0 broken; all instruction checks passed on `f9b469a`. The plan's link to this report resolves now. No new run was supplied for this commit; the changes read add no relative link | |

### Contracts and migration (plan section 6)

| # | Requirement (short quote) | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| 98 | `adapters.ts` additions, both copies | met | Both diffs | |
| 99 | `contracts/brief.ts` shapes and staleness reasons | met | `contracts/brief.ts:300-415`; same names in the client copy | |
| 100 | "`Risks` stays exported" | met | `contracts/brief.ts:241` | |
| 101 | Error codes and statuses | met | `brief/errors.ts:5-22` | `internal_error` 500 added (reported) |
| 102 | One migration with three `ADD COLUMN`, as amended: the two stamps only | met | `0015_grey_true_believers.sql` holds exactly two `ADD COLUMN`; its journal entry follows `0014_pr_files_head_sha`, and `0015_snapshot.json` names the `0014` snapshot as its previous one | |
| 103 | `pnpm db:migrate` on the dev database before the demo | unverified | Local state. A database that ran this branch's earlier `0014` needs the one-time steps in the plan's last amendment first | |

### Tests (plan section 7) and validation

| # | Requirement | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| 104 | S1 | met | 37 passed; every named case is present | |
| 105 | S10 | met | 20 passed | |
| 106 | S2 | met | 16 passed | |
| 107 | S3 | met | 38 passed | |
| 108 | S4 | met | 16 passed | |
| 109 | S5 | met | 49 passed | |
| 110 | S6 | met | 26 passed | |
| 111 | S7 | met | 2 passed | |
| 112 | S8 | met | 7 passed | |
| 113 | S9 | met | 11 passed | |
| 114 | R1 | met | 22 passed | |
| 115 | R2 | met | 38 passed | |
| 116 | R3 | met | 19 passed | |
| 117 | C1 | met | 14 passed | |
| 118 | C2 | met | 4 passed | |
| 119 | C3 | met | 4 passed | |
| 120 | C4 | met | 24 passed | |
| 121 | C5 | met | 8 passed | |
| 122 | C6 | met | 4 passed | |
| 123 | C7 | met | 28 passed | |
| 124 | C8 | met | 10 passed | |
| 125 | C9 | met | 12 and 6 passed | |
| 126 | E1 | met | Passed | |
| 127 | "No model call" tests use the resolved provider and a positive control | met | S5 AC-4 and AC-26 tests | |
| 128 | 60 s case fakes only two timers; held locks use short limits | met | S5 "aborts the open model request…", "writes nothing when the row lock is held…" | |
| 129 | Final validation commands | met | Section 2; run on `2447c08`. Type checks, lint and the `mcp` build are reported with exit code 0, without their output | |
| 130 | By hand: columns stack; p95 at most 200 ms | unverified | Reported: stacked at 640 px, p95 9 ms over 60 calls, on `ea586ad` | |

### PR boundaries (section 8) and reviews (section 9)

| # | Requirement (short quote) | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| 131 | "Spec and plan, before any code" | met | `839cde3` holds only documents and precedes `1519862` | |
| 132 | "T1 alone" | met | `1519862`, fixes in `212cfbd`, then T2 | |
| 133 | "one commit per task or per close pair" | met | See the commit table | |
| 134 | "T10, then the final verification, saved as…" | met | T10 is `7f0b8b2`; the report was saved in `f20f9eb`, after it. This update replaces that text and cannot be in the commit it verifies | |
| 135 | One PR, left open, with links and exceptions | unverified | Not visible in the repository | |
| 136 | `server/LEARNINGS.md` not in any task's commit | met | Changed in `84152e5` and `7c65cce`, and later only in commits after `f9b469a`, none of which is a task commit | |
| 137 | Architecture and security review after T1 | met | Both reports on `1519862` and both re-reviews of `212cfbd`; all before T2 | |
| 138 | Both reviews on the whole PR; both reports given to the verifier | met | Reports on `d79e90c`; re-reviews cover the fixes, T9 and the extra round. For the merge, see section 6 | |

### Amendment after merging `main`

| # | Requirement (short quote) | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| 139 | "`refreshSnapshot` replaces the detail refresh of #111", with files and head in one transaction | met | `pulls/routes.ts:328-341`; `pulls/repository.ts:123-178`; the update of #111 is gone from the route; S1 | |
| 140 | The blast route "keeps the new reason `stale_pr_files`", "the Blast Radius card shows it", and "the brief never stores this reason" | met | `server/src/modules/blast/service.ts:24-35`; `client/messages/en/blast.json:30`; both contract copies, line 172; C5. A brief calls `forFiles`, which cannot give this reason, and only after the snapshot agrees (`brief/service.ts:114-131`). `blast-route.it.test.ts`: 11 passed | |
| 141 | "The card asks again when the commit on screen changes" | met (note 7) | `hooks/brief.ts:38-44`; `PR/page.tsx:155`; C5 "asks again when a detail refresh brings another commit" | |

## 5. First verification and what closed it

The first verification, on `7c65cce`, gave **FAIL**: two criteria and two plan rows were partial. The human then allowed one extra round, beyond the two fix rounds of the plan.

| Gap found on `7c65cce` | What closed it | Checked now |
| --- | --- | --- |
| **AC-97:** after a force-push back, a finished brief was not saved, although the text said it must be | The human accepted the behaviour. The criterion, its changelog and the diagram were changed in `f9b469a`. A test was added in `0736730`. | New wording, code and test agree (note 4) |
| **AC-44:** blast names over 200 characters were shortened without being listed | `0736730` lists them as "long names". It also lists clipped intent statements, which the first report did not name. | Every shortening in the request builder is now reported (note 5) |
| **Plan D6:** the save rule was wider than the plan | Recorded in the plan's amendments | Row 25 |
| **Plan rule on timing assertions:** one test depends on a 2 s limit | Accepted as one exception in the plan's amendments | Row 33 |
| **Weak evidence:** no test for the log record of an early failure; no review reports or file lists | A test in S6; the reports and file lists were supplied | Rows 97, 136, 137 and 138 are now met |

Both amendments are recorded as approved by the human, in the spec changelog and at the end of the plan. The verifier can see the record, not the approval itself.

There are no open partial or missing items.

## 6. What could not be verified

- **Nothing was run by the verifier.** All results come from the supplied output. Type checks, lint and the `mcp` build were reported without their output. No link check or instruction check was supplied for this commit.
- **Row 45:** whether the AC-72 test really ran on the adapters before they changed.
- **Row 103:** the migration on the dev database, and the one-time steps for a database that ran the earlier `0014`.
- **Row 130 and AC-15:** the manual checks were made by the orchestrator on `ea586ad`. AC-15 is counted as met because its verification method is component plus manual. The merge did not change the layout styles.
- **Row 135:** the PR's description and open state.
- **Reviews of the merge:** an architecture review with nothing blocking was reported, but its report was not supplied. No security review of the merge was reported.
- **A real provider or GitHub:** by design, no test calls one. A paid demo on PR #91 before the merge was reported; the verifier did not see its result.

**Known and left open by the reviewers, none blocking:**

- If two generations of different snapshots overlap within milliseconds, the newer brief can be answered as superseded. It shows as stale, and Regenerate fixes it. `server/docs/pr-brief.md` lists it.
- If DevDigest's own answer check threw an error after a paid answer, the log record would have no tokens or cost. That needs a bug in our code.
- There is no cap on the number of attached documents counted per brief.
- After a refresh of a PR whose files had no stored SHA, the Blast Radius card can keep its "not current" text until the page is reloaded (note 7).

## 7. Traceability

Every criterion has a plan task, a test and a commit (section 3). No break in the chain was found.

## 8. Out of plan

Changes that no spec or plan requirement asks for. They are listed, not judged.

- `server/src/modules/intent/helpers.ts:12`: the closing-keyword pattern was rewritten to avoid quadratic time, after the security review, with two new tests. The plan allowed only a re-export in this file.
- NUL characters are replaced in all stored GitHub text, including the title, author and branches from the list sync and polling.
- `PR/page.tsx:126`: a failed refetch keeps the loaded PR on screen, for every tab.
- `dv/DiffViewer/DiffViewer.tsx:32`: file cards are keyed by path instead of position.
- A Retry button for a failed reload, and automatic clearing when the detail loads another way.
- `untilAborted` in `server/src/platform/resilience.ts`, used by several modules.
- `server/docs/pr-list-summary.md`, not in the T10 list.
- `docs/plans/L05-homework-pr-brief-prep.md` and `docs/plans/L05-pr-brief-plan-review.md`.
- Entries in the root `INSIGHTS.md` and in the root, `client`, `e2e`, `reviewer-core` and `server` `LEARNINGS.md` files, as the repository workflow requires.
- `docs/retros/2026-12-26-l05-pr-brief-build.md` and `docs/retros/LEDGER.md`.
- `server/docs/pr-list-summary.md` cites `BACKFILL_LIMIT` at `routes.ts:103`; this PR moved it to line 111. The document's other `routes.ts` lines were not all checked.

Not part of this PR, because they came from `main` with #111: `server/src/modules/blast/mapper.ts` and `repository.ts`, migration `0014`, the reason `stale_pr_files` in both contract copies, `specs/05-blast-radius.md`, `mcp/test/get-blast-radius.test.ts`, `server/test/blast-mapper.test.ts` and `server/test/blast-route.it.test.ts`.
