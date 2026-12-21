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

<!-- results -->
