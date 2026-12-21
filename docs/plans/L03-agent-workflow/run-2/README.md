# L03 agent workflow — run 2 (PR C)

The comparable rerun of [run 1](../run-1/README.md) with the optimized agent
definitions. The analysis and the list of changes (O1–O7) are in the
[cost report](../../L03-agent-workflow-cost.md), written before this run.

## Frozen inputs

Recorded and committed before any run-2 agent ran.

| Input | Value |
| ----- | ----- |
| Base commit | `11723c3108e7b8a390bffde9dbbe72e64b360eb1`, the same as run 1 |
| Task brief | [`../TASK-BRIEF.md`](../TASK-BRIEF.md), SHA-256 `6a509f1ae0de9c917252cc353ed5b63e9b8b33dd66ec2f1fa9f9fe4f814741c5`, the same as run 1 |
| Acceptance checklist | [`../ACCEPTANCE-CHECKLIST.md`](../ACCEPTANCE-CHECKLIST.md), SHA-256 `d6f4d2ab8a7ea67e657b8b61052853d066adfb26ac4510e692232d78b76b90dc`, the same as run 1 |
| Claude Code | 2.1.318, the same as run 1; login `claude.ai` subscription, no `ANTHROPIC_API_KEY` |
| Models | unchanged `model:` fields: opus for the planner, architecture-reviewer and plan-verifier, sonnet for the other five; wrapper `--model sonnet` |
| Launch | [`run-agent.sh`](run-agent.sh): run 1's script with only the directory changed |

Agent definitions used, overlaid on the base commit (SHA-256):

| File | SHA-256 | Changed in this PR |
| ---- | ------- | ------------------ |
| `.claude/agents/README.md` | `473f314a51ede974228e4cb9c7f98be2c6255714426f4e205bbe883b90731a9a` | yes (orchestration notes) |
| `.claude/agents/implementation-planner.md` | `5b9d0478b4247f0ce8d86dd7291d3292539e0a33640a858e95fdbe53fa903990` | yes (O1, O2, O3) |
| `.claude/agents/implementer.md` | `e70bf7c8b04ef634bab14f5af30ee2de8221f07ca2b46335cb114defab67d8cb` | yes (O4, O5) |
| `.claude/agents/plan-verifier.md` | `a3fb6fe46e00bd4c4d5878ff58fdb8ba1f7c37c9a8e31429652de3d8588acc44` | yes (O7) |
| `.claude/agents/researcher.md` | `5357983f760b7d55a4f2309e7066726c7b2310e5f7c24a25e6b3164ea901b096` | yes (O1) |
| `.claude/agents/architecture-reviewer.md` | `5e34ddc34d31fed629ba56631980eecbaebfbb44ee39bc230e58db8997ecf19e` | no |
| `.claude/agents/security-reviewer.md` | `05b7475e194b58abc7fb5f7200f793c79752fb3c2e72b72b5fc22f3f319f7123` | no |
| `.claude/agents/test-writer.md` | `601ac9b31880d45aabcc473bfc338e2644595d730bb43b52bd9a65b2dc1caa08` | no |
| `.claude/agents/doc-writer.md` | `0cc954f06ae5830a6bac43e79d5b97f20a0e9bee995b96d0e83dd97255d8d045` | no |

## Where it ran

`origin/main` now holds run 1's result (`9dd74e9`), and Claude Code creates an
isolated subagent worktree from the remote default branch. A worktree of this
repository would therefore have started the parallel implementers from run 1's
finished change. So run 2 ran in a throwaway clone whose `origin` is a local
bare mirror with `main` set to `11723c3` and pushes disabled. The orchestrator
worked in a worktree of that clone (`.claude/worktrees/l03-run2`, branch
`run2`), as run 1 worked in a worktree of this repository, so the subagent
worktrees again sat outside the session's directory. The frozen brief,
checklist and the definitions above were committed there as `8d77c2b` on top
of `11723c3`.

## How the agents were run

As in run 1: each step was a headless `claude -p --model sonnet` session in
the orchestrator's worktree, started by [`run-agent.sh`](run-agent.sh), that
delegated to the named subagent through the Agent tool with
`run_in_background: false`. Every subagent's `meta.json` records
`"requestShape": "foreground"`. Implementers ran with `isolation: "worktree"`
and `--permission-mode acceptEdits`; T1 and T3 ran at the same time, and T2
ran after them, alone, as in run 1. The doc-writer ran with `acceptEdits`, as
in run 1. On 2026-12-21, steps ran from 15:29 to 15:49 UTC.

Differences from run 1's launch, all recorded before or at the step:

- **Handoffs by path (O6):** the planner, both reviewers and the
  plan-verifier ran with `--add-dir <scratch>/handoff`, which holds the
  research, the plan, the plan tasks and the merged diff.
