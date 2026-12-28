# PR Why + Risk Brief

How the API writes and serves a PR's brief: a summary, risk areas and the lines
to read first. The acceptance behaviour is
[SPEC-07](../../specs/07-pr-brief.md); this document says how the code does it.
The screens are in
[PR review screens](../../client/docs/pr-review-screens.md).

## Routes

[`src/modules/brief/routes.ts`](../src/modules/brief/routes.ts). Both are
workspace-scoped: a PR of another workspace is a `404`.

| Route | Behaviour |
| --- | --- |
| `GET /pulls/:id/brief` | The stored brief and its freshness. No model or GitHub call, no write. |
| `POST /pulls/:id/brief` | Generates and answers with the same view. 10 per minute per client. |

The view (`PrBriefView` in
[`contracts/brief.ts`](../src/vendor/shared/contracts/brief.ts)):

| Field | Meaning |
| --- | --- |
| `state`, `brief` | `ready` with the brief, or `missing`: none is stored, or the stored JSON is not a valid brief. |
| `stale`, `stale_reasons` | `snapshot_changed`, `head_changed`, `prompt_changed`, `context_changed` (title, description, or the file list with its counts). |
| `intent_available` | The brief was written without a fresh intent and one is fresh now. |
| `snapshot_sha` | The commit of the stored files; `null` when unknown. |
| `snapshot_refreshed` | The stored files were replaced while answering this request. |

A failed generation carries `details.snapshot_refreshed`, and `details.provider`
when a key is missing:

| Code | Status | When |
| --- | --- | --- |
| `files_not_loaded` | 409 | The snapshot holds no files. |
| `snapshot_not_agreeing` | 409 | The stored files still do not belong to the known head after one refresh. |
| `freshness_not_confirmed` | 409 | At save time the head had not moved but the stored files were of another commit, or the PR was gone. |
| `no_api_key` | 422 | The `risk_brief` provider has no key. |
| `request_too_large` | 422 | The request does not fit its budget after every cut. |
| `rate_limited` | 429 | Over the route limit. |
| `provider_error` | 502 | The provider request failed. |
| `invalid_answer` | 502 | The answer is not JSON, does not match the schema, or has a blank summary. |
| `timeout` | 504 | The 60 s deadline passed. |
| `internal_error` | 500 | Any other failure. |

## The snapshot the brief stands on

A PR's **snapshot** is its stored files, patches, commits, description and
statistics, all of one commit, `pull_requests.files_head_sha`. It **agrees** when
that SHA is known and equals the known head
(`snapshotAgrees`, [`pulls/snapshot.ts`](../src/modules/pulls/snapshot.ts)).

- **A detail refresh** (`refreshSnapshot`) stores a snapshot only if GitHub
  reports the same head before and after the files and commits are read. If the
  two differ, it starts over once; if they differ again, it stores nothing. The
  files, commits, description,
  statistics, SHA and head are written in one transaction under the PR row lock
  (`saveSnapshot`, [`pulls/repository.ts`](../src/modules/pulls/repository.ts)).
- **Ordering:** `snapshot_started_at` stops an older refresh from replacing a
  newer one. `head_synced_at` stops a refresh from setting the head back after
  the list sync or polling stored another one.
- **The list sync and polling** (`saveSyncedPull`) move the known head and leave
  the snapshot alone, so the two no longer agree.
- **Readers** (`readSnapshot`) use one `repeatable read` transaction.
- **PRs stored before migration `0014`** have no snapshot SHA, so they do not
  agree until a detail refresh replaces them.

`GET /pulls/:id` runs a refresh and then answers from the stored snapshot, so it
still answers without GitHub.

## One generation

```mermaid
flowchart TD
  POST["POST /pulls/:id/brief"] --> CAP["read the stored snapshot"]
  CAP --> AGREE{"agrees?"}
  AGREE -->|no| REF["one detail refresh"]
  REF --> STILL{"agrees now?"}
  STILL -->|no| ERR["snapshot_not_agreeing"]
  STILL -->|yes| JOIN
  AGREE -->|yes| JOIN["join or start by PR, SHA, fingerprint"]
  JOIN --> GATHER["gather prepared facts"]
  GATHER --> LLM["one model request"]
  LLM --> CHECK["check files and lines"]
  CHECK --> SAVE["save under the PR row lock"]
```

`BriefService.generate`
([`service.ts`](../src/modules/brief/service.ts)):

1. **One 60 s deadline** covers the refresh, the inputs, the model request and
   the save.
2. **The snapshot** must agree, with one refresh if it does not. A snapshot that
   agrees is used as it is: GitHub is not asked for the head.
