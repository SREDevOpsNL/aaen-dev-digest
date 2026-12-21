# Engineering Insights

This is the course-required Engineering Insights history for repository-level
and cross-package work. Qualifying package findings are appended to the matching
client/INSIGHTS.md, server/INSIGHTS.md, reviewer-core/INSIGHTS.md, or
e2e/INSIGHTS.md. Durable, reusable knowledge belongs in the matching
LEARNINGS.md; the engineering-insights workflow in
[`.claude/skills/engineering-insights/SKILL.md`](.claude/skills/engineering-insights/SKILL.md)
says which file a finding goes in.

## Session entries

- **2026-09-21 — L01 severity-filter homework.** Severity counters and filtering
  were implemented entirely in the client over findings already loaded for each
  review run, so verification required no model call. Final implementation and
  verification ran in the authoritative Ubuntu 24.04 WSL2 checkout: typechecks,
  54 unit tests, the production build, and all 7 hermetic browser flows passed.
  The hermetic run used persisted seed data without GitHub or OpenRouter
  credentials, providing direct evidence that the feature added no model call.
  The environment correction is recorded in [`LEARNINGS.md`](LEARNINGS.md) and
  [`server/LEARNINGS.md`](server/LEARNINGS.md#recurring-errors--fixes). Evidence: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/helpers.ts:5`.

- **2026-09-22 — L01 reviewer experiment.** The original DevDigest General
  Reviewer (`deepseek/deepseek-v4-flash`, prompt version 1) found 8 issues
  (3 Critical, 5 Warning) in demo PR #3 for $0.00105664. It had strong recall,
  including the hardcoded key, key exfiltration, callback SSRF, unencoded
  `customerId`, missing response checks, and unbounded input, but duplicated the
  callback-validation problem and invented an authentication requirement not
  shown in the diff. Claude Code with the same base rubric found 4 issues
  (2 Critical, 2 Warning): the two blocking security defects, sequential I/O,
  and missing upstream-status handling; it missed `customerId` encoding and
  suggested unbounded `Promise.all` as the concurrency fix.

  After saving precision rules as General Reviewer version 2, the rerun produced
  4 issues (2 Critical, 2 Warning) for $0.000659804. It removed the unsupported
  authentication and duplicate plaintext-HTTP findings and used 800 fewer output
  tokens, but missed URL encoding, response-status handling, and input/concurrency
  bounds; it also added an incorrect “missing await” finding even though returning
  a promise from an `async` function already propagates its result and rejection.
  The experiment improved concision and cost, not overall review quality.

  Version 2 also took 188.8 seconds versus 67.5 seconds for version 1—about
  2.8 times slower despite costing 37.6% less. This reinforces that latency,
  quality, and cost must be evaluated independently rather than treating any
  single metric as a proxy for prompt quality. Evidence: `reviewer-core/src/review/run.ts:188`.

  Engineering Insights worked well as a durable correction and evidence loop:
  it turned the WSL2-only requirement into both operational instructions and a
  retained historical record, and captured the container-lifecycle and prompt-
  evaluation lessons. It does not validate model findings by itself; entries
  still require manual semantic review, deduplication, and evidence.

- **2026-10-02 — Verify project hooks through the real launcher.** Claude Code
  treats a failing `UserPromptSubmit` hook as non-blocking, so a valid hook
  script does not prove that project settings can locate or execute it. Preserve
  `${CLAUDE_PROJECT_DIR}` literally in the configured argument and verify the
  result with a real `claude -p --include-hook-events` session; the successful
  event must include both an exit code of zero and the expected injected
  context. Evidence: `.claude/settings.json:9` (`args`),
  `.claude/hooks/engineering-insights-reminder.mjs:13` (`hook_event_name`).

- **2026-10-14** — L03 Intent Layer: a misleading PR description plus derived
  intent made the reviewer drop the standalone hardcoded-key CRITICAL in 2 of 3
  runs (it survived only inside the "key sent to the callback" finding), while
  without intent it was a separate CRITICAL in 3 of 3; with the honest
  description it was flagged in 6 of 6. Intent otherwise cut unmatched
  findings from 1.33 to 0.67 per run at about 0.5–1× the cost of one review per
  derivation. Treat the scope policy's "one finding per root cause" rule as the
  first suspect and re-evaluate before enabling intent by default. Evidence:
  `docs/plans/L03-intent-evaluation.md` (n = 3 per variant,
  `deepseek/deepseek-v4-flash`), `reviewer-core/src/prompt.ts`
  (`INTENT_SCOPE_POLICY`).

- **2026-10-14** — Follow-up to the L03 entry above: after the scope policy
  stopped saying "one finding per root cause" and named a hardcoded secret plus
  its exfiltration as two findings, *misleading / with intent* kept the
  standalone hardcoded-secret finding in 2 of 3 runs (was 1 of 3), the same as
  *misleading / without* in the same run. That is not evidence the regression
  is fixed: the without-intent baseline itself fell from 3 of 3 to 2 of 3 on a
  byte-identical prompt, so run-to-run model drift is as large as the effect
  (see the provider-drift entry in `reviewer-core/LEARNINGS.md`). Evidence:
  `docs/plans/L03-intent-evaluation.md` (run 2), `reviewer-core/src/prompt.ts`
  (`INTENT_SCOPE_POLICY`, rule 4).

- **2026-10-16** — Homework 2: the approved plan used one-line `@AGENTS.md`
  imports for the required `CLAUDE.md` files, and a sentinel probe below a
  package root showed that this would have stopped Claude Code loading project
  instructions in nested sessions (none at all from `client/src/app`). The
  repository uses symlinks instead, after approval. A probe started only at the
  root or a package root would have passed the broken setup. Details and
  evidence: the 2026-10-16 correction in `LEARNINGS.md`.

- **2026-10-20 — L01 mentor follow-up.** The mentor raised two points: per-agent
  PR-list FINDINGS, and package docs that were one paragraph each.
  - **"Latest run" is a business rule.** The aggregation was simple; defining
    "latest" was not. It means the run that *started* last
    (`agent_runs.ran_at`), not the review written last, plus one agent identity
    (`coalesce` of the review's and the run's agent) used for both grouping and
    the shown name. Details:
    [`server/INSIGHTS.md`](server/INSIGHTS.md#what-works) (2026-10-20).
  - **Docs drift silently.** Expanding the docs showed that every package's
    `docs/README.md` "Documents" list still said "None yet", and both module
    `specs/README.md` indexes said "no specs yet", although files existed. The
    e2e prose spec also claimed trace-drawer coverage that flow `04` never had.
    No check catches this, so update the README index in the same commit as the
    document, and derive a spec's assertions from the flow or test that proves
    them.
  - **Evidence for the aggregation** came from a DB-backed matrix of 9 identity
    and ordering cases, and from a live hermetic demonstration: two seeded
    agents, an outdated Critical, and a newer failed run, with the PR-list
    popover showing exactly the two current findings by name.

  Evidence: `server/test/reviews.it.test.ts` (PR-list FINDINGS matrix),
  `server/src/modules/pulls/status.ts:81` (`compareReviewRuns`), and
  `e2e/specs/written/01-pr-findings-ui.md`.

- **2026-10-22 — HW2 Gate 3 on stack X2.** Two separately authorized slots ran:
  - experiment 18 without Skill completed;
  - experiment 17 with Skill failed with a 429, attributed by PR #31's
    diagnostics to DeepInfra's shared pool.

  Two unpaid audits found problems that a paid run would only have revealed
  later:
  - **Offline settlement:** the guide's example merged duplicate slot ids
    across stacks and undercharged by up to $0.01, depending on the order of
    the ledgers.
  - **Gate 4 eligibility:** the rule cannot verify any slot under OpenRouter's
    observed metadata and the current 4 s generation-lookup window.

  Details: [`server/LEARNINGS.md`](server/LEARNINGS.md#codebase-patterns--tool--library-notes)
  (2026-10-22, both entries) and
  [`HW2-gate3-plan.md`](docs/plans/HW2-gate3-plan.md#gate-3-status-and-remaining-work).

- **2026-10-23 — HW2 Gate 4 provenance blocker: two causes, one draft fix.**
  Applying the eligibility rule to the generation records that Gate 3 read
  29–38 s after each response showed that a longer lookup alone would not
  have been enough. The rule also compared the record's dated model with the
  requested slug, so even a found record failed. The draft fix bounds the
  lookup at about 65 s and freezes the served model. Details:
  [`server/LEARNINGS.md`](server/LEARNINGS.md#codebase-patterns--tool--library-notes)
  (2026-10-23, the extension of the eligibility entry) and
  [`reviewer-core/LEARNINGS.md`](reviewer-core/LEARNINGS.md#codebase-patterns--tool--library-notes)
  (what OpenRouter documents).

- **2026-10-23 — HW2 integration review: two chains merged, one held.** Each
  approved chain was reviewed as one change, on its merge with the current
  `main`, and the trees CI tested were checked against the tested ones.
  - **Test outcomes cannot show a test that writes to the development
    database.** With the setup file and the guard of #38/#42 removed, the full
    server suite still passed, while connecting 459 times to a decoy database
    loaded from a decoy `server/.env`. With them, it made 0 connections and
    opened no decoy key file (an inotify watch). Prove isolation with a decoy
    that counts contacts, not with a green run.
  - **The accounting chain (#37/#40/#43) was held.** Two stacks could both be
    authorized against the same remaining envelope. The fix and its
    `server/LEARNINGS.md` entry are in draft #45.
  - **A rule set scored on its own design probes is overfitted.** Expected-
    finding rules v2 scored 19/19 on the probes it was written against, but
    18/22 on 22 probes written afterwards (v1: 19/22). Narrowing v1's
    number-to-string keyword had added a miss. Judge a rule set only on probes
    written after it.

  Evidence: `~/.devdigest/hw2-experiments/integration-20261023c/`
  (`validation-log.md`, `logs/iso-mutation-S2c.log`,
  `rules/heldout-probes.md`).

- **2026-10-24 — HW2 final integration.** The accounting chain (#37 → #45),
  #46 and #47 were merged. The pre-merge audits found two limits that tests
  alone had not stated:
  - **The global lock covers only the X3 block.** Three other `authorize`
    paths in the guide, and a hand-run `cli.ts authorize`, bypass it, so the
    guide now scopes its claim.
  - **A poll can still overshoot the runner deadline** by up to one request
    bound; draft #48 caps a poll at the time left.

  **Expected-finding rules.** On 50 blinded, frozen cases written by a
  reviewer who saw neither rule set, v1 scored 45/50 and v2 43/50. With the
  earlier held-out set, that is two independent sets on which v2 is not
  better. Evidence: `~/.devdigest/hw2-experiments/integration-20261024/`
  (`rules/rules-review-blinded.md`, `validation-log.md`,
  `security-review.md`).

- **2026-10-24 — HW2: end-to-end simulation, R1, X3 Phase 0.**
  - **Simulation.** The real `scripts/e2e.sh --serve`, server, runner CLI and
    the guide's blocks ran verbatim against a local TLS mock of OpenRouter.
    A Node preload redirected `openrouter.ai` and refused any other egress;
    python and curl used an allow-one-host proxy. HOME was a temp dir with a
    fake key.
    - It passed on 10 disposable stacks: the happy path, 8 provider and
      stack faults, and 19 operator-level faults.
    - It found what tests could not: the API's rate limit is off under
      `NODE_ENV=test`, and on a dev-mode stack it refused the runner's own
      polls and once a pre-dispatch check (draft #51).
  - **R1.** No Chrome extension was connected, so a local headless browser
    (agent-browser) clicked the DeepInfra copy control on the model page. A
    wrapper around the page's `navigator.clipboard.writeText` recorded the
    value: `deepinfra/fp8`.
  - **X3 Phase 0** then passed on a real stack: R2–R10, previews identical
    to X2's, key usage unchanged, nothing authorized.

  Evidence: `~/.devdigest/hw2-experiments/integration-20261024b/`
  (`sim/acceptance-matrix.md`, `r1/R1-verification.md`, `x3/steps.log`).

- **2026-12-20 — L03 intent evaluation preregistered (#75).** An independent
  review of the draft design found that counting a failed review as "zero
  findings" is conservative for recall but **rewards** the failing arm on
  false positives. That is a trap whenever lower is better.
  - By the reviewer's normal-approximation estimate, S1 (fewer false
    positives) would pass falsely about 11% of the time, against a nominal
    1.25%, when one arm failed 10 points more often.
  - The design now computes false positives over completed reviews, and S1
    also requires the arms' review-failure rates to be within 0.05. With that
    guard, the power script measured a 1.0% false pass when one arm failed 6
    points more often (scenario E).
  - Simulating the decision rules end to end, stopping rules included, also
    showed the pessimistic scenario: at a 20% classifier failure rate the run
    stops about half the time.

  Evidence: `docs/plans/L03-intent-eval-design.md` (§9, §10.2, §12.3, scenario
  E), `docs/plans/l03-intent-eval-power.py`.

- **2026-12-21 — L03 intent evaluation design, owner revision (#75, PR #80).**
  Two findings came from simulating the outcome rules, not only the tests.
  - **A pooled rate hides a single critical defect dropping out.** The
    critical-recall guardrail first added (G5a/G5b, pooled over 6 CRITICAL
    defects per description) would pass the very regression it targeted: the
    hardcoded key falling from 10/12 to 1/3 moves the pooled rate by only
    about 0.08. A per-defect, per-stratum clause (G5c, a drop of at most
    0.35) catches it and fails falsely about 2% of the time under no effect.
  - **"Regression" is a weak label for a failed non-inferiority bound.** With
    no effect at all, 29.5% of simulated runs ended as Regression, mostly
    because the false-positive bound (≤ 0.25) is met only about 79% of the
    time at n = 20. The power figure alone hid this. Simulate the outcome
    rule itself, including its false-Regression rate under no harm.

  Evidence: `docs/plans/L03-intent-eval-design.md` (§10.1 G5,
  §12.3 `regression` column, §12.4), `docs/plans/l03-intent-eval-power.py`.
