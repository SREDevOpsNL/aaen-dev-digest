# Skills

Reusable AI skills that provide specialized knowledge and workflows. Canonical location is `.claude/skills/`. Shared with the team via version control.

For Cursor compatibility, create a `.cursor/skills/ → ../.claude/skills` symlink locally; it is not checked in, so it does not exist in a fresh clone.

## Catalog

| Skill | Scope | Description |
|-------|-------|-------------|
| [fastify-best-practices](fastify-best-practices/SKILL.md) | Backend | Fastify routes, plugins, JSON-schema validation, error handling |
| [drizzle-orm-patterns](drizzle-orm-patterns/SKILL.md) | Backend | Drizzle schema, queries, relations, transactions, migrations |
| [postgresql-table-design](postgresql-table-design/SKILL.md) | Backend | Postgres schema design, data types, indexing, constraints |
| [next-best-practices](next-best-practices/SKILL.md) | Frontend | Next.js App Router, RSC boundaries, data fetching, optimization |
| [react-best-practices](react-best-practices/SKILL.md) | Frontend | React anti-patterns, state management, hooks rules |
| [react-testing-library](react-testing-library/SKILL.md) | Frontend | General-purpose React Testing Library guide with Vitest |
| [frontend-ui-architecture](frontend-ui-architecture/SKILL.md) | Frontend | React/Next.js architecture, placement, colocation, and code organization |
| [onion-architecture](onion-architecture/SKILL.md) | Backend | Onion Architecture boundaries for Fastify, Drizzle, adapters, and reviewer-core |
| [zod](zod/SKILL.md) | Full-stack | Zod schema validation, parsing, error handling, type inference |
| [typescript-expert](typescript-expert/SKILL.md) | Full-stack | Type-level programming, performance, tooling, migrations |
| [security](security/SKILL.md) | Full-stack | OWASP Top 10:2025, auth, injection, uploads, secrets |
| [mermaid-diagram](mermaid-diagram/SKILL.md) | Shared | Mermaid diagrams in markdown (flowcharts, sequence, ERD, …) |
| [engineering-insights](engineering-insights/SKILL.md) | Workflow | Capture non-obvious findings as they emerge and at task wrap-up |
| [pr-self-review](pr-self-review/SKILL.md) | Workflow | Manual pre-PR review: routes the local diff to the governing skills, runs package checks, reports PASS/WARN/BLOCKED |
| [run-plan](run-plan/SKILL.md) | Workflow | Manual SDD build stage: implement → review → ≤2 fix rounds → tests and validation → final plan-verifier bound to the commit SHA |
| [workflow-retro](workflow-retro/SKILL.md) | Workflow | Manual retrospective of a multi-agent run: per-agent tokens, models, tool calls, time, proposals; writes `docs/retros/` |

## What Are Skills?

Skills are modular packages that extend the AI agent with specialized knowledge and workflows. Unlike rules (always applied) or agents (invoked for specific tasks), skills are loaded on-demand when the agent determines they're relevant.

### Skills vs Rules vs Commands vs Agents

| Type | Scope | Loaded | Purpose |
|------|-------|--------|---------|
| **Rules** (`.mdc`) | Project conventions | Always or by file pattern | Persistent guardrails |
| **Commands** (`.md`) | User actions | On `/command` invocation | Slash commands |
| **Skills** (`.md`) | Domain knowledge | On-demand by agent | Specialized knowledge |
| **Agents** (`.md`) | Workflows | Via Task tool | Subagent orchestration |

## Creating New Skills

Each skill has:

- `SKILL.md` — Main skill file with rules and conventions (required)
- `examples.md` — Code examples showing good/bad patterns (recommended)
- `references.md` — Sources and rationale (optional)