3. **Sharing:** requests with the same PR, snapshot SHA and fingerprint share
   one running generation (in process, so one API instance per database).
4. **The model** is the `risk_brief` feature model (Settings → Feature Models).
5. **Inputs** are gathered in parallel
   ([`inputs.ts`](../src/modules/brief/inputs.ts)). Each one that fails is
   recorded as missing with a reason code, and the generation goes on:

   | Input | Source |
   | --- | --- |
   | Title, description, changed files | The snapshot. Patches become counts and line ranges here; no patch text goes further. |
   | Intent | The cached intent, only if fresh for this snapshot. Never derived here. |
   | Blast radius | The repository index, for the snapshot's paths. |
   | Linked issue | Read from GitHub when the description closes exactly one issue of this repository; 10 s limit. |
   | Project documents | Those attached to every enabled agent and its enabled skills, at the clone's `HEAD`; at most 3,000 tokens each. |

   Review findings are not an input.
6. **The request** is built by `buildBriefRequest` in
   [`reviewer-core/src/brief/request.ts`](../../reviewer-core/src/brief/request.ts):
   every input is fenced as untrusted data, and the whole request is at most
   8,000 tokens (`BRIEF_BUDGET`; the cut rules are in
   [SPEC-07, Budget](../../specs/07-pr-brief.md#budget)).
7. **One HTTP request** (`sendSingleRequest`, see
   [review engine](../../reviewer-core/docs/review-engine.md#one-request-calls)):
   no SDK resend, no reprompt, no JSON repair, no price lookup. At most 4,000
   output tokens; low reasoning effort is sent to OpenRouter.
8. **The answer is checked**
   ([`check.ts`](../../reviewer-core/src/brief/check.ts)): unknown files are
   removed, focus lines are kept, moved or omitted by the
   [line rules](../../specs/07-pr-brief.md#line-targets), at most 5 risks and 8
   focus items stay, and every removal is counted by reason.
9. **The save** locks the PR row. A brief whose generation started later is not
   replaced, and a brief of the current snapshot is not replaced by one of
   another. If the head moved during the generation, the brief is stored under
   its starting SHA and reads as stale. A failed generation stores nothing.

## Storage

- `pr_brief.json`, one row per PR: the `PrBrief` contract, latest only. Its
  `meta` holds the snapshot SHA, prompt version, fingerprint, times, provider,
  model, tokens, cost, inputs, cuts, omissions and the `demo` mark. No prompt,
  document or issue text is stored.
- `pull_requests.files_head_sha`, `snapshot_started_at`, `head_synced_at`: added
  by migrations `0014` and `0015`. Apply them with `pnpm db:migrate`; boot does not.
- **Cost** is the provider-reported one or `null`, and is not part of run or
  PR-list totals.
- **Demo data:** the seed stores a brief for PR #482, marked `demo`, when none
  is stored, the stored snapshot agrees and every file and line it names is
  stored (`seedDemoBrief`, [`seed.ts`](../src/db/seed.ts)).

## Logs

- One `pr_brief_generation` record per generation: PR, provider, model, HTTP
  requests sent, tokens, cost, duration, outcome. A request that finds its PR
  but fails before a generation writes its own. A request that joins a running
  one, gets a `404` or is rate limited writes none.
- The automatic intent derivation on first open writes its own
  `intent_generation` record and is never counted in a brief's.

Neither record holds prompt, model output, document or issue text.

## Known limits

- The brief is written from facts, never from code. Only the files DevDigest
  stored are considered (at most 100, one page of GitHub's file list).
- OpenAI and Anthropic briefs show "cost unknown": those APIs report no cost.
- A model that wraps its JSON answer in a code fence fails with
  `invalid_answer`, because there is no second request. Choose a model that
  supports structured output.
- A slow list sync can briefly set the known head back; the next sync corrects
  it.
- If two generations of different snapshots overlap within milliseconds, a brief
  of the current snapshot can be answered as superseded. It shows as stale, and
  Regenerate fixes it. When a PR returns to an earlier head (force-push back)
  during a generation, the stored brief of that head is kept.
- Every attached document of every enabled agent is read and token-counted
  before the budget applies, with no cap on their number. The measured worst
  case for one 256 KiB document is about 0.9 s
  ([`tokens.ts`](../src/modules/project-context/tokens.ts)).
- An already open page may not show "stale" until it reads the brief again.
- For a PR whose files were stored without a commit SHA, the Blast Radius card
  can keep saying the files are not current after the refresh that confirms them,
  if both requests ran together. Reloading the page corrects it.
