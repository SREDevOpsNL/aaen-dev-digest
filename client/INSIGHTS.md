# Engineering Insights

## What Works

- **2026-09-28** — Run-scoped severity filters derive counts from already loaded findings and update only client state. Evidence: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/helpers.ts:5`.

- **2026-09-30** — A visually truncated finding preview can still expose the
full rationale through a title attribute. Keep the PR-list popup description
bounded in the response and render it without a full-text tooltip; the stored
finding rationale remains unchanged. Evidence:
client/src/app/repos/[repoId]/pulls/_components/PRRow/PRRow.tsx:93,
client/src/app/repos/[repoId]/pulls/_components/PRRow/PRRow.test.tsx:81.

## What Doesn't Work

- **2026-10-02** — Deriving L01 acceptance only from the decks and a
paraphrased rubric missed the Timeline half of the findings preview. The
decks say just "severity filter"; the detail lives in the lab design bundle
(`Lesson 01/Lab 01/DevDigest Design (standalone).html`), whose
`prdetail_runs.jsx` gives each Timeline run tile colored severity counts with
a `FindingsTooltip`, and whose `screen_dashboard.jsx` reuses that tooltip in
the PR list. Unpack the bundle's `__bundler/manifest` (base64, gzip) and read
the screen source before calling a UI requirement complete. Evidence:
client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/RunHistory.tsx:217.

- **2026-10-19** — Homework 2 criterion 32 (an agent card shows its
  linked-skill count) passed the static audit and its unit test but failed in
  the browser. `AgentCard` renders the count only when given the optional
  `skillCount` prop. `AgentCard.test.tsx` passes that prop itself, while
  neither real call site passes it, and `GET /agents` returns no count. A
  component test that supplies an optional prop proves only the component. For
  an optional prop, check that a real call site provides it, or assert on the
  page. Evidence:
  `client/src/app/agents/_components/AgentsListView/AgentsListView.tsx:86`,
  `client/src/app/agents/[id]/page.tsx:83`,
  `client/src/app/agents/_components/AgentCard/AgentCard.tsx` (`skillCount`),
  `docs/plans/HW2-walkthrough-log.md` (row 32).

## Codebase Patterns & Tool / Library Notes

- **2026-10-02** — Correction to the 2026-09-30 title-attribute entry: the
PR-list preview now renders through the shared FindingsPreview, which the
Timeline also uses; the evidence moved from PRRow.tsx to
client/src/app/repos/[repoId]/pulls/_components/FindingsPreview/FindingsPreview.tsx:95
and FindingsPreview.test.tsx:60.

- **2026-12-25** — L05 PR 6b: the plan placed `DocPreview` under one route's
  `_components` (plan §5 B2) while also naming a shared consumer (B3, the
  agent and skill Context tabs). The build followed the file assignment and
  produced the client's first `components/` → `app/**/_components` import,
  which the architecture review caught and fix round 1 moved to
  `components/project-context/DocPreview/`. A component with consumers on more
  than one route belongs in `components/<area>/` from the plan onward. In the
  same build, editor tests that pass `tab="context"` did not prove the page
  accepts `?tab=context`, because the allow-list lived in `page.tsx`
  (extends the 2026-10-19 optional-prop entry); deriving `VALID_TABS` from the
  editor's `TABS` and adding page tests closed it. Evidence:
  `docs/plans/L05-project-context-plan.md` (§5 B2/B3),
  `client/src/app/agents/[id]/page.tsx` (`VALID_TABS`),
  `client/src/app/agents/[id]/page.test.tsx`.

## Decisions

## Recurring Errors & Fixes
- **2026-09-28** — L01 requires both clickable run-scoped severity count buttons and a separate Critical/Warning/Suggestion filter row. Keep both controls on the same severity state and toggle handler. Evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx:75 (FindingsPanel), e2e/specs/04-pr-findings.flow.json:17.

- **2026-10-02** — The PR-list container clips absolutely positioned children,
so the first PR-list findings popup showed only a thin strip under the row in a
real browser while every jsdom test passed. Anchor row popovers with
`position: fixed` from the trigger's bounding rect, close them on scroll, and
check popovers in a browser, not only in component tests. Evidence:
client/src/app/repos/[repoId]/pulls/_components/FindingsPreview/helpers.ts:17,
client/src/app/repos/[repoId]/pulls/styles.ts:94.

- **2026-10-19** — Extends the 2026-10-02 popover entry above: "close them on
scroll" through a capture-phase `window` scroll listener also closed the
FindingsPreview whenever its own findings list scrolled, by mouse wheel or by
dragging its scrollbar. `scroll` does not bubble, but capture listeners on
`window` still hear it from every element. A headless-Chrome trace showed
`wheel` and then `scroll` on the list span with no `mouseleave`, and the card
closed. The fix ignores scroll events whose target is inside the card. Its
keyboard twin: Chrome makes a scroller with no focusable children a Tab stop, so
Tab from the counts moved focus into the list. `onBlur={hide}` (with
`relatedTarget` = the list) unmounted it mid-move, and focus fell to `<body>`.
Blur now closes only when `relatedTarget` is outside the trigger. Adding
`overscroll-behavior: contain` was tried and removed: a `position: fixed` card
chains its scroll to the viewport, which never scrolls in this shell, because
`<main>` does. Evidence:
client/src/app/repos/[repoId]/pulls/_components/FindingsPreview/FindingsPreview.tsx:49
(`onScroll`), FindingsPreview.tsx:78 (`onBlur`),
FindingsPreview.test.tsx:90, e2e/specs/07a-findings-preview-scroll.flow.json:33.


- **2026-12-22** — The PR list's `1fr` title track collapsed when seven fixed
  tracks consumed a narrow viewport, and its ellipsis hid nearly every fixture
  title; the 250px Run Review menu also squeezed agent names beside long model
  IDs. Keep a minimum title width with wrapping, allow table scrolling, and
  give the menu separate wrapping lines for name and model. Verify these in a
  real browser at the target recording size as well as a narrower viewport.
  Evidence: `client/src/app/repos/[repoId]/pulls/constants.ts:27` (`GRID`),
  `client/src/app/repos/[repoId]/pulls/styles.ts:6` (`row`),
  `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.module.css:8` (`menu`).

- **2026-12-25** — Extends the 2026-10-02 popover entry: L05 PR 6b's "Attach
  to…" panel passed every jsdom test but opened under the sidebar in a real
  browser. Each Project Context row is a `flex-wrap` row; at the default
  1280x577 viewport the row wrapped and the popover triggers moved to the left
  of a second line, while both panels are anchored `right: 0` (280 px wide), so
  the panel spanned x 109–389 against a sidebar ending at 264. E2e flow 15
  found it with an `elementFromPoint` check at the panel's corners and centre
  (3 of 5 points hit other elements). The fix keeps both triggers in one
  non-wrapping `marginLeft: auto` group, so they stay at the row's right edge.
  A popover anchored to its trigger's edge needs the trigger's position to be
  guaranteed by the layout, and only a browser check proves it. Evidence:
  `client/src/app/repos/[repoId]/context/_components/ContextPage/styles.ts`
  (`actions`), `AttachMenu/AttachMenu.tsx` (`panel`),
  `e2e/specs/15-project-context.flow.json` ("the whole menu panel is visible,
  not clipped").

## Session Notes

## Open Questions
