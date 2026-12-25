verified_sha: 3315b5f623a37955dc4a26ab7a5d3f592e33df05
base ref: origin/main
date: 2026-12-25

# L05 Project Context (SPEC-06): final verification on merged main

**Inputs:** `specs/06-project-context.md` (AC-1 to AC-62) and `docs/plans/L05-project-context-plan.md` (tasks A1–A7, B1–B5, C1–C3, §7 tests, §10 traceability, §12 resolved questions).

**How this was checked:** `plan-verifier` (task C3) read the merged tree directly and did not trust the earlier branch counts (6a 49/49, 6b 102/102, 6c 24/24). Its pass was read-only, so it ran no suite. A test cited below proves that the test exists and what it asserts. It does not prove the test passed at this SHA; [§5](#5-caveats-closed-by-the-orchestrator) adds that evidence. A row is `met` when the code implements the AC and a test asserting that behaviour is in the tree. The PR column follows the plan's PR boundaries (6a = server and contracts, 6b = client, 6c = e2e and docs).

## 1. Acceptance criteria

| AC | Status | Code evidence | Test evidence |
| --- | --- | --- | --- |
| AC-1 | met | `server/src/adapters/git/simple-git.ts:144` (`ls-tree`); `server/src/modules/project-context/discovery.ts:28-41` (`/\.md$/i`, blob, regular modes) | `server/test/git-pinned-reads.test.ts:75`; `server/test/project-context-discovery.test.ts:22`; `server/test/project-context-routes.it.test.ts:135`; `e2e/specs/15-project-context.flow.json:10-12` |
| AC-2 | met | `server/src/modules/project-context/discovery.ts:19-38`; `server/src/modules/project-context/constants.ts:13-16`; `server/src/adapters/git/simple-git.ts:176-183` (commit-pinned reads only) | `server/test/project-context-discovery.test.ts:39`; `server/test/git-pinned-reads.test.ts:168`; `server/test/project-context-acs.test.ts:25` |
| AC-3 | met | `client/src/app/repos/[repoId]/context/_components/ContextPage/ContextPage.tsx:97,107`; `.../ContextPage/helpers.ts` | `.../ContextPage/ContextPage.test.tsx:99`; `.../ContextPage/helpers.test.ts:7,16` |
| AC-4 | met | `server/src/modules/project-context/service.ts:296`; `.../ContextPage/ContextPage.tsx:38` | `.../ContextPage/ContextPage.test.tsx:208`; `server/test/project-context-routes.it.test.ts:167` |
| AC-5 | met | `server/src/modules/project-context/service.ts:297-301`; `.../ContextPage/ContextPage.tsx:28,39-47` (`useRefreshRepo`) | `.../ContextPage/ContextPage.test.tsx:215` (POSTs only to `/repos/r1/refresh`); `server/test/project-context-routes.it.test.ts:167` |
| AC-6 | met | `.../ContextPage/ContextPage.tsx:55-63` | `.../ContextPage/ContextPage.test.tsx:227` (exact text, GitHub link, only Refresh button, no input) |
| AC-7 | met | `server/src/modules/project-context/discovery.ts:39,59-66`; `server/src/modules/project-context/service.ts:80-85,324-329` | `server/test/project-context-discovery.test.ts:79,103`; `.../ContextPage/ContextPage.test.tsx:122`; `server/test/project-context-acs.it.test.ts:216` |
| AC-8 | met | `server/src/modules/project-context/discovery.ts:44-53`; `.../ContextPage/ContextPage.tsx:159` | `server/test/project-context-discovery.test.ts:70`; `server/test/project-context-acs.it.test.ts:184`; `.../ContextPage/ContextPage.test.tsx:122,201` |
| AC-9 | met | `server/src/modules/project-context/service.ts:100`; `server/src/modules/project-context/repository.ts:187-202` (newest `done` clone/resync); `.../ContextPage/ContextPage.tsx:149-156` | `.../ContextPage/ContextPage.test.tsx:122,138`; `e2e/specs/15-project-context.flow.json:10-11` |
| AC-10 | met | `.../ContextPage/ContextPage.tsx:78` (refetch); the listing re-pins `currentHead`: `server/src/modules/project-context/service.ts:299` | `server/test/project-context-routes.it.test.ts:187` (no fetch); `.../ContextPage/ContextPage.test.tsx:138`; `client/src/lib/hooks/project-context.test.tsx:37` |
| AC-11 | met | `.../ContextPage/ContextPage.tsx:143` | `.../ContextPage/ContextPage.test.tsx:99` (first document by default, `?path=` replace), `:116` |
| AC-12 | met | `client/src/components/project-context/DocPreview/DocPreview.tsx:94-103` | `client/src/components/project-context/DocPreview/DocPreview.test.tsx:74`; `client/src/components/project-context/ContextTab/ContextTab.test.tsx:169` |
| AC-13 | met | `client/src/components/project-context/DocPreview/DocPreview.tsx:2,98` (no rehype-raw, `defaultUrlTransform`) | `.../DocPreview/DocPreview.test.tsx:44,83` |
| AC-14 | met | `.../DocPreview/DocPreview.tsx:41-50`; `.../DocPreview/helpers.ts` | `.../DocPreview/DocPreview.test.tsx:63,89`; `.../DocPreview/helpers.test.ts:8,23,31` |
| AC-15 | met | `server/src/modules/project-context/github-url.ts:2-5`; `server/src/modules/project-context/service.ts:90,124`; `.../DocPreview/DocPreview.tsx:89` | `server/test/project-context-discovery.test.ts:127`; `.../DocPreview/DocPreview.test.tsx:74` |
| AC-16 | met | `server/src/modules/project-context/repository.ts:124-167`; `client/src/app/repos/[repoId]/context/_components/UsedByPopover/UsedByPopover.tsx` | `server/test/project-context-routes.it.test.ts:201`; `server/test/project-context-acs.it.test.ts:197`; `.../ContextPage/ContextPage.test.tsx:154`; `e2e/specs/15-project-context.flow.json:22-26` |
| AC-17 | met | `.../ContextPage/ContextPage.tsx:37` | `.../ContextPage/ContextPage.test.tsx:238` |
| AC-18 | met | `.../DocPreview/DocPreview.tsx:71-76` | `.../DocPreview/DocPreview.test.tsx:123` |
| AC-19 | met | `server/src/modules/project-context/service.ts:104-112`; `server/src/adapters/git/simple-git.ts:176-183` | `server/test/git-pinned-reads.test.ts:143`; `server/test/project-context-routes.it.test.ts:222` |
| AC-20 | met | `server/src/modules/project-context/service.ts:288-292` | `server/test/project-context-routes.it.test.ts:249` |
| AC-21 | met | `client/src/vendor/ui/nav.ts:26`; `client/src/components/app-shell/hooks/useShellContext.ts:15` | `client/src/components/app-shell/hooks/useShellContext.test.tsx:33,48`; `client/src/components/app-shell/nav-sections.test.ts:15`; `e2e/specs/15-project-context.flow.json:8` |
| AC-22 | met | `server/src/modules/project-context/service.ts:333-347`; `server/src/modules/project-context/tokens.ts` | `server/test/project-context-discovery.test.ts:110`; `server/test/project-context-tokens.test.ts:43`; `.../ContextPage/ContextPage.test.tsx:106`; `.../DocPreview/DocPreview.test.tsx:74`; `e2e/specs/15-project-context.flow.json:12` |
| AC-23 | met | `client/src/components/project-context/ContextTab/ContextTab.tsx` | `client/src/components/project-context/ContextTab/ContextTab.test.tsx:100,119` |
| AC-24 | met | `server/src/modules/project-context/service.ts:166-182` | `.../ContextTab/ContextTab.test.tsx:100` (total 8,500 includes the inherited row); `server/test/project-context-routes.it.test.ts:388` |
| AC-25 | met | `.../ContextTab/ContextTab.tsx` | `.../ContextTab/ContextTab.test.tsx:106-107,133-136` (text warnings) |
| AC-26 | met | `client/src/app/repos/[repoId]/context/_components/AttachMenu/AttachMenu.tsx` | `.../ContextPage/ContextPage.test.tsx:167,185`; `client/src/lib/hooks/project-context.test.tsx:67`; `e2e/specs/15-project-context.flow.json:14-20` |
| AC-27 | met | `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:27`; `client/src/app/agents/[id]/_components/AgentEditor/constants.ts:13`; `client/src/app/skills/_components/SkillEditor/SkillEditor.tsx:36`; `client/src/app/skills/constants.ts:12` | `.../ContextTab/ContextTab.test.tsx:145,169`; `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.test.tsx:96`; `client/src/app/skills/_components/SkillEditor/SkillEditor.test.tsx:37`; `e2e/specs/15-project-context.flow.json:30-36` |
| AC-28 | met | `.../ContextTab/ContextTab.tsx` | `.../ContextTab/ContextTab.test.tsx:119,145` (keyboard up, down, remove, add) |
| AC-29 | met | `.../ContextTab/ContextTab.tsx` | `.../ContextTab/ContextTab.test.tsx:111-113` |
| AC-30 | met | `server/src/modules/project-context/service.ts:225-235`; `server/src/modules/project-context/repository.ts:97-116` | `server/test/project-context-routes.it.test.ts:413`; `server/test/project-context-acs.it.test.ts:251` |
| AC-31 | met | `.../ContextTab/ContextTab.tsx` | `.../ContextTab/ContextTab.test.tsx:187` |
| AC-32 | met | `server/src/modules/project-context/service.ts:213-233,305-331` | `server/test/project-context-routes.it.test.ts:293`; `server/test/project-context-acs.it.test.ts:216` |
| AC-33 | met | `server/src/modules/project-context/service.ts:152-155` | `.../ContextTab/ContextTab.test.tsx:108,157`; `server/test/project-context-routes.it.test.ts:293` |
| AC-34 | met | `server/src/vendor/shared/contracts/project-context.ts:74` (`PutContextBody`); `server/src/modules/project-context/constants.ts:10` | `server/test/project-context-discovery.test.ts:133`; `server/test/project-context-acs.it.test.ts:239`; `server/test/project-context-routes.it.test.ts:531` |
| AC-35 | met | `server/src/modules/project-context/service.ts:196-235` (no version write) | `server/test/project-context-routes.it.test.ts:449`; `server/test/project-context-acs.it.test.ts:273` |
| AC-36 | met | `server/src/modules/project-context/service.ts:131,219,264-274` | `server/test/project-context-routes.it.test.ts:249`; `server/test/project-context-acs.it.test.ts:292` |
| AC-37 | met | `server/src/db/schema/project-context.ts:17-23,41-47`; `server/src/db/migrations/0013_tough_slyde.sql:21-26` (on delete cascade) | `server/test/project-context-routes.it.test.ts:484` |
| AC-38 | met | `server/src/modules/project-context/repository.ts:40-46` (`FOR UPDATE`); `server/src/modules/project-context/service.ts:225-226` | `server/test/project-context-routes.it.test.ts:432`; `server/test/project-context-acs.it.test.ts:310` |
| AC-39 | met | No duplicate route exists (plan §1 item 6) | `server/test/project-context-routes.it.test.ts:508` |
| AC-40 | met | `server/src/modules/reviews/run-executor.ts:594-604` | `server/test/git-pinned-reads.test.ts:157`; `server/test/project-context-runs.it.test.ts:185` |
| AC-41 | met | `server/src/modules/project-context/candidates.ts:21-38`; `server/src/modules/project-context/service.ts:242-246` | `server/test/project-context-loader.test.ts:33`; `server/test/project-context-acs.it.test.ts:335` |
| AC-42 | met | `server/src/modules/project-context/service.ts:250-262` (`enabledSkillsForPrompt`) | `server/test/project-context-runs.it.test.ts:251` |
| AC-43 | met (accepted L05 limitation) | `server/src/modules/project-context/budget.ts:10-19`; `server/src/modules/reviews/run-executor.ts:576-586` (`contextLength = null`, plan §12 answer 4) | `server/test/project-context-loader.test.ts:185-194` |
| AC-44 | met | `server/src/platform/config.ts:31-32,96` | `server/test/project-context-config.test.ts:8,14` |
| AC-45 | met | `server/src/platform/config.ts:130-140,285`; `server/src/app.ts:89` | `server/test/project-context-config.test.ts:26-38`; `server/test/project-context-acs.test.ts:74` |
| AC-46 | met | `server/src/modules/project-context/budget.ts:29-42`; `server/src/modules/project-context/loader.ts:85-92` | `server/test/project-context-loader.test.ts:79` |
| AC-47 | met | `server/src/modules/project-context/loader.ts:109` | `server/test/project-context-loader.test.ts:99` |
| AC-48 | met | `server/src/modules/reviews/run-executor.ts:592-627` | `server/test/project-context-runs.it.test.ts:276`; `server/test/project-context-acs.it.test.ts:399` |
| AC-49 | met (accepted fence-variant limitation, plan §12 answer 5) | `server/src/modules/reviews/run-executor.ts:283` (texts go to the reviewer-core `specs` slot) | `server/test/project-context-injection.test.ts:37` |
| AC-50 | met | `server/src/modules/reviews/run-executor.ts:283,292` | `server/test/project-context-injection.test.ts:61`; `server/test/project-context-runs.it.test.ts:222` (3 map calls, `model_calls` 3) |
| AC-51 | met | `server/src/modules/reviews/run-executor.ts:277-279` | `server/test/experiments.it.test.ts:371` |
| AC-52 | met | `server/src/modules/reviews/run-executor.ts:642-651` | `server/test/project-context-runs.it.test.ts:308` |
| AC-53 | met | `server/src/modules/project-context/loader.ts:18-113` | `server/test/project-context-loader.test.ts:20,79` (1,000 / 300 budget), `:99`; `server/test/project-context-acs.test.ts:84` |
| AC-54 | met | `server/src/modules/project-context/loader.ts:12-16,109` | `server/test/project-context-loader.test.ts:99`; `server/test/project-context-acs.test.ts:84` |
| AC-55 | met | `server/src/modules/reviews/run-executor.ts:575-604` | `server/test/project-context-runs.it.test.ts:231-235` (spy: `budget = config.projectContext`); `server/test/project-context-acs.it.test.ts:361` |
| AC-56 | met | `server/src/modules/reviews/run-executor.ts:380-381,428,633-640,776-804`; `server/src/vendor/shared/contracts/trace.ts:128-178` | `server/test/project-context-runs.it.test.ts:185,329,354`; `server/test/project-context-acs.it.test.ts:420` |
| AC-57 | met | `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/ProjectContextSection/ProjectContextSection.tsx:45-84`; `.../TraceBody/TraceBody.tsx:98` | `.../ProjectContextSection/ProjectContextSection.test.tsx:65`; `.../TraceBody/TraceBody.test.tsx:54,62` |
| AC-58 | met | `server/src/modules/reviews/run-executor.ts:367-368,776-779`; `.../ProjectContextSection/helpers.ts` | `.../ProjectContextSection/ProjectContextSection.test.tsx:84,93`; `server/test/project-context-runs.it.test.ts:202,351`; `server/test/project-context-acs.it.test.ts:361` |
| AC-59 | met | `.../ProjectContextSection/ProjectContextSection.tsx:58-66` | `.../ProjectContextSection/ProjectContextSection.test.tsx:76,100` |
| AC-60 | met | `.../ProjectContextSection/ProjectContextSection.tsx:72` | `.../ProjectContextSection/ProjectContextSection.test.tsx:67` |
| AC-61 | met | `.../ProjectContextSection/ProjectContextSection.tsx:25` | `.../ProjectContextSection/ProjectContextSection.test.tsx:116`; `.../TraceBody/TraceBody.test.tsx:54` |
| AC-62 | met | Text is shown in a `<pre>`, never as HTML (`.../ProjectContextSection/ProjectContextSection.tsx`) | `.../ProjectContextSection/ProjectContextSection.test.tsx:84-90` (no `script` or `img` element) |

## 2. AC → task → test → PR matrix

| AC | Tasks (plan §10) | Tests | PR |
| --- | --- | --- | --- |
| 1 | A2, A5, B2, C1 | git-pinned-reads, discovery, routes.it, e2e 15 | #107, #108, #109 |
| 2 | A2, A5 | git-pinned-reads, discovery, acs | #107 |
| 3 | B2 | ContextPage, page helpers | #108 |
| 4 | A5, B2 | ContextPage, routes.it | #107, #108 |
| 5 | A5, B2 | ContextPage, routes.it | #107, #108 |
| 6 | B2 | ContextPage | #108 |
| 7 | A5, B2 | discovery, ContextPage, acs.it | #107, #108 |
| 8 | A5, B2 | discovery, acs.it, ContextPage | #107, #108 |
| 9 | A5, B2, C1 | ContextPage, e2e 15 | #107, #108, #109 |
| 10 | A5, B1, B2 | routes.it, hooks, ContextPage | #107, #108 |
| 11 | B2 | ContextPage | #108 |
| 12 | B2 | DocPreview, ContextTab | #108 |
| 13 | B2 | DocPreview (inert HTML) | #108 |
| 14 | B2 | DocPreview, DocPreview helpers | #108 |
| 15 | A5, B2 | discovery, DocPreview | #107, #108 |
| 16 | A5, B2 | routes.it, acs.it, ContextPage, e2e 15 | #107, #108, #109 |
| 17 | B2 | ContextPage | #108 |
| 18 | B2 | DocPreview | #108 |
| 19 | A2, A5 | git-pinned-reads, routes.it | #107 |
| 20 | A5 | routes.it (cross-workspace) | #107 |
| 21 | B2, C1 | nav-sections, useShellContext, e2e 15 | #108, #109 |
| 22 | A5, B2, B3, C1 | discovery, tokens, ContextPage, DocPreview, e2e 15 | #107, #108, #109 |
| 23 | B3 | ContextTab | #108 |
| 24 | A5, B3 | ContextTab, routes.it | #107, #108 |
| 25 | B3 | ContextTab | #108 |
| 26 | A5, B2, C1 | ContextPage, hooks, e2e 15 | #107, #108, #109 |
| 27 | B3, C1 | ContextTab, AgentEditor, SkillEditor, e2e 15 | #108, #109 |
| 28 | B3 | ContextTab | #108 |
| 29 | B3 | ContextTab | #108 |
| 30 | A4, A5, B1 | routes.it, acs.it | #107, #108 |
| 31 | B1, B3 | ContextTab | #108 |
| 32 | A5 | routes.it, acs.it | #107 |
| 33 | A5, B3 | routes.it, ContextTab | #107, #108 |
| 34 | A1, A5 | discovery (schema), acs.it, routes.it | #107 |
| 35 | A5 | routes.it, acs.it | #107 |
| 36 | A5 | routes.it, acs.it | #107 |
| 37 | A4, A5 | routes.it | #107 |
| 38 | A5 | routes.it, acs.it | #107 |
| 39 | A5 | routes.it (no duplicate route) | #107 |
| 40 | A2, A6 | git-pinned-reads, runs.it | #107 |
| 41 | A5, A6 | loader, acs.it | #107 |
| 42 | A6 | runs.it | #107 |
| 43 | A3, A5, A6 | loader (`effectiveTotalBudget`) | #107 |
| 44 | A3 | config | #107 |
| 45 | A3 | config, acs | #107 |
| 46 | A5 | loader | #107 |
| 47 | A5 | loader | #107 |
| 48 | A6 | runs.it, acs.it | #107 |
| 49 | A6 | injection | #107 |
| 50 | A6 | injection, runs.it | #107 |
| 51 | A6 | experiments.it | #107 |
| 52 | A6 | runs.it | #107 |
| 53 | A5 | loader (1,000 / 300), acs | #107 |
| 54 | A5 | loader, acs | #107 |
| 55 | A6 | runs.it (spy), acs.it | #107 |
| 56 | A1, A6 | runs.it, acs.it | #107 |
| 57 | B4 | ProjectContextSection, TraceBody | #108 |
| 58 | A6, B4 | runs.it, acs.it, ProjectContextSection | #107, #108 |
| 59 | A1, B4 | ProjectContextSection | #107 (contract), #108 |
| 60 | B4 | ProjectContextSection | #108 |
| 61 | B4 | ProjectContextSection, TraceBody | #108 |
| 62 | B4 | ProjectContextSection | #108 |

The plan's other deliverables are also on the tree:
- **Contracts (A1):** `server/src/vendor/shared/contracts/project-context.ts`, `server/src/vendor/shared/contracts/trace.ts:128-178`, and the client mirror at `client/src/vendor/shared/contracts/trace.ts:127-177`.
- **Migration (A4):** `server/src/db/migrations/0013_tough_slyde.sql` only creates the two tables and their indexes.
- **Module registration:** `server/src/modules/index.ts:15,44`.
- **Re-index hook removed (B1):** `useContextFiles`, `useReindexContext` and `context/reindex` no longer appear in `client/src`.
- **Docs (A7, B5, C2):** present in `server/README.md:81-100`, `client/README.md:32-67`, `server/docs/review-runs.md:61-177`, `reviewer-core/docs/prompt-assembly.md:30,51,94` and `server/src/modules/project-context/README.md`. The product boundary row "Project context / specs" is Operational (`docs/ai-context/01_PRODUCT_BOUNDARY.md:46`). The architecture overview has §7 Project context (`docs/architecture/00_ARCHITECTURE_OVERVIEW.md:267-275,498,523`). The spec says `Status: implemented`, and `specs/README.md:98` marks it implemented.
- **C3:** this report.

## 3. Out of plan (listed, not judged)

- `server/src/modules/project-context/tokens.ts` and `server/test/project-context-tokens.test.ts`: chunked token counting for long runs, with the constant at `constants.ts:24`.
- `server/src/adapters/git/errors.ts`: `GitPathNotFoundError`, the typed error the plan describes, put in its own new file.
- `server/test/project-context-acs.test.ts` and `server/test/project-context-acs.it.test.ts`: extra AC-focused tests that §7 does not list.
- `DocPreview` sits at `client/src/components/project-context/DocPreview/` (with `helpers.ts` and `helpers.test.ts`), not at the plan's `client/src/app/repos/[repoId]/context/_components/DocPreview/`. Also new: `client/src/components/project-context/helpers.ts` and `client/src/app/repos/[repoId]/context/_components/usePopover.ts`.
- The e2e fixture clone is built by a new `scripts/e2e-fixture-clone.sh` from `e2e/fixtures/project-context/`. `scripts/e2e.sh:150-156` calls it. The plan had the fixture built inside `scripts/e2e.sh`. Also changed: `e2e/AGENTS.md` (Flow 15 gotcha) and `e2e/docs/seed-and-flows.md`.
- Flow 15 does more than the plan's journey. It checks that the popovers are visible in the browser, removes the attachment again, and reloads.
- Behaviour no AC specifies:
  - Previewing a listed file that is not attachable returns 422 `not_attachable` (`server/src/modules/project-context/service.ts:113-118`).
  - Saving to a repository whose clone cannot be read returns 422 `clone_unavailable` (`service.ts:313-315`).

## 4. Verdict

**PASS:** 62 of 62 SPEC-06 ACs are met on the merged tree at `3315b5f`, with 0 partial and 0 missing.

Two known limitations were approved in SPEC-06 Edge cases and plan §12. They are not gaps against the ACs as written:
- AC-43: the review path passes `contextLength = null`, so the configured total applies. The formula is covered only by a unit test.
- AC-49: only the exact `</untrusted>` closing tag is escaped.

## 5. Caveats closed by the orchestrator

The verifier listed four caveats. Three are closed; the fourth stays open by design:

1. **No suite was run in the verifier pass.** CI ran on `3315b5f` itself, and all six workflows passed: reviewer-core, agent-instructions, server unit, client, server integration, e2e web. `git diff 00b85f6 3315b5f` is empty: the merge commit has the same tree as PR #109's last green head.
2. **PR numbers came from the plan's boundaries.** They match git history: #107 → `27c3efe`, #108 → `c18e189`, #109 → `3315b5f`.
3. **The SPEC-06 changelog line for 6c had no PR number.** Fixed in the Step 7 evidence PR: it now names #109 and this report.
4. **The two accepted limitations** (AC-43, AC-49) stay open by design, as recorded above.

The live paid run that shows inclusion, tokens and provenance in a real trace is in [L05-lab-evidence.md](L05-lab-evidence.md).
