# L05 lab evidence: Project Context on a real review run

**Status:** done, 2026-12-25. This is Step 7 ("Your task") of the
[L05 lab plan](L05-implementation-plan.md).
**Feature:** [SPEC-06 Project Context](../../specs/06-project-context.md), built
with the SDD chain in PRs
[#107](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/107) (6a backend),
[#108](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/108) (6b UI) and
[#109](https://github.com/SREDevOpsNL/aaen-dev-digest/pull/109) (6c e2e and docs).
**Code under test:** `main` at `3315b5f`, run locally against the development
database.

## What the lab asked for

1. Resync DevDigest's index of this repository.
2. Attach `TESTING.md` to the reviewer closest to test quality.
3. Run one review on one DevDigest PR, and show in the trace that the document
   was included: Prompt Assembly, token count and provenance.

## 1. Resync

- Repository `SREDevOpsNL/aaen-dev-digest`, resynced with `POST /repos/:id/resync`.
  The job finished `done`.
- `GET /repos/:id/context` then reported state `ready`, pinned commit
  `3315b5f623a37955dc4a26ab7a5d3f592e33df05`, 283 Markdown documents, 541,559
  tokens in total. `TESTING.md` counts 1,961 tokens.

## 2. Attachment

- Agent: **Test Quality Reviewer**, model `deepseek/deepseek-v4-flash` through
  OpenRouter.
- `PUT /agents/:id/context` with `TESTING.md` at position 0. `GET` returned it
  as `present`, 1,961 tokens, with no inherited skill documents.
- That fits the default budget: 8,000 tokens in total, 4,000 per document.

## 3. The paid run

The human approved exactly one paid run, on PR #109. Before it, PR #109 had to
be synced from GitHub, which needed a working GitHub token.

| Field | Value |
| --- | --- |
| Run id | `ca51bbc4-8a9f-43fa-b465-1c99949d5fa4` |
| PR | #109 (head `00b85f6`) |
| Agent | Test Quality Reviewer |
| Provider and model | openrouter, `deepseek/deepseek-v4-flash` |
| Status | `done` |
| Tokens | 4,550 in, 691 out |
| Duration | 7,066 ms |
| Findings | 0, score 100 |
| **Cost** | **$0.00041524** (`agent_runs.cost_usd`) |

No other paid call was made in L05 Step 7.

### Trace (`GET /runs/:id/trace`)

`project_context`:

```json
{
  "budget_tokens": 8000,
  "document_budget_tokens": 4000,
  "included_tokens": 1961,
  "skipped_tokens": 0,
  "model_calls": 1,
  "docs": [
    {
      "repo_id": "4415b480-c2c4-4c0d-802e-e94595aaaba0",
      "path": "TESTING.md",
      "commit_sha": "3315b5f623a37955dc4a26ab7a5d3f592e33df05",
      "content_sha256": "218f9e232c460720f9e377947821a6f99fe96d2a3580bface15b8254b8c68d34",
      "tokens": 1961,
      "source": "agent",
      "status": "included"
    }
  ]
}
```

- `specs_read` is `["TESTING.md"]`.
- `prompt_assembly.specs` holds the text that was sent: `TESTING.md` in full,
  inside `<untrusted source="spec-0">`.
- **Provenance check:** `git show 3315b5f:TESTING.md | sha256sum` prints
  `218f9e23…68d34`, the same `content_sha256` the trace recorded. The model
  received the document exactly as committed at the pinned SHA.
- The trace drawer's Prompt Assembly → Project Context lists the document with
  its tokens and source, and opens its full text (built in 6b).

### Not shown by this run

- **Skipped and stale documents** (over budget, missing path) are proven by the
  6a tests, not by a second paid run, as the plan decided:
  `server/test/project-context-loader.test.ts` (budget skips),
  `server/test/project-context-acs.it.test.ts` (AC-55/56/58) and
  `server/test/project-context-routes.it.test.ts` (stale path marked missing).
- **Experiment isolation** (no project context in HW2 runs, identical
  fingerprints, AC-51) is proven by `server/test/experiments.it.test.ts:371`.

## Final verification and retro

- [Final verification](L05-project-context-verification.md): `plan-verifier`
  against SPEC-06 on merged `main` at `3315b5f`.
- [Build retro](../retros/2026-12-25-l05-project-context-build.md): tokens, tool
  calls and fix rounds per agent for 6a–6c, plus five proposals. One row per run
  is in the [ledger](../retros/LEDGER.md).

## Problems met in Step 7

- The GitHub token saved in the local secrets file was rejected (`Bad
  credentials`). With the human's yes it was replaced by their `gh` CLI token.
  The API then needed a restart, because `LocalSecretsProvider` reads its file
  once per process (`server/LEARNINGS.md`, 2026-10-19).
