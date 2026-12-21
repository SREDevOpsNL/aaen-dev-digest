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
