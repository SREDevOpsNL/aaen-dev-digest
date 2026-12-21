# L03 agent workflow — token cost, optimization and rerun

PR C of [issue #78](https://github.com/SREDevOpsNL/aaen-dev-digest/issues/78).
It analyses where run 1's tokens went, changes the agent definitions and
orchestration notes, and reruns the **identical** workload with them (run 2).

- Run 1, the baseline: [`L03-agent-workflow/run-1/`](L03-agent-workflow/run-1/README.md) (PR #81).
- Run 2, the optimized rerun: [`L03-agent-workflow/run-2/`](L03-agent-workflow/run-2/README.md) (this PR).

Sections 1–3 were written and committed **before** run 2 started. The results
sections were added after it.

## 1. Where run 1's tokens went

Source: [`run-1/usage.json`](L03-agent-workflow/run-1/usage.json), built from
each subagent's own transcript and each session's `result.modelUsage`.

**Pricing used.** API-equivalent dollars are list prices from the
[Claude pricing page](https://platform.claude.com/docs/en/about-claude/pricing),
read on 2026-12-21, per million tokens:

| Model | Input | Output | Cache read | 5-minute cache write | 1-hour cache write |
| ----- | ----: | -----: | ---------: | -------------------: | -----------------: |
| `claude-sonnet-5-5` | $2 | $10 | $0.10 | $2.50 | $4 |
| `claude-opus-5-5` | $4 | $20 | $0.20 | $5 | $8 |

Subagent cache writes price at the 5-minute rate and wrapper (main-session)
writes at the 1-hour rate. With that split, the sum for each of run 1's 11
sessions equals the `costUSD` Claude Code itself reported for it, to the
cent ($5.711 in total). The dollar figures below are this reconstruction; they
are an estimate at list price, not a charge.

| Step | Agent | Model | Agent tokens | Share of agent tokens | Agent USD | Wrapper USD |
| ---- | ----- | ----- | -----------: | --------------------: | --------: | ----------: |
| 01 | researcher | sonnet | 164,447 | 3.8% | 0.225 | 0.140 |
| 02 | implementation-planner | opus | 1,716,093 | 39.5% | 1.516 | 0.259 |
| 03 | implementer T1 | sonnet | 668,878 | 15.4% | 0.235 | 0.140 |
| 03 | implementer T3 | sonnet | 272,307 | 6.3% | 0.143 | 0.134 |
| 03 | implementer T4 | sonnet | 106,445 | 2.4% | 0.078 | 0.125 |
| 04 | implementer T2 | sonnet | 373,311 | 8.6% | 0.215 | 0.150 |
| 05 | test-writer | sonnet | 27,562 | 0.6% | 0.068 | 0.205 |
| 06 | architecture-reviewer | opus | 135,436 | 3.1% | 0.275 | 0.259 |
| 06 | security-reviewer | sonnet | 75,668 | 1.7% | 0.093 | 0.257 |
| 07 | plan-verifier | opus | 716,714 | 16.5% | 0.740 | 0.223 |
| 08 | doc-writer | sonnet | 89,561 | 2.1% | 0.112 | 0.121 |
| | **total** | | **4,346,422** | | **3.699** | **2.012** |

Findings:

1. **Cache reads are the volume; three opus agents are the cost.** Cache
   reads are 87% of agent tokens (3.79M of 4.35M), but at $0.10–0.20 per
   million they are cheap. The three opus agents use 59% of agent tokens and
   68% of agent dollars ($2.53 of $3.70).
2. **The planner re-researched.** It received the researcher's answers to
   all five questions, with `path:line` citations, and still made 40 tool
   calls (Read 25, Grep 13, Glob 2) over 19 messages. Each message re-reads
   the growing context, so 1.57M cache-read tokens followed. With 30,574
   output tokens it is the single largest item: $1.52, 41% of agent dollars.
3. **The plan-verifier read widely for wording rows.** 31 tool calls (Read
   19, Grep 12) and $0.74, for 18 rows; seven of them (C1–C7) are
   documentation changes that the inline diff already showed in full.
4. **Wrappers cost more than half as much as the agents.** The 11 delegation
   sessions cost $2.01 (35% of the run). Each pays about 26–46k tokens of
   1-hour cache write to start (the system prompt and tool list), which is
   fixed per session. On top of that, their output (45,980 tokens) is mostly
   the delegation prompt re-emitted as the Agent tool's input: the five steps
   that pasted the research or the whole diff inline (planner, test-writer,
   two reviewers, plan-verifier) account for 36,042 of it.
5. **A third of implementer Bash calls were denied.** 27 of 70 (T1 11 of 32,
   T2 9 of 17, T3 5 of 13, T4 2 of 8). The denied forms were `cd <path> &&
   …` into a worktree outside the session's directories, variable
   assignments, `python3` heredocs, `nohup`, and `mkdir` of a scratch path
   the session could not write. Each denial costs a retry round trip.
6. **Implementers re-ran validation the orchestrator re-ran anyway.** T1 ran
   the typecheck, the runbook file three times and the 375-test hermetic
   suite; T3, a Markdown-only task, installed `server/` and ran the runbook
   test. The orchestrator then re-ran all of it on the merged result
   ([`validation.md`](L03-agent-workflow/run-1/validation.md)), because an
   implementer's report is not evidence.
7. **Two steps produced no change.** The test-writer added nothing (the change
   is itself a test, as the planner said); its session cost $0.27, three
   quarters of it wrapper. The doc-writer's Edit was denied (`acceptEdits`
   does not cover `.claude/`), and the orchestrator applied its paragraph.
8. **The cheap steps are cheap.** The researcher, test-writer, security
   reviewer and doc-writer together cost $0.50 in agent dollars.

## 2. Optimizations applied in run 2

Each change, the run-1 evidence for it, and where it lives:

| ID | Change | Run-1 evidence | Where |
| -- | ------ | -------------- | ----- |
| O1 | **Context pack built once.** The researcher ends with quoted, line-numbered excerpts of every file the later steps need. The planner treats them as already read and opens a file only for a fact the pack lacks, listing each such read. | finding 2 | `researcher.md`, `implementation-planner.md`, README step 1–2 |
| O2 | **Scope fixed before planning.** The researcher's questions are the same five as run 1, fixed by the orchestrator before the planner runs; the planner writes task cards and does not restate the brief. | finding 2 | `implementation-planner.md`, README step 1 |
| O3 | **Fewer workers for coupled or trivial edits.** Markdown-only edits that need nothing beyond a link check go into one task. | findings 4, 6 (T3 and T4 were both doc-only) | `implementation-planner.md`, README step 3 |
| O4 | **Implementers run targeted checks only; the orchestrator runs the full validation routing once, after the merge.** No required check is dropped: it moves from the implementers to the orchestrator, who ran it in run 1 as well. This tests the lab's hypothesis "implementers do not run the tests themselves". | finding 6 | `implementer.md`, README implementer section |
| O5 | **Command shape.** One allowed command per Bash call, from the worktree root, with `pnpm --dir` or `git -C`; edits through Edit or Write; a denied command is reported, not retried in variants. The orchestrator also passes `--add-dir` for the scratch work directory to every implementer, as run 1 already did for T2. | finding 5 | `implementer.md`, README implementer section |
| O6 | **Handoffs by path.** The research, the plan and the merged diff are written to files once; prompts name the path instead of pasting the text. | finding 4 | README "Handoffs by path" |
| O7 | **Verification proportional to risk.** The plan-verifier settles a wording row from its diff hunk and opens source only for a behaviour claim the diff does not show. The test-writer step is skipped when the plan assigns it no work, and the decision is recorded. | findings 3, 7 | `plan-verifier.md`, README step 4 |

Considered and **not** applied:

- **A cheaper model for trivial steps.** The four cheap sonnet steps cost $0.50
  in agent dollars together (finding 8), so a smaller model could save at
  most a few tens of cents, and changing a model would confound the
  comparison with n = 1. The per-role models stay as in run 1.
- **Moving the planner or verifier off opus.** It would cut the largest item,
  but it trades plan quality, which this comparison cannot measure with one
  run per arm. Not changed.
- **Merging the two reviewers or the wrappers.** Row 32 needs an independent
  architecture review, and the launch method (one `claude -p` per agent
  step) stays the same so that the wrapper overhead is comparable.

## 3. How run 2 is made comparable

- Same base commit `11723c3108e7b8a390bffde9dbbe72e64b360eb1`, the same
  [`TASK-BRIEF.md`](L03-agent-workflow/TASK-BRIEF.md) (SHA-256
  `6a509f1a…`) and [`ACCEPTANCE-CHECKLIST.md`](L03-agent-workflow/ACCEPTANCE-CHECKLIST.md)
  (SHA-256 `d6f4d2ab…`); full hashes in the [run-2 README](L03-agent-workflow/run-2/README.md).
- Same per-role models (`model:` fields unchanged), same Claude Code version,
  same launch method: `run-agent.sh`, one foreground `claude -p --model
  sonnet` per agent step, with the same Bash allowlist and permission modes.
- Same researcher questions and the same orchestrator decisions on recurring
  planner questions; the T2 reproduction matrix keeps run 1's caps.
- The only intended differences are O1–O7. The SHA-256 of every changed
  definition is recorded in the run-2 README before the run.

## 4. Results: run 1 against run 2

Run 2 ran on 2026-12-21 from 15:29 to 15:49 UTC. Its evidence is in
[`run-2/`](L03-agent-workflow/run-2/README.md): every prompt, every agent's
report, the logs and [`run-2/usage.json`](L03-agent-workflow/run-2/usage.json).
Both runs are counted with the same scripts and priced as in section 1. For
run 2, too, the per-session sums equal Claude Code's own `costUSD`.

### Totals

| | Run 1 | Run 2 | Difference |
| - | ----: | ----: | ---------: |
| Agent sessions (wrappers) | 11 | 9 | −2 |
| Agent tokens | 4,346,422 | 2,904,276 | −33.2% |
| — cache read | 3,786,540 | 2,441,083 | −35.5% |
| — cache write | 472,291 | 379,534 | −19.6% |
| — output | 87,369 | 83,469 | −4.5% |
| — input | 222 | 190 | |
| — on opus | 2,568,243 | 1,378,633 | −46.3% |
| Agent USD | 3.699 | 2.999 | −18.9% |
| Wrapper tokens | 1,199,164 | 879,302 | −26.7% |
| — wrapper output | 45,980 | 13,091 | −71.5% |
| Wrapper USD | 2.012 | 1.206 | −40.1% |
| **API-equivalent USD, all sessions** | **5.711** | **4.205** | **−26.4%** |
| Denied tool calls | 29 | 3 | |
| Summed session wall time | 1,494 s | 1,082 s | −27.6% |
| Billed API calls | 0 | 0 | |

### Per step

Run 1's T3 and T4 (both Markdown-only) are summed against run 2's single T3.

| Step | Sessions | Agent tokens, run 1 → 2 | Change | Session USD, run 1 → 2 | Tool calls | Denied | Optimization |
| ---- | -------: | ----------------------: | -----: | ---------------------: | ---------: | -----: | ------------ |
| researcher | 1 → 1 | 164,447 → 216,553 | +32% | 0.365 → 0.461 | 26 → 26 | 0 → 0 | O1 (adds the context pack) |
| implementation-planner | 1 → 1 | 1,716,093 → 519,135 | **−70%** | 1.775 → 1.066 | 40 → 25 | 1 → 0 | O1, O2, O3 |
| implementer A (runbook test) | 1 → 1 | 668,878 → 419,858 | −37% | 0.375 → 0.348 | 35 → 20 | 11 → 1 | O4, O5 |
| implementer C (all docs) | 2 → 1 | 378,752 → 190,521 | −50% | 0.479 → 0.282 | 26 → 24 | 7 → 0 | O3, O4, O5 |
| implementer B (`llm-abort`) | 1 → 1 | 373,311 → 517,733 | +39% | 0.365 → 0.357 | 22 → 26 | 9 → 1 | O5 (same matrix and caps) |
| test-writer | 1 → 0 | 27,562 → 0 | skipped | 0.273 → 0 | 0 → 0 | 0 → 0 | O7 |
| architecture-reviewer | 1 → 1 | 135,436 → 310,753 | **+129%** | 0.534 → 0.490 | 8 → 14 | 0 → 0 | O6 |
| security-reviewer | 1 → 1 | 75,668 → 61,976 | −18% | 0.350 → 0.196 | 4 → 5 | 0 → 0 | O6 |
| plan-verifier | 1 → 1 | 716,714 → 548,745 | −23% | 0.963 → 0.771 | 32 → 27 | 0 → 0 | O6, O7 |
| doc-writer | 1 → 1 | 89,561 → 119,002 | +33% | 0.233 → 0.232 | 4 → 7 | 1 → 1 | none |
| **total** | **11 → 9** | **4,346,422 → 2,904,276** | **−33%** | **5.711 → 4.205** | | **29 → 3** | |

Without the skipped test-writer, so that only steps both runs executed are
compared, the total is $5.439 → $4.205 (−22.7%).

## 5. What the differences show, per optimization

These are observations from one run per arm, not measured effects.

- **O1 and O2, the context pack and fixed scope: the largest change.** The
  planner's tokens fell by 70% (1.72M → 0.52M), its tool calls from 40 to 25,
  and its session from $1.78 to $1.07. It still opened 25 files, and it
  listed each one with a reason. The researcher paid for the pack: +52k
  tokens and +$0.10. The net was about −$0.61.
- **O6, handoffs by path: cheaper wrappers, but not cheaper reviewers.**
  Wrapper output fell from 45,980 to 13,091 tokens, because no wrapper
  re-emitted a diff or research text. But the opus architecture-reviewer used
  129% more tokens (9 messages against 4), because reading the diff from a
  file added turns over a growing context. Its session still cost less
  ($0.53 → $0.49), because its wrapper cost fell more than the agent cost
  rose. For an opus agent, an inline diff can be cheaper than a read by path.
- **O3, fewer workers:** one Markdown task in place of two saved one wrapper
  session and half the tokens of that step ($0.48 → $0.28).
- **O5, command shape:** denied calls fell from 29 to 3, and the runbook
  implementer made 20 tool calls instead of 35. One of the three remaining
  denials comes from the change itself (see section 7); the doc-writer's
  denied Edit under `.claude/` repeats run 1, and T2's was a compound
  `sed`.
- **O4, targeted checks only:** the runbook implementer ran the typecheck and
  its test file, not the 375-test suite, and used 37% fewer tokens. The full
  validation routing still ran once, by the orchestrator, on the merged
  result ([`run-2/validation.md`](L03-agent-workflow/run-2/validation.md)).
  The orchestrator ran it in run 1 as well, and its tokens are not counted in
  either run, so moving the checks did not hide cost in an uncounted place.
- **O7, proportional verification:** skipping the test-writer saved $0.27,
  three quarters of it wrapper. The plan-verifier used 23% fewer tokens and
  27 tool calls instead of 32, with the same 18 rows.
- **Wrappers overall:** $2.01 → $1.21. The two sessions that no longer ran
  (the test-writer and the second docs implementer) explain about $0.33 of the
  $0.81, and the lower re-emitted output about $0.33. The rest is a smaller
  cache write (253k in total against 369k), which varies with what a session
  loads at start and which this PR did not target.

## 6. Noise and confounds

**The difference may be within run-to-run noise. There is one run per arm,
so the noise has not been measured.** Steps that no optimization targeted, or
whose input changed little, moved a lot between the runs: the doc-writer
+33% and the security-reviewer −18% in agent tokens, and the T2
investigation +39%, although it ran the same matrix and caps. Swings of 20–40%
for a single step can therefore happen without a targeted change. Only the
planner's change (−70%, about 1.2M tokens, with a matching drop in tool calls)
is clearly larger than that spread. The total, −26% in API-equivalent
dollars, is an observation from one pair of runs; it is not a measured
saving, and this report makes no savings claim beyond that. A second pair of
runs would be needed for a stronger claim.

Confounds, beyond the intended O1–O7:

- **Location.** Run 2 ran in a throwaway clone whose remote default branch is
  `11723c3`, because a worktree of this repository would have started the
  parallel implementers from run 1's merged result (see the
  [run-2 README](L03-agent-workflow/run-2/README.md#where-it-ran)). The layout
  (orchestrator in a worktree, subagent worktrees outside it) is the same.
- **Launch flags.** `--add-dir` for the handoff and work directories, and five
  extra allowlist entries, are part of O5 and O6. They also remove denials
  that came from the run-1 layout and not from the agents' behaviour.
- **The plan differs.** Each run's planner wrote its own plan, so the
  implementers' tasks were not identical text. Both plans cover the same
  checklist.
- **Machine and cache state.** Both runs were on the same machine on the same
  day, about five hours apart, with Claude Code 2.1.318, but the server-side cache
  state is not under control.
- **The orchestrator's own tokens** are counted in neither run.

## 7. Quality

| Measure | Run 1 | Run 2 |
| ------- | ----- | ----- |
| Plan-verifier | PASS, 18 of 18 met | PASS, 18 of 18 met ([table](L03-agent-workflow/run-2/plan-verifier.md)) |
| Orchestrator's validation on the merged result | all pass: typecheck, 375/375 hermetic, A4 forced failure (two variants), A5 3 × 43/43, links, instruction check | the same, all pass |
| Architecture and security review | no findings | no findings |
| Implementer claims the orchestrator rejected | 2 false (the test-writer and architecture-reviewer misread the diff) | none false; one deviation: T1 added a `signal` field that the orchestrator's decision excluded (harmless, out of plan) |
| An implementer's own check that did not pass in its worktree | T2's suites (missing `reviewer-core` install) | T1's typecheck (its `npm --prefix` install was denied) |
| Part B | 0 `llm-abort` failures in 288 executions | 1 in 288, captured with its error; it matches run 1's hypothesis |

Quality held on every row the checklist measures. The two quality notes for
run 2 come from the optimizations themselves:

- **O5's install form did not match the allowlist.** The implementer
  definition told agents to use `npm --prefix <package>`, but the allowlist
  permits only `npm ci*` and `npm run *`. It is corrected after the run (see
  section 8).
- **O4 leaves an implementer's red check to the orchestrator.** T1 reported
  its failed typecheck honestly as Blocked, and the merged typecheck passed,
  but without the orchestrator's full run nothing would have caught it.

## 8. Changes kept, and one correction after the run

O1–O7 stay in the definitions as run 2 used them (hashes in the
[run-2 README](L03-agent-workflow/run-2/README.md#frozen-inputs)). After the
run, one sentence of `implementer.md` changed, so that the recommended form
matches the allowlist: `npm ci --prefix <package>` and `npm run <script>
--prefix <package>`, with the subcommand first. The `.claude/agents/README.md`
Status paragraph was also updated after the run, from the doc-writer's text.
Both files therefore no longer match their pre-run hashes; the run-2 versions
are in commit `6e848dc`.

Not settled by this pair, for a later run: whether an inline diff is cheaper
than a path for the opus reviewers (O6 helped the wrappers and hurt the
architecture-reviewer), and whether the planner's drop repeats.

## 9. Subscription usage and billed calls

| Item | Sessions | Tokens | API-equivalent USD | Billed |
| ---- | -------: | -----: | -----------------: | -----: |
| Run 1 (PR #81) | 11 | 5,545,586 | 5.71 | 0 |
| Run 2 | 9 | 3,783,578 | 4.20 | 0 |
| Run 2, supplementary web-research probe | 2 | 299,686 | 0.28 | 0 |

Every session ran on the owner's Claude subscription login (`claude.ai`), with
no API key in the environment. This is real subscription usage, not free; the
dollar column is a list-price estimate, not a charge. No paid or billed API
call was made in either run. The orchestrating sessions' own tokens are not
in these figures.

