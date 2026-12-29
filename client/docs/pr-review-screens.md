# PR review screens

What the PR list and the PR detail page show, which component owns each part,
and where its data comes from. Server-side rules are in
[`../../server/docs/`](../../server/docs/README.md); the shared popover is in
[findings-preview.md](findings-preview.md).

## PR list: `/repos/[repoId]/pulls`

[`pulls/page.tsx`](../src/app/repos/[repoId]/pulls/page.tsx) loads every PR of
the repository once with `usePulls` (`GET /repos/:id/pulls`, refetched every
60s), then filters and sorts in the browser:

- **Status tabs:** All, Needs review, Reviewed, Stale. The tab is kept in
  `?status=` and defaults to `needs_review`.
- **Search:** matches the title or the PR number.
- **Sort:** newest or oldest, by `updated_at`.
- **Refresh:** `useRefreshRepo` (`POST /repos/:id/refresh`) re-fetches the
  clone and invalidates the list. The refetch that follows syncs the PRs from
  GitHub.
- **Summary:** "N open · M need review".
- **Auto-review pill:** display-only (`AutoTriggerStatus on={false}`). The
  starter has no automatic review trigger.

Each row is a `PRRow`
([`pulls/_components/PRRow/`](../src/app/repos/[repoId]/pulls/_components/PRRow/PRRow.tsx));
clicking it opens the PR:

| Column | Source |
| --- | --- |
| Pull request | Title and `#number`. |
| Author | GitHub login with an avatar. |
| Size | S below 100 changed lines, M below 400, otherwise L (`sizeOf`, `pulls/constants.ts`). |
| Score | Ring for `score`, the newest successful review; `—` when never reviewed. |
| Cost | Empty when `has_successful_review` is false. Otherwise `formatUsdCost(cost_usd)`, which shows `—` when the cost is unknown. |
| Findings | `FindingsPreview` with `scope="latestAgentRuns"`: counts and previews from **each agent's latest successful run**, each finding labelled with its agent. `—` when there are none. |
| Status | Derived review status badge. |
| Updated | Relative time. |

## PR detail: `/repos/[repoId]/pulls/[number]`

