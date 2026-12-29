# Learnings — e2e

Browser-suite guidance maintained by
[`engineering-insights`](../.claude/skills/engineering-insights/SKILL.md). Apply
it unless current source contradicts it; then trust the source and add a dated
correction. `scripts/e2e.sh` belongs here; CI and other
cross-package findings belong in [`../LEARNINGS.md`](../LEARNINGS.md).

---

## What Works

## What Doesn't Work

- **2026-09-17** — Plain `npm test` against a dev DB fails the flows that enter at
  `{BASE}/`: they follow the home redirect to the *first* repo and assume the
  seeded demo repo is the only one. Four of the seven flows do this. Use
  `npm run e2e:hermetic`, which seeds an isolated stack instead. Evidence:
  `e2e/specs/01-app-boot.flow.json`,
  `e2e/specs/02-repo-pulls-detail.flow.json`,
  `e2e/specs/04-pr-findings.flow.json`,
  `e2e/specs/05-pr-diff.flow.json`

- **2026-10-19** — In a fresh worktree, `npm run e2e:hermetic` boots the whole
  stack (Postgres, migrations, seed, API and web, about a minute) and only then
  fails with `sh: 1: tsx: not found`, exit 127, because `scripts/e2e.sh`
  installs dependencies only for `server` and `client`, never for `e2e/`. Run
  `npm ci` in `e2e/` first. Evidence: `scripts/e2e.sh:150-151`
  (`install_if_needed`); the run passed 13/13 after `npm ci`.

- **2026-10-20** — A `scripts/e2e.sh --serve` stack started as an agent's
  background task lives only as long as that agent session. When the session
  ended, the harness stopped the task, the script's exit trap removed the
  ephemeral Postgres container, and the walkthrough stack's database went with
  it (API unreachable, container gone, no change by the next session). Only
  `~/.devdigest/hw2-experiments/<stack-id>/` survives. Record evidence before a
  session ends. A stack whose data must outlive the session, such as the Gate 4
  stack whose trace row 19 reuses, should run in the operator's own terminal.
  Evidence: the session-end notice "Background shell command didn't finish
  before the previous session ended"; `docker ps` no longer listed
  `devdigest-hw2f-d5b65f48`; `scripts/e2e.sh` (`cleanup` trap,
  `docker rm -f`).

- **2026-12-25** — `scripts/e2e.sh` isolates the database, the ports and (since
  L05 PR 6c) the clone directory, but not credentials. The API still reads
  `server/.env`, `~/.devdigest/secrets.json` and the shell environment, so
  ordinary page loads call GitHub with the operator's token (the PR list
  backfill in `server/src/modules/pulls/routes.ts`), and the agent editor's
  Config tab lists models from the LLM providers with the operator's keys. No
  model is called. `HttpError: Bad credentials` in the hermetic API log means a
  stale operator token, not a flow defect. Evidence: 96 such lines in one
  16/16 run on 2026-12-25; `server/src/adapters/secrets/local.ts:36-41` (stored
  value, then env); `GET /providers/:id/models` (`server/src/modules/agents/routes.ts`).

## Codebase Patterns & Tool / Library Notes

- **2026-10-17** — `agent-browser drag <src> <tgt>` cannot exercise native
  HTML5 drag-and-drop in headless Chromium: it reported success, but no
  `dragover`/`drop` reached the page and no save request followed. It sends
  plain mouse events; Chromium starts an HTML5 drag only through the CDP drag
  API (`Input.dispatchDragEvent`), which this binary does not use. To check
  `draggable` handlers in a real browser, dispatch them with `eval`: a
  `dragstart` `DragEvent` carrying a real `new DataTransfer()` on the source,
  then `dragover` and `drop` on the target, and assert both were
  `defaultPrevented`. That proved the Agent Skills reorder (save request, order
  kept after reload). It is not a pointer drag, so keep an OS-level drag on the
  manual checklist. Evidence: PR #19 description (temporary flow on the
  hermetic stack, not committed);
  `client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab.tsx`.

