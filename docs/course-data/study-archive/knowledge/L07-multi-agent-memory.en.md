# L07 – Multi-Agent Systems, Observability and Memory

New English study summary from the conversation. Not a recovered original, full translation, or product implementation report.

## Parallel work
Five patterns: parallel implementation for independent modules; competing hypotheses for evidence-based debugging; contracts-first full-stack work; bounded review/fix loops; and long-running autonomous jobs with isolation, stopping criteria, budgets and human review.
Use Git worktrees to isolate changes, assign file ownership, agree contracts and merge by dependency order. Worktrees do not isolate databases, ports, credentials or other shared infrastructure.
One agent is often better for small, mechanical, dependent, overlapping or poorly bounded tasks. Consider human review capacity, cost and integration quality rather than agent count.

## Multi-Agent Review
Specialized reviewers receive the same PR diff while using separate prompts, skills and budgets. Group overlapping findings using location and semantic similarity, retain original attribution, show disagreement, and report actual cost per agent. A failing reviewer should not erase other reviewers' results.

## Observability
Run Trace records run/agent identity, model and configuration, timestamps, context blocks, tool calls, tokens, cost, error, grounding decision and final status. A parent trace plus child spans helps analyze concurrent execution. Live Log streams runtime events through SSE; a replay buffer can restore missed events after reconnect. Sensitive prompts/tool outputs need redaction, retention and access controls.

## Persistent memory
Model weights do not change. Store decisions outside the model with rule text, scope, provenance, author/time, status and optional review/expiry dates. Retrieve selected relevant records for each subsequent run, combining scope filtering, exact text matching and embeddings where useful. Avoid dumping the entire memory into prompts. Curator proposes deduplication, scope correction and retirement in dry-run mode; a human approves consequential edits. An isolated dismissal does not automatically justify an organization-wide rule.

## Measures and rollout
Show accept/dismiss rates with denominators, confirmed findings per run, error rate, median/p95 latency, token and cost measures per accepted finding. Compare agents on comparable PR sets. Export versioned manifests to CI; validate result ingestion and use least privilege. Critical blocking requires a failing required check and configured repository rules, not just a verdict string.
