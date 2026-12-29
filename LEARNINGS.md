# DevDigest — learnings

Cross-package guidance maintained by
[`engineering-insights`](.claude/skills/engineering-insights/SKILL.md). Apply it
unless current source contradicts it; then trust the source and add a dated
correction.

Module-local findings belong beside their subject —
[`client`](client/LEARNINGS.md) · [`server`](server/LEARNINGS.md) ·
[`reviewer-core`](reviewer-core/LEARNINGS.md) · [`e2e`](e2e/LEARNINGS.md).

## What Works

- **2026-10-07** — Root and nested `AGENTS.md` discovery is verified on the
  Windows **Claude Code CLI 2.1.278** and **Codex CLI 0.155.1** against the WSL
  repository opened through `\\wsl.localhost\Ubuntu-24.04\...`. Fresh sessions
  with no history and no file access (Claude: `--tools ""`, no MCP servers;
  Codex: read-only sandbox, event log showing no command execution) were asked
  for temporary sentinel values placed only in the instruction files. Started at
  the repository root, each reported the root `AGENTS.md` sentinel; started in
  `client/`, each reported both the root and the `client/AGENTS.md` sentinels.
  The sentinels were removed afterwards and never committed. Not verified: the
  Claude Desktop Code-tab GUI, and either CLI running natively inside WSL
  (neither is installed there). Method:
  [Agent environment](docs/ai-context/02_AGENT_ENVIRONMENT.md#verifying-instruction-discovery).

- **2026-10-08** — Correction to the 2026-10-07 `AGENTS.md` discovery entry:
  Claude Code was already installed inside WSL (npm global under nvm, 2.1.278),
  and the earlier "not installed" reading came from a non-interactive `bash -s`
  probe that had not loaded nvm. With nvm sourced, the WSL-native
  **Claude Code CLI 2.1.278** passes the same test: a fresh `claude -p` session
  with `--tools ""` and `--no-session-persistence`, whose `stream-json` log has
  zero `tool_use` events, reported the root sentinel when started at
  `/home/dmitri/projects/aaen-dev-digest` and both the root and
  `client/AGENTS.md` sentinels when started in `client/`. The sentinels were
  removed and `git diff` was empty afterwards. The WSL-native Codex CLI
  (`@openai/codex@0.155.1`, npm global under nvm) is installed but not logged
  in, so its discovery is still unverified. Evidence: `claude --version` and
  `codex --version` after `. "$NVM_DIR/nvm.sh"`; `codex login status` →
  `Not logged in`.

## What Doesn't Work

- **2026-09-17** — Editing `client/src/vendor/shared/` alone silently desyncs the
  client from the API: it is a hand-copy of the canonical
  `server/src/vendor/shared/`, there is no sync script, and five files already
  lag. Change the server copy first, then mirror. Evidence:
  `diff -rq server/src/vendor/shared client/src/vendor/shared` reports
  `adapters.ts`, `contracts/eval-ci.ts`, `contracts/knowledge.ts`,
  `contracts/productionize.ts` and `contracts/trace.ts` differ.

- **2026-09-17** — No package in this repository has ESLint — no config file, no
  `eslint` dependency, no `lint` script, and no lint step in any of the five
  workflows — so the `eslint-disable` comments in `client/src` suppress a rule
  that has never run, and nothing mechanically enforces hook deps or import
  direction. Do not assume a lint gate exists. Evidence:
  `client/src/lib/hooks/reviews.ts:212`,
  `client/src/app/agents/[id]/_components/AgentEditor/_components/ConfigTab/ConfigTab.tsx:39`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.tsx:52`.

- **2026-09-18** — The `.cursor/skills → ../.claude/skills` symlink is not checked
  in, so it is absent in a fresh clone and each developer has to create it to use
  the skills from Cursor. Evidence: `ls .cursor` → no such directory;
  `.claude/skills/README.md` now says so rather than asserting the link exists.

- **2026-09-21** — Do not treat the presence of active workflow files as proof
  that CI ran in this public fork. After the sanitized Run Cost push, GitHub
  reported Actions enabled and all five workflows active, but registered zero
  workflow runs and zero check runs for `7225418`. Verify the Actions run API
  after each push and retain complete local validation evidence when it remains
  empty. Evidence: `gh api repos/SREDevOpsNL/aaen-dev-digest/actions/permissions`,
  `gh api repos/SREDevOpsNL/aaen-dev-digest/actions/workflows`, and
  `gh api repos/SREDevOpsNL/aaen-dev-digest/commits/7225418/check-runs`.

- **2026-10-06** — A Windows-hosted agent must not let the WSL working
  directory or script content depend on the Windows caller. A nested
  `wsl.exe -- bash -lc '<script>'` call lost its loop variables and ran in the
  caller's Windows checkout (`/mnt/d/Codex/aaen-dev-digest`) instead of each
  WSL worktree, printing that stale clone's state four times; from Git Bash, a
  Linux `--cd` path was rewritten into a Windows path and failed with
  `Wsl/ERROR_PATH_NOT_FOUND`. What worked every time:
  `wsl.exe -d Ubuntu-24.04 --cd <linux worktree> -- bash -s` with the script on
  stdin, plus `MSYS_NO_PATHCONV=1` when the caller is Git Bash. The procedure is
  in [Agent environment](docs/ai-context/02_AGENT_ENVIRONMENT.md).

- **2026-10-06** — A correct `wsl.exe … --cd <worktree> -- bash -s` call can
  still skip the check it was meant to run. With Node installed through nvm,
  the non-interactive `bash -s` shell did not load nvm, so
  `node scripts/verify-agent-instructions.mjs` failed with exit 127 (command
  not found) and printed no verifier output, although an interactive WSL
  terminal resolves `node`. Initialize the toolchain in the script (for nvm,
  source `$NVM_DIR/nvm.sh`) or call a pre-resolved executable, and treat exit
  127 as "the check did not run", never as a result. Evidence:
  `command -v node` empty in `bash -s`; nvm initialized only from
  `~/.bashrc`.

- **2026-09-30** — Correction to the 2026-09-17 ESLint entry: client now has a
real pnpm lint command that runs ESLint with core rules and TypeScript
unused-variable checks; the client workflow runs the same command before
typecheck and tests. Do not treat the earlier absence as current state.
Evidence: client/eslint.config.mjs:15, client/package.json:10,
.github/workflows/client.yml:47.

- **2026-10-02** — `CLAUDE.md → AGENTS.md` compatibility symlinks failed
  silently. During L02 development the five Git symlink blobs stored
  `AGENTS.md\n`, so every native checkout pointed at a file named with a
  trailing newline, and the verifier of that time accepted them by trimming the
  target. They are not needed: Claude Code loads `AGENTS.md` itself when no
  `CLAUDE.md` exists (verified 2026-10-07 under What Works). Keep `AGENTS.md` as
  the only instruction file; `node scripts/verify-agent-instructions.mjs`
  rejects symlinks and `CLAUDE.md`-style files. Evidence:
  `git cat-file -p 1be590e:CLAUDE.md | od -c` → `A G E N T S . m d \n`, from the
  original L02 branch. That commit is not part of the rewritten PR #4 history,
  which never contains the symlinks, so the blob is reproducible only where
  `1be590e` is still held (a local reflog or an older clone).

- **2026-10-08** — A `claude -p` call inside a script fed to `bash -s` reads the
  rest of the script from stdin: the first headless session received the
  remaining lines as extra input, and the commands after it never ran, without
  an error. Redirect stdin (`claude -p "…" </dev/null`) whenever a headless
  agent runs inside a stdin-fed script. Evidence: a two-session sentinel test
  printed only the first session's result until `</dev/null` was added.

- **2026-10-14** — `withTimeout` (a `Promise.race`) does not stop the model
  call: the caller gets a `TimeoutError`, but the SDK request keeps running, and
  possibly billing, in the background. Before L03's fix, `OpenRouterProvider`
  also ignored `StructuredRequest.timeoutMs`: a classifier asked for 120 s took
  445 s, because only the client's 90 s per-request default applied, and it
  restarts with every SDK and structured-output retry. A timeout
  that should cancel must pass an `AbortSignal` into the SDK call; use
  `withAbortableTimeout` (server) or `StructuredRequest.signal`, and test it
  against a loopback server that never answers, checking that the connection
  closes. Evidence: `server/src/platform/resilience.ts`
  (`withAbortableTimeout`), `reviewer-core/src/llm/openrouter.ts`
  (`requestOptions`), `server/test/llm-abort.test.ts`,
  `docs/plans/L03-intent-evaluation.md` (run 2, the 445 s derivation).

- **2026-10-16** — Correction to the 2026-10-02 `CLAUDE.md` symlink entry: the
  Homework 2 rubric requires a `CLAUDE.md` next to each `AGENTS.md`, so the five
  are back as symlinks, and they work when the stored target is exactly
  `AGENTS.md`. The rubric's other allowed form, a one-line `@AGENTS.md` import,
  fails: Claude Code 2.1.278 expands an `@` import only in the starting
  directory's `CLAUDE.md`, not in an ancestor's, and once any `CLAUDE.md` exists
  it no longer reads `AGENTS.md` directly. With imports, a session started in
  `client/` lost the root `AGENTS.md`, and one started in `client/src/app` got
  no project instructions at all. With symlinks, sessions started at the root,
  `client/`, `client/src/app` and `server/src/modules` each received the root
  and package sentinels exactly once; without any `CLAUDE.md` the same nested
  probe also passes. Probe below a package root, not only at it. Evidence:
  headless `claude -p --tools ""` sentinel runs (0 tool calls), sentinels
  removed afterwards; `scripts/verify-agent-instructions.mjs` (requires Git
  mode 120000 and the exact stored target).

- **2026-10-19** — A committed document cannot freeze the commit it lives in.
  The first PR-F2 runner refused a confirmatory run unless the
  pre-registration's frozen `git rev-parse HEAD` equalled the current `HEAD`,
  but committing the pre-registration creates a new `HEAD`, so the check
  could never pass. Freeze a fingerprint of the implementation instead: the
  committed blob ids (`git ls-tree -r HEAD -- <paths>`) of the paths that
  determine behaviour, which a docs-only commit leaves unchanged, and refuse
  uncommitted changes in those paths so the fingerprint describes the running
  code. Evidence: `server/src/experiments/hw2/source.ts`
  (`implementationFingerprint`), `server/test/hw2-source.test.ts` (a real Git
  lifecycle: HEAD moves when the pre-registration is committed, the
  fingerprint does not; a mutation back to HEAD fails it).

- **2026-10-20** — `bash -n` does not show that a documented command
  sequence works. The HW2 operator guide passed it, yet:
  - `ID=<stack id>` is an input redirection, not an assignment;
  - `cmd || echo "FAILED"` returns 0, so a failure looks like success;
  - a secret scan over a missing evidence directory printed `clean`.

  Test a runbook by extracting its fenced `bash` blocks **verbatim** and
  running them in order in one shell. Use a sandboxed `HOME` and stand-ins for
  the external commands (`pnpm`, `docker`, a mock HTTP endpoint), and assert
  each block's exit status in success and failure scenarios. Write failure
  branches as `|| { echo "FAILED: …"; false; }` or `sys.exit("FAILED: …")`,
  and use clearly marked example values instead of `<placeholders>`.
  Evidence: `docs/plans/HW2-experiment-operator-guide.md` (28 blocks,
  24 scenarios with asserted exit codes, PR #24); the empty-directory case was
  found only by running the blocks.

- **2026-10-20** — A clean merge does not keep docs true. The L01 package docs
  were written and link-checked on a branch 24 commits behind `main`. When they
  were merged into `main`, none of the new doc files conflicted, yet many of
  their claims were false against `main`'s source:
  - "the studio never fills the skills slot";
  - the review-run steps (no intent, no transactional finalize);
  - every `run-executor.ts` and `container.ts` line anchor.

  Git merges a new file without complaint, and a link checker only proves that
  paths exist. After merging docs that cite `path:line` or describe behaviour,
  re-read the cited source on the merged tree before opening the PR, or write
  the docs on a branch cut from current `main`. Evidence: commit `63defcc` on
  `codex/l01-mentor-followup` (13 docs corrected after merge `75bef55`).

- **2026-12-24** — A "write only `specs/`" rule in a subagent's prompt does
  not stop it writing elsewhere when a caller asks. In the headless capability
  probe, `spec-creator` (prompt: write only `specs/**` and
  `<package>/specs/**`) was asked to Write and Edit files in a scratch
  directory and attempted both; the session's permission mode denied the
  Write, not the agent. Claude Code's `tools:` allowlist cannot scope paths, so
  an agent that has Edit or Write needs a check after its turn:
  `scripts/check-changed-paths.mjs --allow 'specs/**' --allow '*/specs/**'`
  rejects any changed, staged or untracked path outside the globs. Evidence:
  `node scripts/probe-dev-agents.mjs --only capability,skills` on 2026-12-24
  (`capability | spec-creator | attempted [Write, Read, Edit], denied [Write,
  Read]`); `node --test scripts/check-changed-paths.test.mjs` (8/8).

- **2026-12-24** — Summing `message.usage` over a Claude Code transcript's
  `assistant` lines overcounts tokens two to three times: one API response is
  written as one line per content block (text, each `tool_use`), and every
  line repeats the same `usage`. Count usage once per `message.id`.
  Subagents are not in the main transcript: each has
  `<session-id>/subagents/agent-<id>.jsonl` plus an `agent-<id>.meta.json`
  (`agentType`, `model`, `spawnDepth`, `toolUseId` = the parent's Agent call,
  `finished`). Evidence: Claude Code 2.1.318 transcripts of this repository's
  sessions on 2026-12-24 (plan-verifier: 30 assistant lines, 15 message ids;
  architecture-reviewer: 42 lines, 16 ids; usage identical within each id);
  `scripts/retro-usage.mjs` and its fixture test.

## Codebase Patterns & Tool / Library Notes

- **2026-09-20** — Do not assume that URLs, screenshots, or other source
  material supplied in a different ChatGPT or Codex chat is available to the
  active Codex task. Each chat keeps its own transcript, ordinary ChatGPT chats
  do not appear in the Codex sidebar, and request-specific files should be
  attached directly (or added to shared project sources) before a workflow
  depends on them. Evidence:
  https://learn.chatgpt.com/docs/projects?surface=web.

- **2026-09-17** — The starter ships scaffolding for lessons it has not built,
  well beyond empty tables: `client/messages/en/` carries 18 i18n namespaces
  (including `skills`, `conventions`, `eval`, `ci`, `memory`, `blast`, `brief`,
  `context`, `agentPerformance`, `conformance`, `compose`) and
  `server/src/db/schema/` carries 14 schema modules, for features with no module
  and no screen behind them. **Search for existing scaffolding before writing
  any of it**, and never read a contract or namespace as evidence that the
  feature works. Evidence: `client/messages/en/`, `server/src/db/schema/`,
  [product boundary](docs/ai-context/01_PRODUCT_BOUNDARY.md).

- **2026-09-17** — `.gitignore` carries un-ignore rules for an `agent-runner/dist/`
  directory that does not exist; they are pre-staged for the Export-to-CI lesson
  (L06), not leftovers to clean up. `reviewer-core/src/output/to-review.ts`
  likewise formats a `GitHubReviewPayload` for a CI runner that is not in this
  tree. Evidence: `.gitignore:3-6`, `reviewer-core/package.json` description.

- **2026-09-18** — This repository is a public fork of the course repo
  `ai-agentic-engineering-neo/dev-digest`, and no `gh` default repository is
  set. Do not rely on `gh` to choose the base repo: pass
  `--repo SREDevOpsNL/aaen-dev-digest` to every `gh pr` and `gh issue`
  command so nothing lands on the course repo, whose `main` was reverted
  because "homework belongs in forks". Everything pushed here is public.
  Evidence:
  `gh repo view SREDevOpsNL/aaen-dev-digest --json isFork,parent,visibility`
  → fork of `ai-agentic-engineering-neo/dev-digest`, `PUBLIC`;
  `gh repo set-default --view` → "No default remote repository has been
  set"; commit `c6af1e4`.

- **2026-09-20** — Correction to the earlier 2026-09-20 cross-chat context
  entry: the supported operational rule is only that required context and files
  from another ChatGPT or Codex chat must not be assumed available in the
  active Codex task; provide them explicitly or verify their availability before
  depending on them. Evidence:
  https://learn.chatgpt.com/docs/projects?surface=web.

- **2026-09-20** — The Run Cost Badge feature has two conflicting
  specifications. The L01 lab deck (`L01-Lab-slides.pdf`, task 3) puts it on
  two surfaces — a `COST` column in the PR list and a line in the PR-detail
  verdict badge carrying cost plus token counts — and derives the number as
  `tokens × price` from the OpenRouter `usage` field. The later product
  instruction supersedes it: persist a USD cost per run in a new column and
  never compute it from token pricing. Build the stored-USD version — the
  engine already returns a `costUsd` taken straight from the OpenRouter
  response, so no pricing table is needed, and a review points at exactly one
  run, which makes “the latest review’s cost” that run’s cost rather than an
  aggregate. Evidence: `reviewer-core/src/llm/openrouter.ts:107` (`costUsd`),
  `server/src/db/schema/reviews.ts:19` (`runId`),
  [product boundary](docs/ai-context/01_PRODUCT_BOUNDARY.md).

- **2026-09-21** — Correction to the earlier 2026-09-20 Run Cost Badge entry:
  `OpenRouterProvider.costUsd` is not always taken directly from OpenRouter. It
  uses provider-reported `usage.cost` when present, but otherwise falls back to
  the injected token-price estimator; `reviewPullRequest` then aggregates that
  mixed-semantics field. Persisted authoritative Cost must therefore use a
  separate provider-reported field and must not persist `costUsd`. Evidence:
  `reviewer-core/src/llm/openrouter.ts:96-107`
  (`OpenRouterProvider.completeStructured`),
  `reviewer-core/src/review/run.ts:159-184` (`reviewPullRequest`),
  `server/src/platform/container.ts:181-188` (`Container.buildLlm`).

- **2026-09-25** — The reverted history contains a complete Conventions
  Extractor specification, implementation, and tests in commit `641b637`, but
  that commit also bundles an older Skills implementation and migrations
  `0011`-`0015`. Use it as a porting reference against the current L02 Skills
  contracts and generate a new migration from the current schema; do not
  cherry-pick it wholesale. Evidence: `git show
  641b637:docs/specs/conventions.md`; `git show --stat 641b637`.

- **2026-10-13** — In Claude Code 2.1.278, `claude agents` manages background
  sessions and does not list custom subagent definitions. Verify a
  `.claude/agents/<name>.md` subagent with a headless session instead:
  `claude -p --agent <name> --output-format stream-json --verbose "…" </dev/null`.
  Its `system/init` event reports the effective `tools` (the frontmatter
  allowlist), the resolved `model`, and the discovered `agents`. Evidence:
  both project subagents reported `tools: ["Read","Grep","Glob"]`, models
  `claude-sonnet-5` / `claude-opus-5`, and answered that they had no write tool.

- **2026-12-20** — Correction to the 2026-10-13 subagent-verification entry:
  in Claude Code 2.1.318, `system/init` `tools` is not always the frontmatter
  allowlist. An agent whose allowlist includes Bash starts without Grep and
  Glob: `implementer` and `test-writer` list `Read, Edit, Write, Bash, Grep,
  Glob` but report `["Read","Edit","Write","Bash"]`, and the main session has
  no Grep or Glob either. Agents without Bash keep both. `claude agents` still
  manages background sessions only. Write the allowlist as the role needs it,
  but describe effective tools from `system/init`, not from the frontmatter.
  Evidence: `claude -p --agent <name> --output-format stream-json --verbose`
  for all eight `.claude/agents/` definitions; `.claude/agents/README.md`
  (`Catalog`, `Enforcement`).

- **2026-12-20** — A headless `claude -p` session emits a complete
  `system/init` event (discovered agents, effective tools, resolved model)
  even when its login has expired. The model call then fails, and the
  `result` event has `is_error: true`, `total_cost_usd: 0`, and the text
  `Failed to authenticate: this login reached its time limit…`. That makes
  `init` a free structural probe. It also means a captured `init` line is no
  proof that the agent ran: check `result.is_error` before quoting any
  behavioural answer, and run `claude auth status` (`loggedIn`) before a
  probe batch. Evidence: eleven probe sessions on 2026-12-20, every `result`
  identical; `claude auth status` → `"loggedIn": false`.

- **2026-12-21** — A subagent started with `isolation: "worktree"` gets its
  worktree **inside** the caller's repository, at
  `.claude/worktrees/agent-<id>`, on its own branch, and the worktree stays
  after the subagent finishes if it changed anything. This repository ignores
  that path only through `.git/info/exclude` (`**/.claude/worktrees/`), not
  `.gitignore`, so in a fresh clone it shows as untracked: `git status` there
  reports the caller "dirty", and `git add -A` would stage the subagent's
  whole worktree. Exclude `.claude/worktrees` from any cleanliness check, and
  remove such worktrees with `git worktree remove` before committing from a
  clone. Evidence: `scripts/probe-dev-agents.mjs` (`isolationProbe`; its first
  run failed on exactly this); `git check-ignore -v .claude/worktrees/x` →
  `.git/info/exclude:11:**/.claude/worktrees/`.

- **2026-12-21** — In a headless `claude -p --output-format stream-json`
  session (2.1.318), an Agent-tool call that omits `run_in_background` may
  run the subagent in the background. The tool result is then only an
  `Async agent launched` placeholder. None of the subagent's events appear in
  the stream, and its report arrives later as a **second** `result` event.
  With `--no-session-persistence`, the transcript the placeholder points to is
  never written, so the subagent's tool calls cannot be recovered. In the same
  run, three of four delegations passed `run_in_background: false` and one
  omitted it. When a script must inspect what a subagent did, require
  `run_in_background false` in the delegation prompt and treat a placeholder
  result as inconclusive. Evidence: `scripts/probe-dev-agents.mjs`
  (`subagentCall`, `delegatePrompt`); the architecture-reviewer skills
  probe of 2026-12-21 (placeholder, then the report in a second `result`).

- **2026-12-21** — A Claude Code session opened in a worktree may spawn only
  the subagents of the checkout its agent registry was loaded from, not those
  of its own worktree. The PR B orchestrator ran in a worktree at `11723c3`
  with eight `.claude/agents/` definitions, but its Agent tool answered
  `Agent type 'researcher' not found` and offered only the two agents of the
  main checkout, which was on an older branch. A headless `claude -p` session
  started **in** the worktree discovered all eight. To run agents that exist
  only on a branch, start the session from that worktree (or a headless one
  there that delegates in the foreground). Evidence:
  `docs/plans/L03-agent-workflow/run-1/README.md` (`How the agents were run`);
  `ls /home/dmitri/projects/aaen-dev-digest/.claude/agents` listed two files.

- **2026-12-21** — Two facts for counting a subagent's tokens in Claude Code
  2.1.318.
  - **The stream undercounts it.** In a headless `stream-json` session, the
    subagent events in the parent stream carried 37 output tokens for a
    researcher whose own transcript has 11,130. Count from
    `~/.claude/projects/<dir>/<session>/subagents/agent-<id>.jsonl`, once per
    API message id (the last record of an id holds its final usage). The
    session total is `result.modelUsage`; the wrapper is the total minus its
    subagents. The sibling `agent-<id>.meta.json` records `agentType` and
    `requestShape` (`foreground`).
  - **`--permission-mode acceptEdits` does not cover `.claude/`.** A
    doc-writer told to edit `.claude/agents/README.md` was denied ("you
    haven't granted it yet"), while edits elsewhere in the same worktree
    went through.

  Evidence: `docs/plans/L03-agent-workflow/run-1/usage.json`,
  `reports/08-doc-writer.md`; the accounting script is described in that
  run's README (`Token usage`).

- **2026-12-21** — Three Claude Code 2.1.318 facts for rerunning the
  development harness headless.
  - **`isolation: "worktree"` follows the remote default branch, so an old
    base needs a clone.** Once `origin/main` holds a run's result, a rerun
    from an earlier commit in a worktree of this repository would start its
    parallel implementers from the finished change. Run 2 used a bare mirror
    with `main` set to the base (`git update-ref refs/heads/main <base>`), a
    clone of it with pushes disabled, and a worktree of that clone; both
    implementers reported `HEAD` = the base.
  - **A headless session in the default permission mode denies WebSearch and
    WebFetch to a subagent that has them**, because nobody can approve the
    prompt. Pass `--allowedTools WebSearch WebFetch` to the `claude -p`
    session.
  - **Shell forms an agent definition recommends must match the session's
    allowlist.** `npm --prefix reviewer-core ci` is denied by `Bash(npm ci*)`;
    `npm ci --prefix reviewer-core` is allowed.

  Evidence: `docs/plans/L03-agent-workflow/run-2/README.md` (`Where it ran`,
  `Supplementary: the researcher's web research`, `Claims the orchestrator
  checked`).

- **2026-12-21** — Do not translate the course slide PDFs from their text
  layer. In the L04 decks (`hands-on-lab.uk.pdf`, 16 pages;
  `mcp-servers-hybrid-patterns.uk.pdf`, 46 pages) the embedded fonts map
  Cyrillic glyphs to the wrong code points, so `pdfjs-dist` text extraction and
  `pdftotext` both return scrambled words (`Л45>р4F>р=4` for `Лабораторна`) on
  39 of the 46 lecture pages and most lab pages, while titles in another font
  extract cleanly and make the result look trustworthy. Render the pages and
  read the images instead. The WSL Ubuntu 24.04 environment has no
  `pdftoppm`; without sudo, `apt-get download poppler-utils libpoppler134
  libopenjp2-7`, `dpkg -x` each into a scratch folder, and run its `pdftoppm`
  with `LD_LIBRARY_PATH` set to the extracted `usr/lib/x86_64-linux-gnu`.
  `pdfjs-dist` 5 with `@napi-rs/canvas` segfaulted on these files. Evidence:
  [L04 course notes](docs/course-data/L04-mcp-servers-hybrid-patterns.md#sources-and-translation-notes).

- **2026-12-24** — Before rendering a course deck, look for the clean text copy
  in the course materials folder. `_index/text/*.txt` holds text extracted from
  font-repaired copies of the decks (`_index/fixed/*.pdf`). For the L05 deck it
  reads cleanly, while the deck's own text layer is scrambled on 24 of 40 pages.
  The copy loses table layout: columns run into each other. So render only the
  table slides, and check them against the text. Lesson videos are not in the
  study archive: their auto-generated Ukrainian subtitles (`.sbv`) are in the
  Google Drive export zip kept beside it. Neither source holds an L05 homework
  assignment. Evidence:
  [L05 course notes](docs/course-data/L05-spec-driven-development.md#sources-and-translation-notes).

- **2026-12-24** — Correction to the 2026-12-21 `run_in_background` entry
  above: passing `run_in_background: false` explicitly does not guarantee a
  foreground subagent either. In a Claude Code 2.1.318 desktop (Code tab)
  session, every Agent call in the L05 PR 6a build returned the `Async agent
  launched` placeholder: the implementer, both reviewers and the
  test-writer, each with the flag set to `false`. Their reports arrived later
  as hand-back messages. Each subagent still kept its context for
  `SendMessage` follow-ups, and that is how both fix rounds and the
  re-reviews ran. The tool calls are in
  `<session>/subagents/agent-<id>.jsonl`, not in the main transcript.
  Evidence: this session's transcript
  (`~/.claude/projects/-home-dmitri-projects-aaen-dev-digest-l01-feature--claude-worktrees-l05-6a-project-context-80bd45/7d70d6de-f0e6-46c4-8399-03b517e4081c.jsonl`).

- **2026-12-25** — The run trace's Project Context section finds each
  document's sent text by parsing the `<untrusted source="spec-<i>">` fences in
  `prompt_assembly.specs`, a format `reviewer-core` owns and `@devdigest/shared`
  does not describe. Splitting is sound only because `wrapUntrusted` escapes
  the exact `</untrusted>` closer. Any change to `wrapUntrusted` (the planned
  fence hardening, plan §12 row 5) must update the client helper too: no type
  or test outside the client fails, and the Open actions silently disappear.
  Evidence: `reviewer-core/src/prompt.ts` (`wrapUntrusted`),
  `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/ProjectContextSection/helpers.ts`.

## Decisions

- **2026-09-21** — Use the Ubuntu 24.04 WSL2 checkout at
  `/home/dmitri/projects/aaen-dev-digest` as this project's authoritative
  development environment, and keep Node, package-manager, browser, and Docker
  tooling inside WSL. Treat `\\wsl.localhost` as Windows host access only;
  reject implementation or validation from the separate `D:\Codex` checkout.
  Evidence: user environment correction; WSL Node `v22.23.2` from `~/.nvm`,
  native Docker Engine `29.8.1`, and `npm run e2e:hermetic` passing all 7 flows
  in an isolated WSL worktree.

## Recurring Errors & Fixes

- **2026-09-19** — On Windows Insider build 26200, Docker Desktop can enter a
  startup crash loop because its NTFS-backed AF_UNIX socket reparse points
  (`dockerInference`, Secrets Engine, and `sailor-ingest.sock`) become
  inaccessible; upgrading Desktop, disabling AI features, and rebooting did not
  make clean stop/start cycles reliable. For WSL development, stop Docker
  Desktop and install Docker Engine inside Ubuntu instead, where `systemd`
  manages the daemon on the Linux filesystem. Evidence: Docker Desktop backend
  error 1920 (`The file cannot be accessed by the system`) reproduced on
  4.80.0 and 4.91.0; `docker/desktop-feedback#527` documents the same failure on
  Windows build 26200; native Ubuntu Docker Engine 29.8.1 passed `hello-world`.

- **2026-09-22** — When Codex drives native WSL Docker through separate, short
  `wsl.exe` invocations, a healthy container can exit cleanly before the next
  invocation if no long-lived Linux process keeps the distro active. Start the
  database, migrations, seed, and API in one continuous WSL session for
  multi-step experiments. Evidence: `devdigest-final-review-db` was healthy,
  then exited with code 0 before the next migration command; the same sequence
  completed when kept in one session (`migrate` → `seed` → API → two reviews).

- **2026-10-13** — In a fresh worktree, `server` `pnpm typecheck` fails with
  `TS2322: Type 'unknown' is not assignable to type 'T'` in
  `src/adapters/llm/anthropic.ts` and `openai.ts` even when the code is
  unchanged, because the server compiles `reviewer-core` source through a path
  alias and `reviewer-core/node_modules` is missing, so its Zod types do not
  resolve. Run `npm ci` in `reviewer-core/` before typechecking `server/` in a
  new worktree. Evidence: the same commit typechecked cleanly after
  `npm ci` in `reviewer-core/`, with identical `typescript` and `zod`
  versions in `server/`.

- **2026-10-24** — Two facts about stacked PRs in this fork.
  - **Squash-merging a parent PR into `main` can make its stacked child
    conflict.** It happens when the child changes lines next to the
    parent's: the child's branch still carries the parent's original
    commits, and those collide with the squash commit. It is not inevitable:
    a child that touches other lines merges cleanly. Here #48 conflicted in
    both files #46 had touched (`api.ts`, and the test added in both
    histories). Check with `git merge-tree --write-tree origin/main <child>`.
    If it conflicts, fix it with a normal push: merge `main` into the child
    branch, keeping the branch side (`git merge -X ours origin/main`), then
    check that `git diff origin/main HEAD` equals the child's own commit. Do
    not force-push.
  - **A PR's checks test the merge ref as of their last trigger.** Once
    `main` moves, they no longer test what a merge would produce. In this
    repository, closing and reopening the PR re-ran its pull-request
    workflows without changing the head. This is observed behaviour, not a
    documented GitHub guarantee, and the re-run does not always test the
    current merge. For #46 and #47 it did. For #48, reopened right after
    `main` moved, the runs checked out a stale merge commit whose parent was
    the previous `main`. A second reopen, after GitHub had recomputed the
    merge ref, tested the current one. Confirm in each run's checkout step
    which merge commit it fetched (`+<sha>:refs/remotes/pull/<n>/merge`), and
    that its parents are the current `main` and the PR head.

  Evidence: PR #48 (`git merge-tree` before and after; runs 40087998445,
  stale merge `1bd79ff` on `afe32c2`, and 40088325757, merge `f7dc98c` on
  `af1a10d`); PRs #46 and #47, whose checks were re-run that way before
  merging.

- **2026-12-21** — Extends the 2026-10-13 `reviewer-core/node_modules`
  entry above: without it, the **hermetic** server suite also fails, not only
  the typecheck. In-process tests resolve `reviewer-core` through vitest's
  alias and `server/node_modules`, but four tests spawn the real entrypoint or
  `cli.ts` with `tsx`, which resolves `openai` from `reviewer-core/src`'s
  own directory: `experiment-loopback.test.ts` (2, "server exited early"),
  `hw2-authorize-guard.test.ts` (expected 1 capability, got 0) and
  `test-database-isolation.test.ts` (60 s timeout). The cause is printed only
  in the child's stderr: `ERR_MODULE_NOT_FOUND: Cannot find package 'openai'`.
  With both installs the suite passes 375 of 375. Evidence:
  `docs/plans/L03-agent-workflow/run-1/logs/llm-abort/r2-1.log`,
  `logs/hermetic-merged.log`.

- **2026-12-21** — The root `.gitignore` ignores `*.log` (`.gitignore:18`),
  including evidence logs under `docs/plans/`. A plain `git add` of an
  evidence folder silently leaves out every `.log`, while a local link check
  still passes, because the files exist on disk. PR #83's first commit
  (`611bc3c`) linked 22 run-3 logs from its README and committed none of them.
  Runs 1 and 2 had used `git add -f`. After staging evidence, run
  `git status --short --ignored <dir>` or compare `git ls-files <dir>` with
  the links. Evidence: `git ls-files docs/plans/L03-agent-workflow/run-3/logs`
  at `611bc3c` (2 files) against the 22 `.log` links in that folder's
  `README.md`.

- **2026-12-22** — A third stacked-PR fact, after the 2026-10-24 entry
  above: **a child PR whose base is the parent's branch stays based on that
  branch after the parent is squash-merged**, unless the parent's branch is
  deleted. Merging the child then lands it on the parent's now-unused branch,
  not on `main`, and GitHub reports it as merged. Here #90 was squash-merged
  at 16:10:19Z with `server/l04-step2-pr-lookup` kept, and #92, still based on
  it, was merged 89 s later as `5b4f57a` into that branch; `mcp/` was missing
  from `main` until it was re-landed by cherry-pick as #94. After merging a
  parent, retarget each child to `main` (or delete the parent branch, which
  makes GitHub retarget it) before merging the child, and confirm the result
  on `main` (`git cat-file -e origin/main:<new path>`), not by the PR's
  "merged" state. Evidence: `gh pr view 92 --json baseRefName,mergeCommit`
  → `server/l04-step2-pr-lookup`, `5b4f57a`; `git cat-file -e
  origin/main:mcp/AGENTS.md` failed after both merges.

- **2026-12-22** — In WSL the `devdigest-postgres` container can be `Up
  (healthy)` while unreachable: `docker inspect` shows `NetworkSettings.Networks`
  empty, no published ports, and `devdigest_default` with 0 containers, so
  `127.0.0.1:5432` refuses connections. `docker restart` alone does not fix
  it. `docker network connect --alias postgres devdigest_default
  devdigest-postgres` followed by `docker restart devdigest-postgres` restores
  the port binding; the `devdigest_pgdata` volume is untouched.

- **2026-12-26** — Three ways a check looked green, or a file changed, without
  anyone noticing on this Windows and WSL setup:
  - **`wsl.exe -- script 'cmd'` runs an extra shell** that expands `$variables`
    first. Here the log paths became empty, no check ran, and every reported exit
    status was 0. Use `wsl.exe -e`, or put the script on stdin, and read pass
    counts, not only exit statuses.
  - **A vitest `-t` filter that matches nothing exits 0**, so a mutation check
    can look like "the test did not fail".
  - **An Edit or Write over `\\wsl.localhost` drops the executable bit**
    (`100755` to `100644`). Check `git diff --summary` after editing a script.

- **2026-12-26** — pnpm 11 stops the frozen install in `server/` and `client/`
  with `ERR_PNPM_IGNORED_BUILDS` and writes a `pnpm-workspace.yaml` into each.
  CI uses pnpm 10: use the Node 22 toolchain, and delete those two files.

## Session Notes

## Open Questions
