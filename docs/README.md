# docs/ — cross-package

Reference material describing how the system works **today**, across more than
one package. Human-first prose and diagrams; agents read it on demand via the
`Read when` pointers in [`../AGENTS.md`](../AGENTS.md).

## Canonical product context

These three are the highest-authority documents in the repository after the
source itself. Link to them; never copy them.

| Path                                                             | What                                                 |
| ---------------------------------------------------------------- | ---------------------------------------------------- |
| [`ai-context/00_PRODUCT_IDENTITY.md`](ai-context/00_PRODUCT_IDENTITY.md) | Stable product truth — what DevDigest is      |
| [`ai-context/01_PRODUCT_BOUNDARY.md`](ai-context/01_PRODUCT_BOUNDARY.md) | Which capabilities are operational vs scaffolded |
| [`architecture/00_ARCHITECTURE_OVERVIEW.md`](architecture/00_ARCHITECTURE_OVERVIEW.md) | Cross-module technical source of truth |

## Other cross-package material

| Path                                          | What                                                             |
| --------------------------------------------- | ---------------------------------------------------------------- |
| [`agent-prompts/`](agent-prompts/README.md)   | System prompts for the built-in reviewers + model-choice notes    |
| [`ai-context/02_AGENT_ENVIRONMENT.md`](ai-context/02_AGENT_ENVIRONMENT.md) | Where coding agents execute, workspace identity, editing fallbacks |
| [`workflow/spec-driven-development.md`](workflow/spec-driven-development.md) | The SDD workflow: spec → plan → build → verify → retro, its human gates, and the rules for each stage (client-neutral) |
| [`plans/`](plans/) | Implementation plans, evaluations and homework evidence, per lesson. Dated records, not a description of today's system |
| [`testing/2026-12-23-coverage-review.md`](testing/2026-12-23-coverage-review.md) | Last review of untested behaviour; the strategy itself is [`../TESTING.md`](../TESTING.md) |
| [`skills/api-contract/`](skills/api-contract/README.md) | Text of the API Contract Reviewer's product skills; three are seeded |
| [`homework/L02/evidence/`](homework/L02/evidence/) | L02 submission evidence |
| [`course-data/course-notes.md`](course-data/course-notes.md) | Course framing; reference material, not a source of truth         |
| [`course-data/L04-mcp-servers-hybrid-patterns.md`](course-data/L04-mcp-servers-hybrid-patterns.md) | L04 lesson material (MCP servers, hybrid patterns, `devdigest-mcp` lab) in English; reference, not a source of truth |
| [`course-data/L05-spec-driven-development.md`](course-data/L05-spec-driven-development.md) | L05 lesson material (spec-driven development, the SDD agents, Project Context lab, homework sources) in English; reference, not a source of truth |

## Module documentation

Package-local reference material goes in `<package>/docs/`:

- [client](../client/docs/README.md)
- [server](../server/docs/README.md)
- [reviewer-core](../reviewer-core/docs/README.md)
- [e2e](../e2e/docs/README.md)
- [mcp](../mcp/README.md) — no `docs/` folder; its README covers it

## Specifications

Intent lives in `specs/`, not here:

- [Cross-package specs](../specs/README.md)
- [client](../client/specs/README.md) ·
  [server](../server/specs/README.md) ·
  [reviewer-core](../reviewer-core/specs/README.md) ·
  [e2e](../e2e/specs/README.md)
- mcp: [spec 04](../specs/04-devdigest-mcp.md), kept with the cross-package specs

## Rules

- Do not restate `README.md`. Link to it.
- Do not put intent here — that is `specs/`. Do not put rejected approaches here
  — that is `LEARNINGS.md`.
- If a doc goes stale, delete it. A wrong doc costs more than a missing one,
  because `AGENTS.md` points agents at it as curated truth.
