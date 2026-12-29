# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents, skills and conventions. App Router + React Server/Client
components, data via **TanStack Query** hooks over the Fastify API. (Course
lessons add screens to the starter surface; Memory, Eval, multi-agent, CI and
dashboard screens are not built.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config · skills · context)"]
  SKILLS["/skills"] --> SKILL["/skills/:id<br/>editor · context · versions"]
  CONV["/repos/:repoId/conventions<br/>scan · triage · create skill"]
  CTX["/repos/:repoId/context<br/>Project Context"]
  PR --> TRACE["run trace drawer<br/>Prompt Assembly → Project Context"]
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /pulls/:id/(reviews|runs|comments|intent)<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss)<br/>GET/POST /pulls/:id/brief · GET /pulls/:id/blast-radius"| API
  AGENTS -->|"/agents · /agents/:id · /agents/:id/skills"| API
  SKILLS -->|"/skills · /skills/:id/(versions|agents)"| API
  CONV -->|"/repos/:id/conventions/(extract|skill) · /conventions/:id"| API
  CTX -->|"GET /repos/:id/context · /repos/:id/context/file<br/>GET/PUT /(agents|skills)/:id/context<br/>POST /repos/:id/refresh"| API
  AGENT -->|"GET/PUT /agents/:id/context"| API
  SKILL -->|"GET/PUT /skills/:id/context"| API
  TRACE -->|"GET /runs/:id/trace · /skills"| API
  SETTINGS -->|"/settings · /providers"| API
```

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, with a `*.test.tsx` beside the component where
one exists ([coverage rule](AGENTS.md#boundaries)).

### Project Context screens

The client side of [SPEC-06](../specs/06-project-context.md). The
[product boundary](../docs/ai-context/01_PRODUCT_BOUNDARY.md) decides whether
the capability counts as operational, and the
[server README](../server/README.md) describes the endpoints. The hooks named
below come from `src/lib/hooks/project-context.ts` unless noted.

| Screen | What it does | Hooks → endpoints |
| --- | --- | --- |
| `/repos/:repoId/context` | A repository's Markdown documents grouped by folder, with path filter, token counts, read-only preview (selection in `?path=`), "Used by" and "Attach to…". Refresh lists again; an unavailable clone offers "Re-clone repo". | `useContextListing` → `GET /repos/:id/context`; `useContextFile` → `GET /repos/:id/context/file?path=`; `useAttachContextDoc` → `GET`, then `PUT /(agents\|skills)/:id/context`; `useAgents`, `useSkills` (their own hook files) → `GET /agents`, `/skills`; `useRefreshRepo` (`core.ts`) → `POST /repos/:id/refresh` |
| Context tab on `/agents/:id` and `/skills/:id` (`?tab=context`) | The ordered attachment list, grouped by repository: add, remove, reorder and preview, with budget warnings. Each change saves the whole list. On an agent, documents inherited from skills are read-only. | `useAgentContext` / `useSetAgentContext` → `GET` / `PUT /agents/:id/context`; `useSkillContext` / `useSetSkillContext` → `GET` / `PUT /skills/:id/context`; `useContextListing`, `useContextFile` to browse and preview |
| Run trace → Prompt Assembly → Project Context | Each document the run considered: path, source (agent or skill), tokens, included or skipped with the reason, short commit. "Open" shows an included document's block as sent, as plain text. | `useRunTrace` (`trace.ts`) → `GET /runs/:id/trace`; `useSkills` (`skills.ts`) → `GET /skills` for skill names |

The sidebar entry "Project Context" opens the page for the current repository
and is hidden when no repository is in context
(`src/components/app-shell/hooks/useShellContext.ts`). The agent and skill tabs
share `src/components/project-context/ContextTab`; the page and the tabs share
`DocPreview` beside it, which treats document text as untrusted.

### PR Brief on the PR page

The Overview tab of a PR shows the brief, Intent, Blast Radius and Review focus,
and a focus item or a risk's file opens Files changed at that place. The parts,
hooks and address parameters are in
[PR review screens](docs/pr-review-screens.md#overview-pr-brief).

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
