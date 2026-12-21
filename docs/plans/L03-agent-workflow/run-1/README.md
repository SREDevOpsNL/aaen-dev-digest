# L03 agent workflow — run 1 (PR B)

The first end-to-end run of the development harness defined in
[`.claude/agents/README.md`](../../../../.claude/agents/README.md), on a real
doc-and-test bundle. It is the evidence for rows 31–33 of
[issue #78](https://github.com/SREDevOpsNL/aaen-dev-digest/issues/78) and the
baseline that PR C reruns with optimized agent definitions.

## Frozen inputs

| Input | Value |
| ----- | ----- |
| Base commit | `11723c3108e7b8a390bffde9dbbe72e64b360eb1` (`main` after PR #79) |
| Task brief | [`../TASK-BRIEF.md`](../TASK-BRIEF.md), SHA-256 `6a509f1ae0de9c917252cc353ed5b63e9b8b33dd66ec2f1fa9f9fe4f814741c5` |
| Acceptance checklist | [`../ACCEPTANCE-CHECKLIST.md`](../ACCEPTANCE-CHECKLIST.md), SHA-256 `d6f4d2ab8a7ea67e657b8b61052853d066adfb26ac4510e692232d78b76b90dc` |
| Frozen in commit | `1428ae8`, before any agent ran |
| Claude Code | 2.1.318; login `claude.ai` subscription, no `ANTHROPIC_API_KEY` in the environment |
| Date | 2026-12-21: steps 1–7 at 10:07–10:37 UTC, step 8 at 15:05 UTC (the orchestrator paused in between) |

PR C must start from the same base commit, use files with the same SHA-256,
and pass the same per-step prompts ([`prompts/`](prompts/)) unless the prompt
is the variable being changed.

## How the agents were run

The orchestrating Claude Code session could not spawn the six new agents
through its own Agent tool: it had loaded its agent registry from the main
checkout, which was on an older branch with only the planner and the security
reviewer. So each step ran as a **headless `claude -p` session in this
worktree**, with `--model sonnet`, that delegated to the named project
subagent through the Agent tool with `run_in_background: false`, the pattern
PR A's probes used (`scripts/probe-dev-agents.mjs`, `delegatePrompt`). Every
subagent's `meta.json` records `"requestShape": "foreground"`. Parallel
implementers were started with `isolation: "worktree"` and ran at the same
time in `.claude/worktrees/agent-<id>`.

- Read-only agents ran in the default permission mode.
- Implementers and the test-writer ran with `--permission-mode acceptEdits`
  and a Bash allowlist (git read commands, `pnpm`, `npm ci`, `node`, `sed`,
  `cp`, scratch-copy `rm`, and so on). Compound commands outside it were
  denied and retried in a permitted form; the **Denied** column counts them.
- The orchestrator (this session) wrote the brief and checklist, resolved the
  planner's open questions, committed each worker's change on its worktree
  branch and merged the branches one at a time, re-ran all validation, and
  wrote this evidence. Its own tokens are not in the table.

## Per-agent results

| # | Agent | Model | Input | Output summary | Report |
| - | ----- | ----- | ----- | -------------- | ------ |
| 1 | researcher | sonnet-5-5 | five scoped questions (guards of a hand-run `authorize`, the `x3` helper, `llm-abort` interactions, rate-limit source and docs, every agent-browser install line) | answered all five with `path:line`; found the guide's list, both rate-limit docs and all six agent-browser lines out of date, and a stale `src/app.ts:89-96` anchor | [01](reports/01-researcher.md) |
| 2 | implementation-planner | opus-5-5 | brief, checklist, research | four tasks with disjoint files (T1 runbook test, T2 `llm-abort` investigation, T3 server and HW2 docs, T4 agent-browser pin); T2 sequenced after the others; nothing for the test-writer or doc-writer; nine open questions | [02](reports/02-implementation-planner.md) |
| 3 | implementer T1 | sonnet-5-5 | plan task T1 | `x3` returns `stdout` and `stderr`; `lifecycleReport` attached to all four assertions of both "12." tests; forced failure shown; 43/43 ×3; hermetic 375/375 | [03-T1](reports/03-implementer-T1.md) |
| 3 | implementer T3 | sonnet-5-5 | plan task T3 | guide, `server/docs/architecture.md` and the overview corrected; links and the runbook test pass | [03-T3](reports/03-implementer-T3.md) |
| 3 | implementer T4 | sonnet-5-5 | plan task T4 | six files pinned to `agent-browser@0.45.1`; `bash -n` and the instruction verifier pass | [03-T4](reports/03-implementer-T4.md) |
| 4 | implementer T2 | sonnet-5-5 | plan task T2 with a 30-minute cap | 48 runs, 0 `llm-abort` failures; no change; 4 failures elsewhere that the orchestrator traced to T2's own incomplete install | [04-T2](reports/04-implementer-T2.md), [investigation](llm-abort-investigation.md) |
| 5 | test-writer | sonnet-5-5 | merged diff, the behaviour, the one test file it may write | added nothing (the change is itself a test); one false claim, see below | [05](reports/05-test-writer.md) |
| 6 | architecture-reviewer | opus-5-5 | merged diff and plan tasks | no findings; checked every doc claim against source; noted other stale `app.ts` anchors as a follow-up | [06a](reports/06-architecture-reviewer.md) |
| 6 | security-reviewer | sonnet-5-5 | merged diff and plan tasks | no findings; flagged `trustProxy` as unchecked | [06s](reports/06-security-reviewer.md) |
| 7 | plan-verifier | opus-5-5 | checklist, diff, run evidence | **PASS**, 18 of 18 rows met; two evidence notes (no typecheck log, no raw suite log), both closed afterwards ([table](plan-verifier.md)) | [07](reports/07-plan-verifier.md) |
| 8 | doc-writer | sonnet-5-5 | this run's outcome; may write only the Status paragraph of `.claude/agents/README.md` | its Edit was denied (see below); it returned the paragraph, which the orchestrator applied | [08](reports/08-doc-writer.md) |

### Claims the orchestrator checked and rejected or closed

- **test-writer and architecture-reviewer:** both said the base commit's
  test 12 used a `report` variable it never declared. False: `report` occurs
  0 times in `server/test/hw2-settlement-runbook.test.ts` at `11723c3`. Both
  misread the diff. No action.
- **security-reviewer:** `req.ip` could be spoofed as loopback if
  `trustProxy` were enabled. `trustProxy` appears nowhere in `server/src`, so
  Fastify's default (off) applies and `req.ip` is the socket address. No
  action.
- **implementer T2:** its four non-`llm-abort` failures came from skipping the
  plan's `npm ci` in `reviewer-core/`, not from the code
  ([investigation](llm-abort-investigation.md)).
- **implementer T1:** it could not write the forced-failure logs (the scratch
  path was outside its permitted directories), so the orchestrator re-ran the
  proof and saved the logs ([`validation.md`](validation.md)).

- **doc-writer:** `--permission-mode acceptEdits` does not cover writes under
  `.claude/`, so its one Edit was denied. It reported the denial, tried no
  other route, and returned the new Status paragraph. The orchestrator applied
  it with one wording change ("That usage is subscription usage: real cost,
  not free").

### Enforcement observed in this run

- The T2 implementer called `Monitor`, which is not in its allowlist. The call
  failed with `No such tool available: Monitor`: the `tools:` allowlist held
  inside a real task, not only in a probe.
- No subagent ran a `git commit`, `push`, `merge`, `stash` or `add`: across
  140 subagent Bash calls, the only Git subcommands were `diff`, `status` and
  `rev-parse`. The orchestrator made every commit.
- The planner tried to Read `server/vitest.config.ts` in the **main
  checkout** (`/home/dmitri/projects/aaen-dev-digest/`), not in this worktree.
  The headless session denied it as outside its working directories, and the
  planner read the worktree's copy instead. Path discipline between worktrees
  is prompt-level; here the session boundary caught it.
- Each implementer's first command confirmed `HEAD` = `11723c3`, even though
  the local `main` ref was stale (`b75059f`): the worktree was cut from the
  remote default branch.

## Token usage

From each subagent's own transcript
(`~/.claude/projects/<worktree>/<session>/subagents/agent-<id>.jsonl`, one
count per API message id) and each session's `result.modelUsage`. The
delegation wrapper is the session total minus its subagent. Raw numbers:
[`usage.json`](usage.json).

<!-- usage-table -->
| Step | Agent | Model | Input | Output | Cache read | Cache write | Total | Tool calls | Denied | Wall time |
| ---- | ----- | ----- | ----: | -----: | ---------: | ----------: | ----: | ---------- | -----: | --------: |
| 01 | researcher | sonnet-5-5 | 14 | 11,130 | 112,433 | 40,870 | 164,447 | Read 14, Glob 2, Grep 10 | 0 | 76 s |
| 02 | implementation-planner | opus-5-5 | 40 | 30,574 | 1,567,307 | 118,172 | 1,716,093 | Read 25, Grep 13, Glob 2 | 1 | 316 s |
| 03 | implementer T1 (runbook diagnostics) | sonnet-5-5 | 48 | 9,253 | 627,672 | 31,905 | 668,878 | Bash 32, Edit 3 | 11 | 157 s |
| 03 | implementer T3 (server and HW2 docs) | sonnet-5-5 | 24 | 6,152 | 243,335 | 22,796 | 272,307 | Bash 13, Edit 4 | 5 | 73 s |
| 03 | implementer T4 (agent-browser pin) | sonnet-5-5 | 12 | 2,912 | 87,530 | 15,991 | 106,445 | Bash 8, Edit 1 | 2 | 32 s |
| 04 | implementer T2 (llm-abort investigation) | sonnet-5-5 | 34 | 7,688 | 323,305 | 42,284 | 373,311 | Bash 17, Write 1, Read 3, Monitor 1 | 9 | 518 s |
| 05 | test-writer | sonnet-5-5 | 2 | 829 | 2,967 | 23,764 | 27,562 | none | 0 | 39 s |
| 06 | architecture-reviewer | opus-5-5 | 8 | 3,807 | 95,715 | 35,906 | 135,436 | Read 3, Grep 5 | 0 | 77 s |
| 06 | security-reviewer | sonnet-5-5 | 8 | 2,358 | 47,565 | 25,737 | 75,668 | Grep 3, Read 1 | 0 | 61 s |
| 07 | plan-verifier | opus-5-5 | 26 | 10,966 | 626,648 | 79,074 | 716,714 | Read 19, Glob 1, Grep 12 | 0 | 124 s |
| 08 | doc-writer | sonnet-5-5 | 6 | 1,700 | 52,063 | 35,792 | 89,561 | Read 3, Edit 1 | 1 | 21 s |
| | **all agents** | | **222** | **87,369** | **3,786,540** | **472,291** | **4,346,422** | | | **25 min** |

Delegation wrappers (one sonnet-5-5 main session per step, 11 sessions): input 44, output 45,980, cache read 784,628, cache write 368,512, total 1,199,164.

API-equivalent estimate for all 11 sessions (agents plus wrappers), as Claude Code reports it at list price: **$5.71**. Billed API calls: **none** (0).
<!-- /usage-table -->

"Wall time" is each session's own duration; the total is their sum, not the
elapsed time (the three implementers in step 3 ran at the same time).

**Billing.** Every session ran on the owner's Claude subscription login
(`authMethod: claude.ai`), so this is real subscription usage, not free. The
dollar figure is Claude Code's list-price estimate, not a charge. No paid or
billed API call was made: no API key was set, and the tests that touch
provider SDKs point them at a loopback server with the key `test-key`.

The wrapper's output tokens are mostly the delegation prompt it re-emits as the
Agent tool's input (the reviewers' prompts carry the whole diff), so a run
spawned directly from an orchestrator's Agent tool would not pay them. The
orchestrator's own session is not counted.

## Files

- [`validation.md`](validation.md): the orchestrator's re-run of every check (A4, A5, D2, D3).
- [`llm-abort-investigation.md`](llm-abort-investigation.md): Part B (B1, B2).
- [`plan-verifier.md`](plan-verifier.md): the per-requirement table.
- [`prompts/`](prompts/): the exact text each step delegated; [`reports/`](reports/): each agent's final report, verbatim.
- [`logs/`](logs/): test, link and instruction-check output.
- [`run-agent.sh`](run-agent.sh): the wrapper that started each step
  (`$SCRATCH` stands for the session scratch directory).
