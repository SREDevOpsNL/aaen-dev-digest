# The course as an engineering progression

New personal synthesis prepared December 21, 2026 from the supplied course context; it is not an official lecture, exact translation or claim of completed product implementation.

| Lesson | Why it exists | Artifact |
|---|---|---|
| L01 | Give agents consistent repository context; retain lessons across sessions. | Repository instructions, engineering insights, explicit verification commands |
| L02 | Separate durable procedures from always-loaded instructions. | CLAUDE.md / AGENTS.md, reusable skills, commands, routing |
| L03 | Isolate context and specialize execution rather than overloading one agent. | Read-only researchers/reviewers, specialized implementers, delegated tasks and outputs |
| L04 | Connect reasoning to external systems safely, and place deterministic work in code. | MCP tools/resources/prompts, hybrid code/model workflows |
| L05 | Turn intent into a traceable contract before autonomous implementation. | Specs, acceptance criteria, implementation plans, run-plan, reviewers and verifier |
| L06 | Detect regressions and establish evidence rather than trust individual runs. | Static checks, graded repeated evals, workflow trajectories, Plan Verifier, CI |
| L07 | Broaden review coverage and persist decisions while understanding cost and failure. | Parallel reviewers, worktrees, traces, live logs, persistent memory, CI export |
| L08 | Make the harness maintainable and transferable rather than a personal folder. | Versioned plugins, dependency graph, marketplace, cost baselines, upgrade/rollback and rollout |

The core feedback loop is trace → human decision → failure category → eval case → one change → repeated trials → decision. Deterministic invariants belong in code; probabilistic behavior needs evaluations. Separate the development harness from DevDigest's product-review evaluation. Keep personal notes and traces separate from active instructions.

For deeper L07 notes see [Multi-Agent Review and persistent memory](L07-multi-agent-memory.en.md). The lesson index distinguishes recovered sources from gaps.
