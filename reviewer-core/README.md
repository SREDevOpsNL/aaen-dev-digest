# `@devdigest/reviewer-core` — the review engine

Pure review logic: **diff → prompt → LLM → grounded findings**. No database,
GitHub, or filesystem; the only side effect is an LLM call through an **injected**
`LLMProvider`, which is what makes it mock-testable.

The **server** (`@devdigest/api`) is its only consumer today — for local
reviews in the studio. (The CI runner that runs the same engine in GitHub Actions
is added back in the Export-to-CI lesson, L06.) The server wires it via a tsconfig
path alias (`@devdigest/reviewer-core` → `../reviewer-core/src`) and consumes the
TypeScript **source** directly (tsx in dev, vitest in tests). The package never
emits JS — its `build` is a type-check.

## Pipeline

```mermaid
flowchart LR
  IN["inputs<br/>diff · system prompt · PR description · intent<br/>skills · repo map · callers"] --> PROMPT["assemblePrompt()<br/>prompt.ts"]
  PROMPT --> WRAP["wrapUntrusted() + INJECTION_GUARD<br/>fence untrusted content vs prompt injection"]
  WRAP --> LLM["LLMProvider (injected)<br/>llm/openrouter.ts"]
  LLM --> STRUCT["structured output<br/>llm/structured.ts<br/>Zod → JSON Schema · parse-with-repair"]
  STRUCT --> GROUND["groundFindings()<br/>grounding.ts<br/>mechanical citation gate vs the diff"]
  GROUND --> OUT["Review<br/>verdict · score · grounded findings"]
```

The grounding step is the mandatory gate: a finding that doesn't cite a real line
in the diff is dropped, so the engine can't hallucinate locations. The score is
recomputed deterministically from the **surviving** findings, not trusted from the
model. `review/run.ts` orchestrates the run (single-pass by default).

Every prompt slot except the diff and the system prompt is optional, and an
omitted slot leaves no section. The server fills these when it has a value: the
PR description, the PR `intent` (L03), enabled `skills` (L02), the repo map,
`specs` (L05: repository documents attached to the agent or its enabled skills), and
`callers`. No caller fills `memory` (planned for L07) yet.

Map-reduce is operational: an agent can select it, or `auto` can choose it for a
large multi-file diff. The `toReviewPayload()` helper formats a GitHub review
for the CI runner planned for L06; today only tests call it. The engine also
derives the PR intent itself (`src/intent/`, `deriveIntent`).

## PR Brief

A second, separate path: `generateBrief` (`src/brief/`) turns facts the server
prepared into one bounded model request and checks the answer against real files
and lines. It never receives patch text. See
[review engine](docs/review-engine.md#pr-brief-spec-07).

## Public API

Exported from `src/index.ts`: `assemblePrompt` / `renderSkillsSection` /
`wrapUntrusted` (prompt),
`groundFindings` / `groundingSummary` (grounding), `toJsonSchema` / `extractJson`
/ `parseWithRepair` (structured output), `reviewPullRequest` (the entry point),
`reduceReviews` / `sliceDiff` (map-reduce), `toReviewPayload` / `countBlockers`
(output), `deriveIntent` and its helpers (PR intent), `generateBrief`,
`buildBriefRequest`, `checkBriefAnswer` and their limits (PR Brief),
`OpenRouterProvider`, and
`sendSingleRequest`, the one-request transport the server's adapters share.
The file is the full list. Contracts (`Review`, `Finding`, `Verdict`, …) come from
`@devdigest/shared`.

## Testing

`npm test` (vitest) — hermetic units with a stubbed `LLMProvider`: prompt
assembly, the grounding gate, `toReviewPayload`, PR intent, and a full
`reviewPullRequest`. No keys,
no network. `npm run typecheck` doubles as the build. See
[`../TESTING.md`](../TESTING.md).
