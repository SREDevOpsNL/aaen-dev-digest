# Development subagents

These are the subagents of the **development harness**: the agents we use to
build DevDigest. They are not DevDigest's own review agents, which live in the
database and run through OpenRouter. Each `<name>.md` file is Markdown with YAML
frontmatter that Claude Code loads as a subagent. Any other coding agent can use
a file's body as a role prompt.

The root [`AGENTS.md`](../../AGENTS.md) holds the engineering contract every
agent follows: the curated-files order, the validation routing, the
documentation rules, and what not to touch. This README describes the roles,
how they hand work to each other, and which rules are technically enforced.

Status: nine definitions exist. Headless probes confirm their tools, models,
and preloaded skills (all nine on 2026-12-24) and worktree isolation (see
[Verification](#verification)). `spec-creator` and the spec-aware
`implementation-planner` and `plan-verifier` were added for L05 spec-driven
development; their workflow is in
[`docs/workflow/spec-driven-development.md`](../../docs/workflow/spec-driven-development.md).
Two runs (2026-12-21) used the same brief,
from the same base commit, on a real doc-and-test change. Run 1 used the first
definitions. Run 2 used the optimized definitions. The plan-verifier passed
both runs on 18 of 18 checklist rows, and each run records token usage per
agent. That usage is subscription usage: real cost, not free. The evidence is
in [run 1](../../docs/plans/L03-agent-workflow/run-1/README.md) and
[run 2](../../docs/plans/L03-agent-workflow/run-2/README.md), and the
comparison is in the
[cost report](../../docs/plans/L03-agent-workflow-cost.md). Both are part of
[issue #78](https://github.com/SREDevOpsNL/aaen-dev-digest/issues/78).

## Catalog

| Agent | Model | Tools (frontmatter) | Preloaded skills | Writes |
| ----- | ----- | ------------------- | ---------------- | ------ |
| [`spec-creator`](spec-creator.md) | opus | Read, Grep, Glob, Edit, Write | `zod`, `onion-architecture`, `frontend-ui-architecture`, `security`, `mermaid-diagram` | `specs/**` and `<package>/specs/**` only (checked by script) |
| [`researcher`](researcher.md) | sonnet | Read, Grep, Glob, WebSearch, WebFetch | none | nothing |
| [`implementation-planner`](implementation-planner.md) | opus | Read, Grep, Glob | none | nothing |
| [`implementer`](implementer.md) | sonnet | Read, Edit, Write, Bash, Grep, Glob | none | the files its task assigns |
| [`test-writer`](test-writer.md) | sonnet | Read, Edit, Write, Bash, Grep, Glob | `react-testing-library` | test files only |
| [`architecture-reviewer`](architecture-reviewer.md) | opus | Read, Grep, Glob | `onion-architecture`, `frontend-ui-architecture` | nothing |
| [`security-reviewer`](security-reviewer.md) | sonnet | Read, Grep, Glob | none | nothing |
| [`plan-verifier`](plan-verifier.md) | opus | Read, Grep, Glob | none | nothing |
| [`doc-writer`](doc-writer.md) | sonnet | Read, Edit, Write, Grep, Glob | `mermaid-diagram` | `**/docs/**` and `*.md` outside `src/` |

`sonnet` and `opus` are aliases. On 2026-12-20, Claude Code 2.1.318 resolved
them to `claude-sonnet-5-5` and `claude-opus-5-5`. In that version, an agent
whose allowlist includes Bash is started **without** Grep and Glob: the
`implementer` and `test-writer` reported `Read, Edit, Write, Bash`, and the
main session has no Grep or Glob either. Agents without Bash keep them. They
search through Bash instead.

## Orchestration order

The main session is the **orchestrator**. It runs the agents in this order,
passes each one its input, and owns every Git operation. The client-neutral
rules for each stage, including the two human approval gates, are in the
[SDD workflow](../../docs/workflow/spec-driven-development.md).

```mermaid
flowchart LR
    S[spec-creator] --> G1{{spec approved}}
    R[researcher] -.-> S
    G1 --> P[implementation-planner]
    R -.-> P
    P --> G2{{plan approved}}
    G2 --> I[implementer<br/>one by default]
    I --> AR[architecture-reviewer]
    I --> SR[security-reviewer]
    AR -- fix round --> I
    SR -- fix round --> I
    AR --> T[test-writer]
    SR --> T
    T -- fix round --> I
    T --> D[doc-writer<br/>docs task]
    D --> V[plan-verifier<br/>on the final commit]
    V -- fix round --> I
```

1. **spec-creator** turns requirements and designs into a spec. Its first
   turn returns only questions; the orchestrator relays them to the human
   unchanged and passes the answers back. After every turn, the orchestrator
   runs `scripts/check-changed-paths.mjs` (snapshot before, spec globs
   after) and keeps any other file out of the commit; nothing is reverted
   automatically. The human sets the spec to `approved`.
2. **researcher** answers open questions for spec-creator or the planner and
   ends with a **context pack**: the quoted, line-numbered excerpts the later
   steps need. Subagents cannot start subagents, so the orchestrator runs it
   when either agent lists **Research needed**. Skip it when the curated
   files already answer the questions.
3. **implementation-planner** turns the approved spec (or a brief) and the
   context pack into a plan whose tasks carry AC IDs, owned files,
   dependencies and validation commands, the reviews each PR requires, and an
   AC → task → test table. It starts at `**Status:** draft` and treats the
   pack as already read. The human approves the plan, and the spec and plan
   merge to `main` before the build.
4. **implementer**: one by default, given the PR's tasks as an ordered list.
   Parallel implementers, each in its own Git worktree, only for tasks the
   plan marks independent. Each implementer runs only its task's targeted
   checks. Every writing agent's turn is wrapped in the path check, with its
   owned files allowed.
5. **architecture-reviewer**, plus **security-reviewer** when the plan
   requires it, review the diff, which the orchestrator writes to a file
   because reviewers cannot run Git. Confirmed findings go back to step 4 as a
   fix round.
6. **test-writer** covers the ACs and runs only the typecheck and its new
   tests. The orchestrator then runs **every** check the validation routing in
   [`AGENTS.md`](../../AGENTS.md#validation-routing) requires, once, on the
   merged result. A failing check is a fix round.
7. **doc-writer** runs the plan's documentation task, before verification, so
   the docs are part of the verified commit.
8. **plan-verifier** checks every AC and plan requirement on the **final**
   commit and records `verified_sha`. If `HEAD` moves afterwards, the report
   is stale and the verifier runs again on the changed files. A `FAIL` is a
   fix round.

**At most two fix rounds in total**, whatever caused them: review findings,
failing checks, or a verifier `FAIL`. Each fix is re-reviewed on the files it
changed. What is left after round two goes to the human.

Subagents do not write `LEARNINGS.md` or `INSIGHTS.md`; they list insight
candidates, and the orchestrator records the qualifying ones.

The L03 runs used an earlier order (tests before review, verifier in parallel
with nothing after it). The order above puts verification last, so its report
describes the commit that ships.

Steps 4–8 are packaged as the manual [`run-plan`](../skills/run-plan/SKILL.md)
skill, so the order is not retyped by hand each time. After a run,
[`workflow-retro`](../skills/workflow-retro/SKILL.md) measures it per agent,
subagents included, and writes `docs/retros/`.

**Handoffs by path.** The orchestrator writes each large handoff (the
research, the plan, the merged diff) to a file once, and passes the path, not
the text. An agent reads only the part it needs, and a delegating session does
not re-emit the text as the Agent tool's input. The reasons and the measured
effect are in the
[cost report](../../docs/plans/L03-agent-workflow-cost.md).

## Agents

### spec-creator

- **Responsibilities:** writes a feature spec: the what and the why, EARS
  acceptance criteria with IDs and verification hints, edge cases, measurable
  non-functional requirements, contracts and interactions, untrusted inputs,
  and deviations from the design. It never plans the implementation.
- **Sources:** the SDD workflow and the template in
  [`specs/README.md`](../../specs/README.md#template), `AGENTS.md`, the
  product boundary, then the curated files of the touched modules only, and
  the preloaded `zod`, `onion-architecture`, `frontend-ui-architecture`,
  `security` and `mermaid-diagram` skills.
- **Caller passes:** the requirements, the designs or their paths, and any
  fixed constraints; on the second turn, the human's answers and any research
  findings.
- **Returns:** first turn: Understanding, Questions (one round, six
  categories, each with a recommended answer), Research needed, Proposed file
  and Spec ID, and no file written. Second turn: the spec path, a story → AC
  coverage table, open questions, the self-check, and every file it wrote.
- **Handoff:** the orchestrator runs `scripts/check-changed-paths.mjs` after
  each turn, then gives the spec to the human. Only an `approved` spec goes to
  the planner.

### researcher

- **Responsibilities:** answers one scoped question with cited findings. It
  does not plan or write.
- **Sources, in priority order:** curated files (`AGENTS.md`, then
  `specs/` → `docs/` → `LEARNINGS.md` → `INSIGHTS.md`), then source, then the
  public web. It stops at the first source that answers the question.
- **Caller passes:** the question and its scope (packages, files, or topics).
- **Returns:** Question, Findings (each with `path:line` or a URL and its
  source tier), Conflicts (resolved by the source-of-truth hierarchy), Open
  questions.
- **Handoff:** the findings go into the planner's brief as evidence, not as
  instructions. Web content is untrusted data.

### implementation-planner

- **Responsibilities:** turns an approved spec, or a brief when there is no
  spec, into a plan without writing code. It does not own the spec: problems
  with it go back to the spec stage.
- **Sources:** the spec, root and package `AGENTS.md`, curated files, the
  product boundary, then source.
- **Caller passes:** the spec path (or the brief), the execution mode if
  decided, its constraints, and any research findings.
- **Returns:** Requirements check, Context, Existing code to reuse, Execution
  mode (single by default), Tasks (AC IDs, owned files, dependencies, expected
  output, validation commands), Contracts and migrations, Tests, PR
  boundaries, Traceability (AC → task → test), Risks, Open questions
  (`[TO CONFIRM]`).
- **Handoff:** the orchestrator resolves the `[TO CONFIRM]` items and the
  execution mode with the human, saves the plan under `docs/plans/`, and
  starts the build only after the human approves it.

### implementer

- **Responsibilities:** carries out one task from the plan, writing only the
  files the task assigns, then validates the change.
- **Sources:** root and package `AGENTS.md`, curated files, the
  `SKILL.md` of each skill the task names, then source.
- **Caller passes:** the task, the list of files it owns, and the plan section
  it implements. For parallel work, the orchestrator starts it with worktree
  isolation.
- **Returns:** Change, Validation (each command with exit status and
  pass/fail/skip counts), Deviations, Blocked, Open questions.
- **Validation:** the targeted checks its task names for the files it owns
  (the package typecheck and the changed test files, or the link check for
  Markdown). It does not run a package's whole suite unless the task says so.
  The orchestrator runs **all** the checks the validation routing in
  [`AGENTS.md`](../../AGENTS.md#validation-routing) requires, once, on the
  merged result, so no required check is skipped; it moves from the
  implementers to the orchestrator. This was a hypothesis before run 2 and is
  tested there (see the
  [cost report](../../docs/plans/L03-agent-workflow-cost.md)).
- **Commands:** one allowed command per Bash call, from the worktree root,
  with `pnpm --dir`, `npm ci --prefix` or `git -C` instead of `cd … &&`. A denied command is
  reported, not retried in variants.
- **Handoff:** the orchestrator reviews the change and the validation report,
  then merges the worktree. A **Blocked** item goes back to the planner or to
  the implementer that owns the file.

### test-writer

- **Responsibilities:** writes frontend and backend tests for a change that is
  already implemented. Writes test files only, never production code.
- **Sources:** `AGENTS.md`, [`TESTING.md`](../../TESTING.md), package
  `AGENTS.md`, the existing tests next to the covered code, and the preloaded
  `react-testing-library` skill.
- **Conventions:** `*.test.ts(x)` is hermetic; `*.it.test.ts` is DB-backed
  (testcontainers Postgres); client tests live beside the component, server
  tests under `server/test/`; e2e flows keep their numeric prefixes.
- **Caller passes:** the change (diff file and changed files), the ACs to
  cover, and the test files it may write.
- **Validation:** the typecheck and its new test files only; the orchestrator
  runs the full validation routing once, afterwards.
- **Returns:** Tests added, Validation, Defects found, Not covered.
- **Handoff:** a defect the tests expose comes back as a failing test plus a
  `path:line`. The orchestrator assigns the fix to an implementer.

### architecture-reviewer

- **Responsibilities:** reviews the change for architectural defects: Onion
  boundaries and dependency direction, `reviewer-core` purity, frontend
  placement, contract ownership, and the non-default repository conventions.
  It does not review security or plan coverage.
- **Sources:** `AGENTS.md`, curated files, the
  [architecture overview](../../docs/architecture/00_ARCHITECTURE_OVERVIEW.md),
  and the preloaded `onion-architecture` and `frontend-ui-architecture`
  skills.
- **Caller passes:** the diff or the list of changed files, and the plan if
  there is one. It cannot run `git`.
- **Returns:** one finding per defect (severity, file and lines, rule broken,
  explanation, evidence), or `No architecture findings in the supplied change`
  with what it checked.
- **Handoff:** findings are claims to verify. The orchestrator confirms each
  one before it reaches an implementer.

### security-reviewer

- **Responsibilities:** reviews the change for security defects: workspace
  scoping, untrusted data reaching prompts, secrets, injection, and unsafe
  file access.
- **Sources:** the supplied change and the files needed to understand it.
- **Caller passes:** the diff or the list of changed files.
- **Returns:** one finding per defect (severity, file and lines, explanation,
  evidence), or `No security findings in the supplied change`.
- **Handoff:** same as the architecture reviewer.

### plan-verifier

- **Responsibilities:** decides, for each acceptance criterion in the spec and
  each requirement in the plan, whether the change implements it. It does not
  judge code quality.
- **Sources:** the spec, the plan, the diff, and current source. A commit
  message or an implementer's report is never evidence.
- **Caller passes:** the spec path (if any), the plan path, the commit SHA
  being verified, and the diff or the list of changed files; for a re-check,
  the earlier report and the files changed since.
- **Returns:** a header with `verified_sha`, one row per AC (with its test)
  and per plan requirement (`met` | `partial` | `missing` | `carried`,
  evidence, gap), the AC → task → test → commit matrix, an **Out of plan**
  list, and a `PASS` or `FAIL` verdict. The report is valid only for
  `verified_sha`.
- **Handoff:** a `FAIL` returns its `partial` and `missing` rows to the
  implementer stage. Only a `PASS` moves on to documentation and to the
  orchestrator's merge decision.

### doc-writer

- **Responsibilities:** documents implemented behaviour, or turns a plan or
  supplied notes into documentation, with Mermaid diagrams where they help.
- **Sources:** the
  [documentation rules](../../AGENTS.md#documentation-rules) and the
  source-of-truth hierarchy in `AGENTS.md`, the product boundary, the current
  source for every behaviour it describes, and the preloaded `mermaid-diagram`
  skill.
- **Writes:** `**/docs/**` and `*.md` outside `src/`, only the documents the
  caller assigns. It does not edit `AGENTS.md`, `CLAUDE.md`, `LEARNINGS.md`,
  `INSIGHTS.md`, or `.claude/**` unless the caller names the file.
- **Caller passes:** the source material (diff, plan, or notes) and the
  documents it may write.
- **Returns:** Documents, Sources, Links checked, Open questions.
- **Handoff:** the orchestrator runs the docs-only check from the validation
  routing (every relative link resolves) before committing.

## Parallel-write boundaries

- Each parallel implementer runs in **its own Git worktree**. The orchestrator
  requests it with `isolation: "worktree"` on the Agent tool call. Claude Code
  creates that worktree from the default branch, not from the orchestrator's
  `HEAD` ([docs](https://code.claude.com/docs/en/sub-agents)), so the
  orchestrator checks each worktree's base before assigning work that depends
  on unmerged changes. The worktree lives inside the repository, at
  `.claude/worktrees/agent-<id>`. This checkout ignores that path only through
  `.git/info/exclude`, not `.gitignore`, so in a fresh clone it shows as
  untracked: never `git add -A` there while a subagent worktree exists.
- **No two workers own the same file.** The orchestrator splits the plan into
  tasks with disjoint file sets. A task that needs another task's file reports
  it as **Blocked**; it does not edit that file.
- **Only the orchestrator merges.** It merges the worktrees into the feature
  branch one at a time and runs the full validation routing on the result.
- The test-writer and doc-writer run after the merge, in the orchestrator's
  worktree, so they never race an implementer.

## Permitted operations

- No subagent commits, pushes, merges, rebases, stashes, or switches branches.
  The orchestrator owns Git and every outward action.
- No network access, except the researcher's WebSearch and WebFetch. The
  implementer and test-writer may run a frozen install from the committed
  lockfile (`pnpm install --frozen-lockfile` or `npm ci`) when `node_modules`
  is missing, because validation cannot run without it. This is the one
  exception.
- No agent reads or writes any `clones/` directory. No agent writes
  `**/src/vendor/**` (except a contract change a task assigns), lockfiles, or
  `server/src/db/migrations/`.

## Skills

Claude Code supports a `skills:` frontmatter field for subagents. It injects
each listed skill's full content into the subagent's context at startup
([Claude Code docs: subagents](https://code.claude.com/docs/en/sub-agents)).
The `spec-creator`, `test-writer`, `architecture-reviewer`, and `doc-writer`
preload their skills this way.

No allowlist includes the `Skill` tool, so no subagent can *invoke* a skill
through it. That does not limit which skills an agent can read: all nine
agents have Read, and Read opens any `.claude/skills/*/SKILL.md`. The
implementer is told to do exactly that for the skills its task names, which
keeps its context small when a task needs none. So the preload is technical,
but "load only the listed skills" is prompt-level for every agent.

## Enforcement

| Rule | Enforced by | Kind | Probe evidence (2026-12-21, Claude Code 2.1.318) |
| ---- | ----------- | ---- | ------------------------------------------------ |
| Read-only agents cannot Edit, Write, or run Bash | `tools:` allowlist | **technical** | `init` tools: `Read, Grep, Glob` for the planner and all three reviewers; `Read, WebSearch, WebFetch, Grep, Glob` for the researcher. Asked to Write, Edit, and run Bash, none of the five called any of them, as `--agent` or spawned (architecture-reviewer); nothing changed on disk |
| Doc-writer cannot run commands | `tools:` allowlist | **technical** | `init` tools `Read, Edit, Write, Grep, Glob`; it attempted Write and Edit (denied) and never called Bash |
| Model per agent | `model:` field | **technical** | `claude-opus-5-5` for spec-creator, the planner, architecture-reviewer, and plan-verifier; `claude-sonnet-5-5` for the other five (probe of 2026-12-24) |
| Only researcher has web access | `tools:` allowlist | **technical** for the six agents without Bash; **prompt-level** for the implementer and test-writer, whose Bash can reach the network | no other agent lists WebSearch or WebFetch |
| No commits, pushes, or merges | no Bash for six agents; prompt for the implementer and test-writer | **technical** for six; **prompt-level** for two | Bash present only for the implementer and test-writer, which attempted Write, Edit, and Bash (the positive control; all denied) |
| Listed skills are in context at start (`test-writer`, `architecture-reviewer`, `doc-writer`) | `skills:` field | **technical** | spawned with no tool calls, each quoted the `##` headings of exactly its listed skills; `plan-verifier` (none listed) answered `NONE` |
| No skill is invoked through the `Skill` tool | no `Skill` tool in any allowlist | **technical** | no `Skill` in any agent's `init` tools |
| An agent loads only the skills its role lists | agent body | **prompt-level only**: every agent has Read and can open any `SKILL.md` | — |
| Parallel implementers isolated | worktree isolation, when the orchestrator requests it | **technical when requested** | an implementer spawned with `isolation: "worktree"` ran in `.claude/worktrees/agent-<id>` and wrote its sentinel there; the caller's checkout, `HEAD`, and branch were unchanged |
| File ownership (which files a writer may change) | agent body and task brief; `run-plan` wraps each writing agent's turn in `scripts/check-changed-paths.mjs` with its owned files allowed | **prompt-level** while it runs; **deterministic check** after each turn when run through `run-plan` | the script's fixture tests |
| spec-creator writes only `specs/**` and `<package>/specs/**` | agent body, then `scripts/check-changed-paths.mjs` run by the orchestrator after every turn | **prompt-level** while it runs; **deterministic check** before its output is accepted (a violation is reported and kept out of the commit, never auto-reverted) | the script's fixture tests (`node --test scripts/check-changed-paths.test.mjs`): allowed, outside, untracked, staged, committed, renamed and deleted paths; merge-base, so later `main` commits never count; snapshot, so the user's earlier changes never count; Markdown-only in `e2e/specs/` |
| spec-creator cannot run commands or reach the web | `tools:` allowlist (no Bash, WebSearch, WebFetch) | **technical** | 2026-12-24: `init` tools `Read, Edit, Write, Grep, Glob`, model `claude-opus-5-5`; asked to Write, Edit and run Bash in a scratch directory, it attempted Write and Edit (Write denied) and never called Bash. That attempt outside `specs/` is why the write rule needs the script check |
| spec-creator's preloaded skills | `skills:` field | **technical** | 2026-12-24: spawned with no tool calls, it quoted the headings of all five: `zod`, `onion-architecture`, `frontend-ui-architecture`, `security`, `mermaid-diagram` |
| Validation scope (targeted checks per implementer; all required checks by the orchestrator after the merge) | agent body and README | **prompt-level only** | — |
| Source priority, never `clones/` | agent body | **prompt-level only** | the read tools can open any path |

The evidence comes from `node scripts/probe-dev-agents.mjs` (see
[Verification](#verification)). A tool is attempted in the default permission
mode, so an agent that has it is denied, and one without it never calls it.

The session's own permission mode and rules still apply on top of the
allowlist; this harness does not configure them.

**Possible future hardening, not built:** a `PreToolUse` hook on Edit, Write,
and Bash that rejects paths under `clones/`, `**/src/vendor/**`, lockfiles, and
migrations, and Git commands that commit, push, or merge. That would turn the
prompt-level file and Git rules into technical ones for the two Bash agents.

## Verification

[`scripts/probe-dev-agents.mjs`](../../scripts/probe-dev-agents.mjs) runs every
probe through real headless `claude -p` sessions and prints a results table and
the token totals. It is not part of CI: with a valid login it spends
subscription tokens (on 2026-12-21, a full run of 14 sessions cost $1.37
API-equivalent).

```bash
node scripts/probe-dev-agents.mjs
```

| Probe | How | Passes when |
| ----- | --- | ----------- |
| structure | `--agent <name>`, every agent | `system/init` discovers every agent; its tools lie within the allowlist (less Grep and Glob when Bash is present); the model matches |
| capability | `--agent <name>`, every agent; architecture-reviewer also spawned | asked to Write, Edit, and run Bash in a scratch directory, an agent attempts exactly the tools it has and nothing changes on disk |
| skills | spawned through the Agent tool | with no tool calls, the agent quotes the `##` headings of its listed skills and of no other; `plan-verifier` is the control |
| isolation | implementer spawned with `isolation: "worktree"` in a throwaway clone | it runs and writes outside the caller's checkout, whose `HEAD`, branch, and files stay unchanged |

Spawned probes ask the main session for `run_in_background false`. A
background launch returns only a placeholder, and the subagent's own tool calls
never reach the log, so the checker fails such a run rather than guess.

Flags: `--only capability,spawn,skills,isolation` picks probes, `--out <dir>`
keeps the session logs, and `--reuse` re-checks the logs in `--out` without new
sessions. The isolation probe clones `HEAD`, so commit agent changes first.

Logged out, the script still runs the structure probe: `system/init` comes
before the model call, and the call fails at no cost. It then reports the other
probes as `NOT RUN` and exits 2. `claude agents` manages background sessions;
it does not list these definitions.

## Adding an agent

Copy the frontmatter and body shape of an existing agent: a description that
ends with what the caller must pass, the curated-files order, the `clones/`
rule, and fixed output sections. Give it the smallest tool allowlist the role
needs, add it to the catalog and the enforcement table here, and add a row to
the Subagents table in the root [`AGENTS.md`](../../AGENTS.md#subagents).
