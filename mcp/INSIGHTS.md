# Engineering Insights

## What Works

- **2026-12-22** — The `next` field of `run_agent_on_pr` (tool name, arguments
  and a reason) was enough for Claude Code to make the third lab call,
  `get_findings`, without being asked, so no skill was needed to enforce the
  tool order. Evidence: [L04 lab](../docs/plans/L04-lab-evidence.md), run
  `24521cda`.
- **2026-12-22** — Capped results keep result bloat small: the whole lab chain
  returned about 1.25k tokens, against 1.7k for the five schemas. Trimming
  GitHub MCP's toolsets cut schemas by 80% (47.5k → 9.7k), and Tool Search
  deferred all of them (104.4k → 33.1k total), but neither caps a large tool
  result.

## What Doesn't Work

- **2026-12-22** — "Review PR #3 in the demo repo": no tool lists
  repositories, so Claude spent about ten of 18 turns hunting for `owner/name`
  in local files before the first DevDigest call (Claude side $0.53 for a
  $0.0007 review). Name the repository as `owner/name` in prompts; a
  `list_repos` tool would fix it but would break the five-tool contract of
  spec 04.

## Codebase Patterns & Tool / Library Notes

## Decisions

## Recurring Errors & Fixes

## Session Notes

## Open Questions
