# Learnings — client

UI-specific guidance maintained by
[`engineering-insights`](../.claude/skills/engineering-insights/SKILL.md). Apply
it unless current source contradicts it; then trust the source and add a dated
correction. Genuinely cross-package findings belong in
[`../LEARNINGS.md`](../LEARNINGS.md).

---

## What Works

## What Doesn't Work

- **2026-09-17** — The Settings field `polling_interval_min` does not control the
  PR-list refetch. It exists in the platform contract and the seed, but the hook
  hard-codes a 60-second interval, so changing the setting appears to do nothing.
  Wire the setting through before treating it as functional. Evidence:
  `client/src/lib/hooks/core.ts:109` (`usePulls`),
  `client/src/vendor/shared/contracts/platform.ts:88` (`SettingsKnown`),
  `server/src/db/seed.ts:61` (`seed`)

## Codebase Patterns & Tool / Library Notes

- **2026-10-17** — The vendored `FormField` renders its `label` as a sibling of
  the control, with no `htmlFor`, and the vendored `TextInput`/`Textarea` accept
  no `id` or `aria-*` props. A field built with them has **no accessible name**,
  so `getByRole("textbox", { name })` cannot find it. Without editing
  `vendor/ui`, wrap the control in its own `<label>` holding a visually hidden
  copy of the label text, and keep `FormField` for the visible label and hint.
  Evidence: `client/src/vendor/ui/kit/FormField.tsx`,
  `client/src/app/skills/_components/SkillsRail/_components/CreateSkillModal.tsx`
  (body field), `client/src/app/skills/page.test.tsx` (selects it by name).

- **2026-12-21** — `queryByRole("link")` returning `null` does not prove that
  a component chose its non-link branch. An `<a>` with no `href` has no
  `link` role, so a mutation that always renders the anchor (`href={null}`)
  still passes a "renders as text, not a link" test. When the branch matters,
  also assert on the element, e.g. `getByText(label).tagName` or
  `closest("a")`. Evidence:
  `docs/plans/L03-agent-workflow/run-3/logs/mutation-ui-7-evidence-always-link.log`
  (7 of 7 pass under that mutation),
  `client/src/app/repos/[repoId]/conventions/_components/ConventionCard/ConventionCard.test.tsx`
  ("renders evidence as a link only when evidenceHref is given").

- **2026-12-25** — Rendering untrusted Markdown with `react-markdown` 9 and
  `remark-gfm`, no `rehype-raw`: raw HTML already becomes text nodes, so no
  extra rehype step is needed (block HTML lands as a bare text node, so assert
  it with `toHaveTextContent`, not `getByText`). Keep `defaultUrlTransform`
  even with a custom `a` allow-list: with an identity `urlTransform`,
  `java&#9;script:` reaches the `a` with the tab percent-encoded and passes as a
  relative path, which `defaultUrlTransform` makes inert. Three more traps:
  - an allow-listed scheme does not make a link absolute: `http:/settings` and
    `http:agents` resolve against the studio's own origin when the page scheme
    matches, so return `new URL(value).href`, never the raw string;
  - footnote ids use the fixed `user-content-` prefix, so two previews on one
    page share ids; give each its own `remarkRehypeOptions.clobberPrefix`
    (from `useId`) and keep in-page only fragments with that prefix. The
    `footnote-label` heading id stays unprefixed;
  - spreading the remaining `a` props also passes the link `title`, a
    spoofable tooltip; delete it.
  Evidence: `client/src/components/project-context/DocPreview/DocPreview.tsx`,
  `DocPreview/helpers.ts` (`resolveDocHref`), `DocPreview/helpers.test.ts`;
  `node -e 'new URL("http:/settings","http://localhost:3000/x").href'` →
  `http://localhost:3000/settings`.

- **2026-12-25** — `lib/providers.tsx` registers a `MutationCache` whose
  `onError` toasts every failed mutation, so a component that also toasts in
  its own `onError` shows two; a test needs the real `Providers` to see it.
  For optimistic lists, render `mutation.variables` while `isPending` instead of
  copying server state into `useState`: the list reverts by itself on error.
  Evidence: `client/src/lib/providers.tsx:41`,
  `client/src/components/project-context/ContextTab/ContextTab.tsx`
  (optimistic list) versus `SkillsTab.tsx` (`useState` copy).

- **2026-12-25** — `NAV` has three consumers: the vendored `Sidebar`,
  `useShellCommands.ts` (command palette "Go to") and `useGlobalShortcuts.ts`.
  The app-supplied `Link` wrapper in `useShellContext.ts`, which hides Project
  Context when no repository is in context, affects the sidebar only; the
  palette still offers "Go to Project Context" to `/repos/_/context`, as it
  already does for Pulls and Conventions. A hide rule must be applied per
  consumer. Evidence: `client/src/components/app-shell/hooks/useShellContext.ts`
  (`ShellLink`), `useShellCommands.ts:21-28`.

- **2026-12-26** — In TanStack Query v5, neither "resolved" nor `isError` means
  what it seems to. `refetchQueries(…, { throwOnError: true })` resolves at once
  for a paused (offline) query, with the old data still there: check
  `fetchStatus` afterwards. A failed refetch sets `isError` while the data is
  kept, so `isError || !data` throws away a loaded page: test `!data`. Evidence:
  `reloadSnapshot` in `client/src/lib/hooks/brief.ts`,
  `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`,
  `client/node_modules/@tanstack/query-core/src/queryClient.ts` (`refetchQueries`).

- **2026-12-28** — `GET /pulls/:id` replaces the stored files, while the blast
  route only reads them. When a cached PR is opened again after its head moved,
  both requests run at once, and the blast answer is `stale_pr_files` although
  the refresh ends a moment later. A query that depends on what another request
  refreshes needs the head SHA in its key; invalidating by the shorter prefix
  still works. Evidence: `usePrBlast` in `client/src/lib/hooks/brief.ts` and
  "asks again when a detail refresh brings another commit" in
  `BlastRadiusCard.test.tsx`.

## Decisions

## Recurring Errors & Fixes

- **2026-09-28** — L01 requires both clickable run-scoped severity count buttons
  and a separate Critical/Warning/Suggestion filter row. Disabling the count
  buttons in `546e76d` made Flow 04's `1 WARNING` click a no-op while the
  separate filter still worked. Keep both controls on the same severity state
  and toggle handler, and test their synchronized pressed states. Evidence:
  `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx:75`
  (`FindingsPanel`), `e2e/specs/04-pr-findings.flow.json:17`.

- **2026-10-19** — A popover that closes on page scroll or blur must ignore
  scroll events and focus moves that stay inside it, or a scrollable popover
  closes as soon as it is scrolled, Tabbed into, or its scrollbar is dragged.
  Full finding: [`INSIGHTS.md`](INSIGHTS.md#recurring-errors--fixes)
  (2026-10-19). Evidence:
  `client/src/app/repos/[repoId]/pulls/_components/FindingsPreview/FindingsPreview.tsx:49`
  (`onScroll`).

## Session Notes

## Open Questions
