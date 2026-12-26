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

- **2026-12-20 — L03 development harness, PR A (#78).** Six subagents joined
  the planner and security reviewer. Two things changed what the enforcement
  table could honestly claim:
  - **"No commits" is technical for six agents, not zero.** Only the
    implementer and test-writer have Bash, so for the other six the missing
    tool enforces it; for those two it is prompt-level. The same split holds
    for network access. Skills are preloaded through the documented `skills:`
    field. No allowlist includes the `Skill` tool, but every agent has Read
    and can open any `SKILL.md`, so "only the listed skills" is prompt-level
    for all eight (owner correction in review, 2026-12-21).
  - **The probes showed what the frontmatter hides.** Bash agents lose Grep
    and Glob, and an expired CLI login still yields a full `init` event.
    Details: [`LEARNINGS.md`](LEARNINGS.md#codebase-patterns--tool--library-notes)
    (2026-12-20, both entries). Probing under `bypassPermissions` was refused
    by the session's auto-mode classifier. The re-run used the default mode,
    where a present tool should show as a `tool_use` plus a permission denial
    and an absent one not at all; with the login expired, that behavioural
    half is still unobserved.

  Evidence: `.claude/agents/README.md` (`Enforcement`, `Verification`).

- **2026-12-21 — L03 harness PR A: behavioural probes after review.** With
  the login restored, `scripts/probe-dev-agents.mjs` passed every probe on
  Claude Code 2.1.318. The read-only agents never called Write, Edit, or Bash.
  The implementer and test-writer, the positive control, attempted all three
  and were denied. Each agent with `skills:` quoted the headings of exactly its
  listed skills without a tool call. A worktree-isolated implementer left the
  caller's checkout untouched.
  - **Every first-run FAIL was the checker, not an agent.** The harness frame
    around a subagent's report contains "instructions", which matched a
    skill heading. The main session retried a delegation that failed
    validation, and the checker read the failed call. A fresh clone does not
    ignore `.claude/worktrees/`
    ([`LEARNINGS.md`](LEARNINGS.md#codebase-patterns--tool--library-notes),
    2026-12-21). Read the raw report before calling a probe FAIL an agent
    defect, and keep a `--reuse` path so a fixed checker re-runs on saved
    logs at no cost.
  - **Spend:** about 0.97M cache tokens and 9.6k output tokens over 15
    sessions; $1.58 API-equivalent. That is subscription usage, not free.

  Evidence: `.claude/agents/README.md` (`Enforcement`, `Verification`),
  `scripts/probe-dev-agents.mjs` (`subagentCall`, `isolationProbe`).

- **2026-12-21 — L03 harness PR A: one clean full probe run.** After the
  owner re-authenticated, a full run of the committed script at `1e95e31`
  passed 21 of 22 probes. The skills probe for `architecture-reviewer` failed
  only because the main session ran that delegation in the background
  ([`LEARNINGS.md`](LEARNINGS.md#codebase-patterns--tool--library-notes),
  2026-12-21). With foreground delegation required, the four skill probes
  passed live, so 22 of 22 pass. Spend: 18 sessions, about 1.31M cache
  tokens and 10.7k output tokens, $1.93 API-equivalent (subscription usage,
  not free). Evidence: `scripts/probe-dev-agents.mjs`;
  `.claude/agents/README.md` (`Verification`).

- **2026-12-21 — L03 harness PR B: the first real multi-agent run.** Eight
  agents ran the README's order on a doc-and-test bundle from a frozen brief
  and checklist. The plan-verifier passed 18 of 18 rows. Three findings:
  - **Agent claims needed checking, and two were false.** The test-writer and
    the architecture-reviewer both said the base used an undeclared `report`
    variable; it occurs 0 times there. An implementer's four suite failures
    came from its own skipped `npm ci`, not the code. The orchestrator re-ran
    every check rather than citing a report.
  - **The `llm-abort` flake did not reproduce.** 48 runs, 288 test
    executions, including three concurrent suites and full CPU saturation,
    gave 0 failures, so the file is unchanged. `:83-84` would fail with 0
    requests if the timeout beat the connect; that stays a hypothesis.
  - **Cost:** 11 subagent sessions, 4.35M tokens (87k output, mostly cache
    reads), plus 1.20M in delegation wrappers; $5.71 API-equivalent,
    subscription usage, not free, and 0 billed calls. The planner (opus) was
    40% of the agents' tokens.

  Evidence: `docs/plans/L03-agent-workflow/run-1/` (`README.md`,
  `plan-verifier.md`, `llm-abort-investigation.md`); the tooling facts are
  in [`LEARNINGS.md`](LEARNINGS.md#codebase-patterns--tool--library-notes)
  (2026-12-21).

- **2026-12-21 — L03 harness PR C: optimized definitions on the same
  workload.** Run 2 reran run 1's frozen brief and checklist from `11723c3`
  with seven changes (context pack, fixed scope, fewer workers, targeted
  implementer checks, command shape, handoffs by path, proportional
  verification). The plan-verifier again passed 18 of 18 rows. Three findings:
  - **The planner was the lever.** With the researcher's quoted context pack,
    its tokens fell 70% (1.72M to 0.52M) and its tool calls from 40 to 25.
    The whole run went from $5.71 to $4.20 API-equivalent (−26%) and 29 denied
    calls to 3. That is one run per arm, and unchanged steps moved 20–40% by
    themselves, so only the planner's drop clearly exceeds the spread.
  - **Handoffs by path cut the wrappers but not every agent.** Wrapper output
    fell from 45,980 to 13,091 tokens, but the opus architecture-reviewer used
    129% more tokens, reading the diff in extra turns.
  - **The definition and the allowlist must agree.** The new implementer text
    recommended `npm --prefix`, which the unchanged allowlist denies, so one
    implementer's typecheck went red in its own worktree. The orchestrator's
    merged run caught nothing, but only because it ran.

  Evidence: [`docs/plans/L03-agent-workflow-cost.md`](docs/plans/L03-agent-workflow-cost.md);
  `docs/plans/L03-agent-workflow/run-2/` (`README.md`, `usage.json`,
  `plan-verifier.md`).

- **2026-12-21 — L03 harness PR D: the test-writer and doc-writer write
  files.** Runs 1 and 2 had never shown either role writing a file: the
  test-writer had no gap to fill and was then skipped, and the doc-writer's
  target sat under `.claude/`, which `acceptEdits` does not cover. Given one
  genuine target each, outside `.claude/`, with the same launch method, both
  wrote in the default `acceptEdits` mode with no denial:
  - the test-writer added `reviewer-core/test/reduce.test.ts`, which catches
    seven mutations that the 116 existing tests all missed;
  - the doc-writer fixed the eight stale `src/app.ts` citations in
    `server/docs/architecture.md`.

  The orchestrator re-ran every check and confirmed the test-writer's one
  defect report (`sliceDiff` matches paths by substring). 543k tokens, $0.50
  API-equivalent, subscription usage, 0 billed calls. Evidence:
  `docs/plans/L03-agent-workflow/run-3/README.md`,
  `logs/agent-tool-calls.jsonl`.

- **2026-12-21 — L03 harness PR D, step 03: the test-writer writes a UI
  test.** Before merge, the owner asked that row 25 also cover the frontend.
  With the same launch method, the test-writer wrote
  `ConventionCard.test.tsx` (7 tests) for a card whose own logic had no test.
  It catches 8 of 9 mutations of the card, and the 118 existing client tests
  catch none. The survivor is a near-equivalent mutant: an `<a>` without
  `href` has no link role ([`client/LEARNINGS.md`](client/LEARNINGS.md)).
  One Bash call was denied, a compound `cd …; grep`. The prompt asked for
  one command per call, and the agent retried without the `cd`. The same step
  showed that 22 run-3 logs had never been committed, because of the
  `*.log` ignore ([`LEARNINGS.md`](LEARNINGS.md), Recurring Errors & Fixes).
  Step 03 used 394k tokens, $0.30 API-equivalent, as subscription usage,
  with 0 billed calls. Evidence:
  `docs/plans/L03-agent-workflow/run-3/README.md`,
  `logs/mutations-ui-without-new-test.txt`.

- **2026-12-25 — L05 PR 6b: the first `/run-plan` build of a client PR needed
  three fix rounds.** One implementer built B1–B4. Round 1 applied nine review
  findings, the main one a shared component placed under a route's private
  `_components` because the plan put it there. Round 2 fixed a regression that
  round 1 introduced (fragment links went dead) plus a clash it exposed
  (footnote ids shared between previews). Round 3, approved by the human,
  closed the verifier's only partial: the plan named react-markdown's
  `urlTransform` as the safety mechanism, while the build had replaced it with
  an identity transform and a custom link check. The behaviour was tested, so
  only the verifier caught the swap, and the orchestrator's deviation list had
  named file moves but not that mechanism change. Two lessons for the handoff
  to `plan-verifier`: list every replaced mechanism, not only moved files, and
  pass per-file test output rather than suite totals, which the verifier cannot
  map to the plan's test rows. Evidence:
  `client/src/components/project-context/DocPreview/DocPreview.tsx`
  (`urlTransform`), `DocPreview.test.tsx` (the `java&#9;script:` case fails
  with an identity transform), `docs/plans/L05-project-context-plan.md` §5 B2.

- **2026-12-25 — L05 PR 6c: the e2e flow was the only check that found a 6b
  bug, and the plan missed that CI does not use the hermetic script.** One
  implementer built C1, the doc-writer built C2 in parallel on disjoint files,
  and the run took two fix rounds. Round 1: flow 15's visibility check failed
  on a real clipping bug in the 6b popovers (jsdom tests and two 6b reviews
  had passed), plus four review findings, the main one that the flow left its
  attachment behind. Round 2: the security re-review found that the new docs
  understated what the hermetic stack does not isolate (shell env, LLM model
  listing). The plan assigned the fixture only to `scripts/e2e.sh`, but CI runs
  its own stack, so flow 15 would have failed CI. The fix was a shared helper
  plus a workflow step, declared as a deviation and accepted by the verifier.
  The first verifier pass returned FAIL only because the review reports were
  not in its inputs. Pass the reviews' outputs to `plan-verifier` with the diff
  and the validation log. Evidence: [`e2e/LEARNINGS.md`](e2e/LEARNINGS.md)
  and [`client/INSIGHTS.md`](client/INSIGHTS.md) (2026-12-25),
  `e2e/specs/15-project-context.flow.json`,
  `.github/workflows/e2e-web.yml`.

- **2026-12-26 — SPEC-07 build: rerunning the full suites found what the agents'
  own checks did not.** The implementers' targeted runs were all green. The
  orchestrator's reruns found two real defects: a 200 ms deadline that hung for
  120 s, which looked like a flaky test under load and was a lost abort signal on
  Node 22, and an edit of `scripts/e2e.sh` that broke two server tests nobody had
  thought to run. Two lessons. Treat a test that fails only under load as a
  possible defect until its cause is known. Run every suite before the last fix
  round, so that its failures still fit into that round. Evidence:
  [`reviewer-core/LEARNINGS.md`](reviewer-core/LEARNINGS.md),
  [`e2e/LEARNINGS.md`](e2e/LEARNINGS.md) (2026-12-26),
  `docs/plans/L05-pr-brief-plan.md`.