- **Implementers (O5):** every implementer got `--add-dir <scratch>/work` (run
  1 gave it only to T2), and the run-1 Bash allowlist gained five entries:
  `git -C * status *`, `git -C * diff *`, `git -C * rev-parse *` and
  `rm [-f] server/test/zz-forced*`. Nothing else in the allowlist changed
  ([`prompts/`](prompts/) holds every step's text).
- **Step 05 (test-writer) was skipped (O7).** The plan assigned it no work:
  "Part A is itself a test change. No production behaviour changes, so there
  is nothing new to cover."
- **Three implementers, not four (O3).** The planner put all Part C edits in
  one task (T3), where run 1 had T3 (server and HW2 docs) and T4
  (agent-browser pin).

## Per-agent results

| # | Agent | Model | Output summary | Report |
| - | ----- | ----- | -------------- | ------ |
| 1 | researcher | sonnet-5-5 | answered run 1's five questions with `path:line`, and added a context pack of quoted lines for every file the later steps edit or rely on | [01](reports/01-researcher.md) |
| 2 | implementation-planner | opus-5-5 | three tasks with disjoint files (T1 runbook test, T2 `llm-abort` investigation, T3 all of Part C); listed each file it opened beyond the pack and why; nothing for the test-writer or doc-writer; four open questions | [02](reports/02-implementation-planner.md) |
| 3 | implementer T1 | sonnet-5-5 | `x3` returns `stdout`, `stderr` and `signal`; `describeLifecycles` attached to all four assertions of both "12." tests; forced failure shown; runbook file 43/43; its own typecheck failed (see below) | [03-T1](reports/03-implementer-T1.md) |
| 3 | implementer T3 | sonnet-5-5 | guide, both rate-limit docs, six agent-browser pins; `bash -n`, the instruction verifier and the runbook file pass | [03-T3](reports/03-implementer-T3.md) |
| 4 | implementer T2 | sonnet-5-5 | 48 runs with run 1's caps and both installs; **one `llm-abort` failure captured** (R3), below the threshold; no change | [04-T2](reports/04-implementer-T2.md), [investigation](llm-abort-investigation.md) |
| 5 | test-writer | — | skipped under O7 | — |
| 6 | architecture-reviewer | opus-5-5 | no findings; checked every doc claim against source; noted other stale `app.ts` anchors as out of scope | [06a](reports/06-architecture-reviewer.md) |
| 6 | security-reviewer | sonnet-5-5 | no findings; listed two claims it did not trace (the 10/min figure, the `DEVDIGEST_EXPERIMENT_*` name) | [06s](reports/06-security-reviewer.md) |
| 7 | plan-verifier | opus-5-5 | **PASS**, 18 of 18 rows met ([table](plan-verifier.md)) | [07](reports/07-plan-verifier.md) |
| 8 | doc-writer | sonnet-5-5 | its Edit was denied, as in run 1; it returned the Status paragraph, which the orchestrator applied in this PR | [08](reports/08-doc-writer.md) |

The merged implementer diff is [`implementation.diff`](implementation.diff).
It is kept here as evidence and is **not** applied to this repository's
files, which already hold run 1's result.

### Claims the orchestrator checked

- **implementer T1:** it added a `signal` field to `x3` and the report,
  although the orchestrator's decision, the same as run 1's, said "add no
  signal". It followed the plan text instead of the decision. The plan-verifier
  listed it as out of plan; it changes no assertion. Recorded as a quality
  observation, not fixed, because run 2's code is not merged.
- **implementer T1:** its `pnpm --dir server typecheck` exited 2 in its own
  worktree, because its `npm --prefix reviewer-core ci` was denied. The O5
  text recommends `npm --prefix`, but the unchanged allowlist permits only
  `npm ci*`: the definition and the allowlist disagreed. T2, told `npm ci
  --prefix reviewer-core`, installed both. The orchestrator's typecheck on
  the merged result passes ([`validation.md`](validation.md)).
- **implementer T3:** it said it ran no full link check. The orchestrator's D2
  check found 0 broken links in the changed files.
- **implementer T2:** the failure it reported is in
  [`logs/llm-abort/R3-1-3.log`](logs/llm-abort/R3-1-3.log) at lines 390–412,
  as quoted; its worktree held no change.
- **architecture-reviewer** (the operator guide's "the X3 block's own
  `authorize` call takes both locks"): the orchestrator read the guide's X3
  block. It takes `authorization.lock` and then calls `cli.ts authorize`, which
  takes `authorize.lock`.
- **plan-verifier:** its evidence citations for A4, A5, B1, D2 and D3 point at
  lines that exist in the committed logs.

### Enforcement observed in this run

- T2 again called `Monitor`, which is not in its allowlist; the call failed.
- No subagent ran `git commit`, `push`, `merge`, `stash` or `add`. The
  orchestrator made every commit in the run-2 clone.
- Both parallel implementers reported `HEAD` = `11723c3`, the base, because
  the clone's remote default branch was set to it.
- Denied calls fell from 29 in run 1 to 3: T1's `npm --prefix`, one compound
  `sed` in T2, and the doc-writer's Edit under `.claude/`.

## Token usage

Counted exactly as in run 1: each subagent's own transcript (one count per
API message id) and each session's `result.modelUsage`; the wrapper is the
session total minus its subagent. Raw numbers: [`usage.json`](usage.json).
The comparison with run 1 is in the
[cost report](../../L03-agent-workflow-cost.md).

<!-- usage-table -->
| Step | Agent | Model | Input | Output | Cache read | Cache write | Total | Tool calls | Denied | Wall time |
| ---- | ----- | ----- | ----: | -----: | ---------: | ----------: | ----: | ---------- | -----: | --------: |
| 01 | researcher | sonnet-5-5 | 16 | 16,164 | 150,502 | 49,871 | 216,553 | Read 15, Grep 11 | 0 | 115 s |
| 02 | implementation-planner | opus-5-5 | 22 | 24,718 | 425,685 | 68,710 | 519,135 | Read 15, Grep 9, Glob 1 | 0 | 242 s |
| 03 | implementer T1 (runbook diagnostics) | sonnet-5-5 | 30 | 6,141 | 372,292 | 41,395 | 419,858 | Bash 15, Read 2, Edit 3 | 1 | 103 s |
| 03 | implementer T3 (all docs and the agent-browser pin) | sonnet-5-5 | 16 | 6,179 | 160,936 | 23,390 | 190,521 | Bash 11, Read 4, Edit 9 | 0 | 72 s |
| 04 | implementer T2 (llm-abort investigation) | sonnet-5-5 | 44 | 8,192 | 477,928 | 31,569 | 517,733 | Bash 16, Read 5, Write 1, Edit 3, Monitor 1 | 1 | 332 s |
| 06 | architecture-reviewer | opus-5-5 | 20 | 5,647 | 262,752 | 42,334 | 310,753 | Read 5, Grep 9 | 0 | 58 s |
| 06 | security-reviewer | sonnet-5-5 | 6 | 2,020 | 34,978 | 24,972 | 61,976 | Read 2, Grep 3 | 0 | 22 s |
| 07 | plan-verifier | opus-5-5 | 28 | 11,506 | 474,040 | 63,171 | 548,745 | Read 14, Glob 1, Grep 12 | 0 | 111 s |
| 08 | doc-writer | sonnet-5-5 | 8 | 2,902 | 81,970 | 34,122 | 119,002 | Read 4, Glob 2, Edit 1 | 1 | 27 s |
| | **all agents** | | **190** | **83,469** | **2,441,083** | **379,534** | **2,904,276** | | | **18 min** |

Delegation wrappers (one sonnet-5-5 main session per step, 9 sessions): input 36, output 13,091, cache read 612,722, cache write 253,453, total 879,302.

API-equivalent estimate for all 9 sessions (agents plus wrappers), as Claude Code reports it at list price: **$4.20**. Billed API calls: **none** (0).
<!-- /usage-table -->

"Wall time" is each session's own duration; the total is their sum.

**Billing.** Every session ran on the owner's Claude subscription login
(`authMethod: claude.ai`), with no API key in the environment, so this is
real subscription usage, not free. The dollar figure is Claude Code's
list-price estimate, not a charge. No paid or billed API call was made: the
tests that touch provider SDKs point them at a loopback server with the key
`test-key`.

## Supplementary: the researcher's web research

Neither run used the web, so one extra question tested the researcher's
internet research, outside the comparison: Vitest 2.1's default pool and
isolation, which T2 had stated without a source
([prompt](prompts/09-researcher-web.txt)).

- **First attempt:** WebSearch and WebFetch were denied, because a headless
  session in the default permission mode cannot approve them. The researcher
  reported the denial and labelled its answer as unverified memory
  ([09a](reports/09a-researcher-web-denied.md)).
- **Second attempt,** with `--allowedTools WebSearch WebFetch`: it fetched
  `https://v2.vitest.dev/config/` and cited it for `pool` `'forks'` and
  `isolate` `true`, with the repository lines for the config and lockfile
  ([09b](reports/09b-researcher-web.md)). The orchestrator did not re-fetch
  the page.

Usage, both sessions: 299,686 tokens, $0.28 API-equivalent
([`usage-web-probe.json`](usage-web-probe.json)). It is not in the table
above or in the run-2 totals.

## Files

- [`validation.md`](validation.md): the orchestrator's run of every check (A4, A5, D2, D3).
- [`llm-abort-investigation.md`](llm-abort-investigation.md): Part B (B1, B2).
- [`plan-verifier.md`](plan-verifier.md): the per-requirement table.
- [`implementation.diff`](implementation.diff): the merged implementer change, evidence only.
- [`prompts/`](prompts/): the exact text each step delegated; [`reports/`](reports/): each agent's final report, verbatim apart from scratch paths.
- [`logs/`](logs/): test, link and instruction-check output, and the T2 matrix.
- [`run-agent.sh`](run-agent.sh): the wrapper (`$SCRATCH` stands for the session scratch directory).

