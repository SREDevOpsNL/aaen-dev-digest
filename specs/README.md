# specs/ — cross-package

Forward-looking specs for work that spans more than one package. One file per
feature: `NN-feature-name.md`. Work that lives inside a single package goes in
that package's `specs/` instead —
[client](../client/specs/README.md) ·
[server](../server/specs/README.md) ·
[reviewer-core](../reviewer-core/specs/README.md) ·
[e2e](../e2e/specs/README.md).

A spec describes **what to build and why it is done** — not how the code works
today (that is [`../docs/`](../docs/README.md)) and not what we already rejected
(that is [`../LEARNINGS.md`](../LEARNINGS.md)).

Typical cross-package work: repository registration across UI, API, job queue and
indexer; review dispatch and its SSE completion path; finding disposition versus
GitHub publication; offline degradation when GitHub or the LLM is unreachable;
authentication, if it is introduced; the Export-to-CI workflow.

Suggested shape:

```markdown
# <Feature>

**Status:** draft | agreed | in progress | shipped
**Packages touched:** server, client

## Problem
## Scope — in / out
## Contract changes        <!-- @devdigest/shared, server side first, always -->
## Acceptance criteria     <!-- how we know it is done -->
## Open questions
```

Once shipped, either delete the spec or set `Status: shipped` and move any
durable explanation into [`../docs/`](../docs/README.md). **Stale specs are worse
than missing ones** — an agent reads them as current intent.

A richer template and a formal status vocabulary can come later, when the first
real spec shows what is actually missing from this one.

## Index

- [`01-skills-for-review-agents.md`](01-skills-for-review-agents.md) - **implemented and verified**: reusable text-only skills, agent attachment, prompt wiring, and the updated Skills editor design.
- [`02-conventions-extractor.md`](02-conventions-extractor.md) - **implemented and verified**: bounded repository sampling, grounded convention candidates, human triage, and conversion of accepted rules into a Skill draft.
- [`03-intent-layer.md`](03-intent-layer.md) - **implemented (provisional, L03)**: cached PR intent from bounded, citation-checked evidence, the PR Intent card with Recompute, and intent-aware review under a trusted scope policy.
- [`04-devdigest-mcp.md`](04-devdigest-mcp.md) - **operational (L04)**: a stdio MCP server in `mcp/` with five task-shaped tools over the API, a database-only PR lookup route, and the Inspector, Claude Code and `/context` lab evidence.
- [`05-blast-radius.md`](05-blast-radius.md) - **operational via API and MCP, no UI (L04)**: an honest, index-only PR impact map (direct callers, endpoints, unindexed files) behind `GET /pulls/:id/blast-radius`, with zero LLM calls and p95 under 200 ms.