[`pulls/[number]/page.tsx`](../src/app/repos/[repoId]/pulls/[number]/page.tsx)
keeps its state in the URL: `?tab=overview | findings | diff`,
`?trace=<runId>` for the drawer, and `file`, `line` and `commit` for a
[place in Files changed](#opening-a-file-from-the-brief).

- **Header** (`PrDetailHeader`): title, author, branches, `+/-`, status, and
  "View on GitHub".
  - **`RunReviewDropdown`** starts `POST /pulls/:id/review` for one agent or
    for all enabled agents, then switches to Agent runs.
- **Overview** (`OverviewTab`): the [PR Brief block](#overview-pr-brief), the
  L03 `IntentCard`, the Blast Radius card and the PR description.
- **Files changed** (`DiffTab`): the patch viewer. It shows GitHub
  review-comment threads, plus a composer while the PR is open, and opens the
  place the address names.
- **Agent runs** (`FindingsTab`), from top to bottom:
  1. **Live review** (`RunStatus`): SSE logs for runs still `running`
     (`usePrActiveRuns` plus `useRunEvents`), with Cancel and Open trace.
  2. **Lethal Trifecta banner:** shown when any finding has
     `kind = 'lethal_trifecta'`.
  3. **Timeline** (`RunHistory`): every run (`usePrRuns`) interleaved with the
     PR's commits, newest first.
     - **Badge:** the run's outcome, derived deterministically
       (`outcomeOf`). In order:
       - `running`, `error`, or `cancelled` from the status;
       - otherwise `rejected` when it has blockers;
       - `reviewed` when it has findings;
       - `approved` when it has none.
     - **Tile contents:** the score ring, the agent name (click to jump to its
       Review run), and per-severity counts with a `FindingsPreview` in run
       scope. Also the blocker count, cost and time, Open trace, and Delete.
  4. **Review runs** (`ReviewRunAccordion`): one accordion per persisted review
     (`usePrReviews`), newest first, with the first one open.
     - **Header:** verdict, finding and blocker counts, cost, and timestamp.
     - **Body:** the `VerdictBanner` summary and that run's `FindingsPanel`.
- **Run trace drawer** (`RunTraceDrawer`, opened by `?trace=`):
  - configuration;
  - stats (duration, tokens, findings, cost);
  - the run's persisted findings;
  - prompt assembly, with the Skills token count (the intent a run used is
    stored in its trace but not shown in the drawer);
  - tool calls, raw output, and the full log.

## Overview: PR Brief

What the server does is in
[server PR Brief](../../server/docs/pr-brief.md). Top to bottom:

| Part | Component | Shows |
| --- | --- | --- |
| Banner | `PrBrief/BriefBanner` | Generate or Regenerate; the summary, model, time, duration, tokens and cost ("cost unknown" when `null`); stale reasons; the demo mark; the newest review's verdict and score, labelled (`LatestReview`); inputs used or missing, documents sent, cuts and removals (`BriefNotes`). |
| Left column | `IntentCard`, then `PrBrief/RiskAreas` | The cached intent (`usePrIntent`; derived on first open when none exists, with Recompute), then each risk with severity and files. |
| Right column | `BlastRadiusCard` | Counts and changed symbols with callers from `GET /pulls/:id/blast-radius`; missing or partial data is said with its reason. Asked again when the commit on screen changes. |
| Full width | `PrBrief/ReviewFocus` | The places to read first, as `file:line` buttons. |
| Last | `OverviewTab` | The PR description. |

The two columns stack on a narrow screen. Risk areas and Review focus appear
only with a stored brief. While the first brief is generated, placeholders stand
in for them and for the summary (`PrBrief/BriefSkeleton`).

- **Hooks** (`src/lib/hooks/brief.ts`): `usePrBrief`, `useGenerateBrief`,
  `useBriefGenerating`, `usePrBlast`. Only a click starts a generation.
- The button is disabled while a generation runs, and while an intent request
  started from this page runs (`useIntentRunning`).
- A failure shows the client's own message for the error code, a retry, and the
  previous brief. Model text is rendered as plain text.
- **A replaced snapshot:** when a generation reports that the stored files
  changed, the page reloads the PR detail first, then the brief, blast and
  intent (`reloadSnapshot`).

## Opening a file from the brief

`src/lib/diff-target.ts` reads and builds `?tab=diff&file=&line=&commit=`. A
focus item pushes all of them, so Back returns to Overview; a risk's file has
only `file`. Changing tabs by hand removes them.

Every activation first reads the brief view and, if its `snapshot_sha` is not
the loaded head SHA, reloads the PR detail before opening
(`useOpenDiffTarget`). If that reload fails, nothing opens.

| Case | Result |
| --- | --- |
| Valid line | The file opens whatever its size, is outlined, and the line is highlighted and scrolled to the middle. |
| Risk's file, in the diff | The file opens with its header scrolled into view. |
| Risk's file, not in the diff | "File not in this PR's diff"; the page stays on Overview. |
| Opened link whose file is not in the diff | The same notice at the top of Files changed. |
| Line no longer in the diff | The file header, with a notice. |
| `commit` differs from the shown head, line still found | The line, with a notice that the link is for an older commit. |

The values come from the address, so they are untrusted: file and line are only
matched against the shown diff, and `commit` is only compared, never shown or
sent. Row numbering and the row finder are shared with the server
(`@devdigest/shared`, `contracts/diff-lines.ts`); a
`\ No newline at end of file` row has no number.

## Findings panel and cards

`FindingsPanel` ([`[number]/_components/FindingsPanel/`](../src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx))
works only on the findings already loaded for its run. Filtering never sends a
request or calls a model.

- **One severity state, two controls.** The clickable Critical, Warning, and
  Suggestion count buttons and the separate filter row share it. Clicking the
  active severity again clears it.
- **Hide low confidence:** hides findings below 0.65
  (`LOW_CONFIDENCE_THRESHOLD`).
- **Order:** findings sort by severity (`visibleFindings`, `helpers.ts`).
- **Cards** (`FindingCard`):
  - severity, title, category, and confidence;
  - `file:line`, linking to the file at the PR head on GitHub;
  - rationale and suggestion;
  - **Accept** and **Dismiss** (`useFindingAction`, `POST
    /findings/:id/accept|dismiss`). These record local state only; nothing is
    posted to GitHub.

The acceptance criteria for the filter live in
[`../specs/01-severity-finding-filter.md`](../specs/01-severity-finding-filter.md).

## Tests

Most component folders above have their own `*.test.tsx` (including
`IntentCard`, `PrBrief`, `BlastRadiusCard`, `OverviewTab` and `DiffTab`), and
`page.test.tsx` covers opening a place through the real page. `FilterBar`,
`FindingsTab`, and `PrDetailHeader` do not yet. The
seeded browser journeys are e2e flows:

- `04`: Review runs and the severity filter.
- `05`: Files changed.
- `07a`: the Timeline findings preview.
- `16`: the demo PR Brief and opening a Review focus line.
