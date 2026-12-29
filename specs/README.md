# specs/ — cross-package

Forward-looking specs for work that spans more than one package. Work that
lives inside a single package goes in that package's `specs/` instead —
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

Specs are written in the spec stage of the
[SDD workflow](../docs/workflow/spec-driven-development.md). spec-creator writes
the **what and why**, implementation-planner turns an approved spec into the
**how**, and `run-plan` builds it. The rules a spec must meet are in that
document; the template is below.

Once shipped, set `Status: implemented` and move any durable explanation into
[`../docs/`](../docs/README.md). **Stale specs are worse than missing ones** —
an agent reads them as current intent.

## Naming and status

- File: `NN-feature-name.md`, the next free number in this folder, with the
  feature in kebab-case. A package's `specs/` keeps its own numbering.
- Spec ID: `SPEC-NN` here, and `<PACKAGE>-SPEC-NN` in a package folder (for
  example `CLIENT-SPEC-02`).
- Status: `draft` → `approved` → `implemented`. Only a human sets `approved`.
  `Supersedes:` names a spec or decision this one replaces.
- Specs 01–05 predate this template and keep their own status words.

## Template

```markdown
# <Feature>

**Spec ID:** SPEC-NN · **Status:** draft | approved | implemented · **Supersedes:** —
**Packages touched:** server, client, …
**Related:** issues, plans, designs

## Problem and user
Who has the problem, and why it matters now.

## Goals / Non-goals
Explicit boundaries, including what this feature does NOT do.

## User stories
- US-1: As a <user>, I want <capability>, so that <outcome>.

## Acceptance criteria (EARS)
| ID | Requirement | Story | Verify by |
| --- | --- | --- | --- |
| AC-1 | When <trigger>, the <system> shall <response>. | US-1 | unit / integration / component / e2e / manual |

EARS patterns: ubiquitous ("The <system> shall …"), event ("When …"),
state ("While …"), unwanted behaviour ("If …, then the <system> shall …"),
optional feature ("Where <feature> is enabled, …").

## Edge cases
## Non-functional requirements
Measurable: latency, limits, budgets, accessibility, security properties.

## Contracts and interactions
Contract changes (`@devdigest/shared`, server first), routes, and calls between
modules. Diagrams are allowed. No implementation detail.

## Inputs and provenance
Each input tagged `[reused: <module>]`, `[deterministic: <module>]` or
`[new: N LLM calls]`.

## Untrusted inputs
Which inputs are someone else's text, and how they stay data.

## Deviations from the design
What differs from the design or course material, and why.

## Open questions
- [NEEDS CLARIFICATION: …] — none may remain when Status is `approved`.

## Changelog
- YYYY-MM-DD — what changed and why.
```

## Index

- [`01-skills-for-review-agents.md`](01-skills-for-review-agents.md) - **implemented and verified**: reusable text-only skills, agent attachment, prompt wiring, and the updated Skills editor design.
- [`02-conventions-extractor.md`](02-conventions-extractor.md) - **implemented and verified**: bounded repository sampling, grounded convention candidates, human triage, and conversion of accepted rules into a Skill draft.
- [`03-intent-layer.md`](03-intent-layer.md) - **implemented (provisional, L03)**: cached PR intent from bounded, citation-checked evidence, the PR Intent card with Recompute, and intent-aware review under a trusted scope policy.
- [`04-devdigest-mcp.md`](04-devdigest-mcp.md) - **operational (L04)**: a stdio MCP server in `mcp/` with five task-shaped tools over the API, a database-only PR lookup route, and the Inspector, Claude Code and `/context` lab evidence.
- [`05-blast-radius.md`](05-blast-radius.md) - **operational via API and MCP (L04); its Overview card came with SPEC-07**: an honest, index-only PR impact map (direct callers, endpoints, unindexed files) behind `GET /pulls/:id/blast-radius`, with zero LLM calls and p95 under 200 ms.
- [`06-project-context.md`](06-project-context.md) - **implemented (L05)**: view-only discovery of a repository's Markdown documents at a pinned commit, with token counts and "used by"; ordered attachment to agents and skills; budgeted, fenced injection into reviews through a reusable loading operation; and trace provenance with the full text that was sent.
- [`07-pr-brief.md`](07-pr-brief.md) - **implemented (L05 homework)**: a PR Brief on the Overview tab (summary, risk areas, and review focus that opens the exact line) from one budgeted model request over prepared facts, never diff code; and stored PR files that agree with the head SHA.