- **2026-10-17** — The seed creates no `agent_runs` and no `run_traces`: PR
  #482's seeded review and findings have no run behind them. Run-trace UI (the
  Prompt assembly blocks, Skills token count) therefore cannot be asserted from
  seeded data in a read-only flow. Cover it with component tests and a MockLLM
  server test, or seed a run deliberately, which also adds it to the PR
  timeline that flows 02 and 04 read. Evidence: `server/src/db/seed.ts`
  (PR #482 block: `reviews` and `findings` inserts only).

- **2026-10-19** — agent-browser 0.27.0 cannot express three things a pointer
  flow tends to need. `mouse wheel` always fires at (0,0), whatever `mouse move`
  set; a page log showed `wheel` on the sidebar `ASIDE` at `0,0`. `scroll
  --selector` calls `element.scrollBy`, which fires a real `scroll` event but no
  `wheel`. `network route --body` intercepted neither same-origin nor
  cross-origin `fetch`: `/health` still returned the real body. What works: an
  `eval` that replaces `window.fetch` after the first `open`. The app's soft
  navigation keeps it, and the next flow's `open` drops it. A real scrollbar
  drag needs static `mouse` coordinates, so pin the geometry first and add a
  `wait --fn` precondition that `elementFromPoint` hits the scroller's
  scrollbar. The studio scrolls `<main>`, not the window, and the PR header is
  sticky (432px tall at a 760px viewport), so it covers content scrolled to the
  top of `<main>`. Evidence: `e2e/specs/07a-findings-preview-scroll.flow.json:9`
  (fetch stub), `e2e/specs/07a-findings-preview-scroll.flow.json:28` (scrollbar
  drag).

- **2026-10-23** — `next dev -p <port>` without `-H` listens on every
  interface (`*:<port>` in `ss`, dual-stack). An HW2 `--serve` stack therefore
  exposed its UI even where the API was meant to be local, and the UI's
  server side calls the API. With `-H 127.0.0.1`, the whole `next dev` process
  tree held exactly one listener, `127.0.0.1:<port>`. A request to the host's
  non-loopback address was refused, and `localhost` still answered: here
  `/etc/hosts` maps `localhost` to 127.0.0.1 only.

  Check a bind by reading the kernel's sockets (`ss -Hltn`, `/proc/net/tcp*`),
  not by the URL a client uses. Evidence: `scripts/e2e.sh`
  (`WEB_HOST_ARGS`, `assert_loopback_listeners`),
  `server/test/experiment-loopback.test.ts`; a probe of `next dev -H 127.0.0.1`
  on port 3298 (2026-10-22).

- **2026-12-25** — Four facts for a flow that needs a git clone (flow 15,
  L05 PR 6c):
  - **CI does not run `scripts/e2e.sh`.** `.github/workflows/e2e-web.yml` boots
    its own stack, so a precondition added only to the script passes locally
    and fails in CI. Put it in a helper both call
    (`scripts/e2e-fixture-clone.sh`) and add the helper to the workflow's path
    filters. In CI, export the directory through `$GITHUB_ENV`: the `runner`
    context (`runner.temp`) is not allowed in workflow- or job-level `env:`.
  - **A fixture commit can be made byte-identical on every machine.** You need
    fixed author and committer identity and dates, `GIT_CONFIG_GLOBAL=/dev/null`,
    `GIT_CONFIG_NOSYSTEM=1`, `GIT_ATTR_NOSYSTEM=1`, `init --template=`, and
    `-c core.hooksPath=/dev/null -c core.excludesFile=/dev/null
    -c core.attributesFile=/dev/null`. Git still reads the XDG excludes and
    attributes files and the init template without a global config. The flow
    can then assert the short SHA (`422b331`) and exact token counts.
  - **Project Context finds a clone at `<DEVDIGEST_CLONE_DIR>/<owner>/<name>`
    and ignores `repos.clone_path`.** The seed leaves that column null, so
    repo-intel and `/workspace` still treat the repo as not cloned, and flows
    01–14 are unchanged. Keep the fixture free of conventions'
    `CONFIG_SAMPLE_PATHS`, or a Run Scan on the hermetic stack would reach the
    model.
  - **agent-browser quirks.** `find role link click --name "Project Context"`
    fails on 0.27.0 with "Element not found", although its own `snapshot -i`
    lists the link and 0.45.1 finds it; `find text` works on both. A failed
    `assert.stdoutIncludes` saves no screenshot: `run.ts` takes one only when
    a command exits non-zero.

  Evidence: `scripts/e2e-fixture-clone.sh`, `scripts/e2e.sh` (the `SERVE -eq 0`
  block), `.github/workflows/e2e-web.yml` ("Build the fixture clone"),
  `e2e/specs/15-project-context.flow.json`; two fresh builds gave the same SHA;
  16/16 on agent-browser 0.45.1 and 0.27.0.

- **2026-12-25** — No option of `scripts/e2e.sh` tests the production build.
  `SERVE` is set inside the script (`0`, or `1` with `--serve`), so passing
  `SERVE=0` from outside changes nothing, and both modes start `next dev`. Only CI
  runs `pnpm build` and `pnpm start`. This corrects item 5 of
  `docs/retros/2026-12-25-l05-project-context-build.md`, which proposes `SERVE=0`
  for that purpose. Evidence: `scripts/e2e.sh:35,235`,
  `.github/workflows/e2e-web.yml:132-133`.

- **2026-12-26** — Correction to the 2026-12-25 entry on production builds:
  `E2E_WEB_PRODUCTION=1 npm run e2e:hermetic` now runs the flows on `next build`
  and `next start`. `server/test/experiment-loopback.test.ts` pins the `next dev`
  line of `scripts/e2e.sh` word for word, so run the server unit tests after any
  edit of that script.

- **2026-12-26** — To prove that a page sent no request, use
  `agent-browser network requests`; it survives reload and Back.
  - `addinitscript` is in the README of 0.27.0, but both 0.27.0 and 0.45.1 answer
    "Unknown command".
  - `--method POST,PUT` matches nothing and prints "No requests captured", so an
    absence check would pass wrongly: ask for one method at a time.
  - Only about half of a burst of 1,500 requests was kept. Clear the log before
    each segment and require a request that must be there.

  Evidence: `e2e/specs/16-pr-brief.flow.json`.

- **2026-12-26** — To run the hermetic flows without your GitHub token and model
  keys, give the script an empty `HOME` that only links `~/.agent-browser`, and
  unset the key variables. Do not block the network instead: refused sockets are
  retried, pages never settle, and 16 of 17 flows failed for that reason alone.

## Decisions

## Recurring Errors & Fixes

- **2026-10-14** — `agent-browser wait --text` matches the rendered text after
  CSS `text-transform`, case-sensitively: `wait --text "Author claims"` never
  matches a heading styled `uppercase` (only "AUTHOR CLAIMS" does).
  `SectionLabel` and `SeverityBadge` in `@devdigest/ui` uppercase their text. A
  substring wait can also pass on transient text — "PR intent" matched the
  card's loading line "Deriving PR intent…", not its uppercased label. Assert
  on unstyled content that only appears once data has loaded. Evidence: a local
  probe page (lowercase query: no match; uppercase: match), and
  `e2e/specs/10-pr-intent.flow.json`.

- **2026-10-19** — agent-browser 0.27.0 can report success without doing
  anything:
  - `click @ref` on a button below the viewport printed `✓ Done` but fired no
    handler: a Save button at y = 799 in a 577 px viewport sent no request. It
    worked after `scrollIntoView`.
  - `fill <sel> ""` emptied the input without updating React state, so a list
    filter stayed applied. Clearing with key presses worked.

  Scroll the target into view before clicking, clear with keys, and check the
  effect (a request, a DB row or the rendered state), not the exit code.
  Evidence: `docs/plans/HW2-walkthrough-log.md` (Observations); a `fetch`
  wrapper recorded no request until the button was scrolled into view.

- **2026-10-20** — `set viewport` persists across flows, because the runner
  shares one agent-browser session. Flow `07a` pinned 760x1200 for its
  scrollbar drag and passed 8/8 on the L01 branch, where it ran last. After
  merging into `main`, flow `11-skills-lab` ran after it at 760px: the skill
  detail was too narrow, its Versioning tab was clipped, and
  `wait --text "Version history"` timed out (14/15). No command resets the
  viewport, so a flow that changes it must end by restoring the session default:
  1280x577 inner, in a 1280x720 window. When adding a flow, run the **whole**
  suite, not just the new flow; a state leak only fails a later flow. Evidence:
  `e2e/specs/07a-findings-preview-scroll.flow.json` (last step),
  `e2e/test-results/11-skills-lab-fail.png` from the failing run (not
  committed).

- **2026-12-20** — Extension of the 2026-10-20 viewport entry above: restoring
  the viewport in a flow's last step is not enough, because a flow that fails
  earlier never reaches it. On 2026-12-20, `07a` failed before its last step,
  and flow 10 then failed at 760 px too. The runner now restores 1280x577
  after every flow, pass or fail. Evidence: `e2e/run.ts` (`DEFAULT_VIEWPORT`).

- **2026-12-20** — CI installed agent-browser unpinned (`npm i -g
  agent-browser`). Release 0.45.1 (2026-12-15) failed three flows on an
  unchanged `main`, which had last passed on 2026-10-24 (then 0.39.x); 0.27.0
  still passes. Three behaviours changed:
  - **Hidden scrollbars.** Headless Chrome now launches with native
    scrollbars hidden (`--hide-scrollbars`, default `true`). The list's
    `clientWidth` equalled its `offsetWidth` (334), so `07a` had no scrollbar
    thumb to drag. The runner sets `AGENT_BROWSER_HIDE_SCROLLBARS=false`.
  - **No click on an element without visible area.** At 760 px the PR list's
    title column has no width. `find text <title> click` failed there, while
    earlier versions clicked it. `07a` now narrows the viewport only after
    opening the PR.
  - **Clicks during a CSS animation.** The vendored `Drawer` slides in for
    0.2 s. `find role button click --name "Open details"` reported success,
    but the click landed on the backdrop and closed the drawer: the page
    stayed on `/skills`. Flow 11 first waits for
    `document.getAnimations()` to finish.

  The runner showed only `Command failed: <argv>`. The reason is on stderr,
  after a `⚠` config warning that 0.45 prints on every command. The runner now
  prints the last non-warning stderr line. CI pins the verified version, so
  upgrade on purpose, after a full hermetic run with it
  (`AGENT_BROWSER_BIN=<path> ./scripts/e2e.sh` runs any version without
  replacing the global one). Evidence: CI runs 50608894784 (`main` `ba43a7d`)
  and 50609068406, the failure screenshots, and local hermetic runs: 0.45.1
  12/15 before, 15/15 twice after; 0.27.0 15/15 after.

## Session Notes

## Open Questions
