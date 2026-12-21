I could not edit `.claude/agents/README.md`. The Edit call was denied because write permission on that path has not been granted. Nothing on disk has changed.

**1. Documents**
- No file written. The planned change is below, in case you grant the permission or apply it yourself.
- Replace the "Status:" paragraph's text from `Run 1 (2026-12-21) ran all eight agents…` to the end of the paragraph with this:

> Two runs (2026-12-21) used the same brief, from the same base commit, on a real doc-and-test change. Run 1 used the first definitions. Run 2 used the optimized definitions. The plan-verifier passed both runs on 18 of 18 checklist rows, and each run records token usage per agent. That usage is subscription usage: real cost, not free. The evidence is in [run 1](../../docs/plans/L03-agent-workflow/run-1/README.md) and [run 2](../../docs/plans/L03-agent-workflow/run-2/README.md). Both are part of [issue #78](https://github.com/SREDevOpsNL/aaen-dev-digest/issues/78).

- The opening sentence of the paragraph (the eight definitions, the probes, and the link to Verification) stays as it is. The "Still open: the cost comparison…" sentence is removed.

**2. Sources**
- `.claude/agents/README.md:14-22` is the current Status paragraph.
- `docs/plans/L03-agent-workflow/run-2/README.md:3-18` supports the claims that run 2 reran run 1 with the optimized definitions, on the same base commit, brief, checklist and Claude Code version.
- `docs/plans/L03-agent-workflow/run-2/README.md:54-74` supports the per-agent token table and the statement that the usage is subscription usage, not free.
- `docs/plans/L03-agent-workflow/run-2/plan-verifier.md:6,41` supports the PASS with 18 of 18 rows met.
- The only number in the new text is "18 of 18". It was already in the old paragraph for run 1, and the plan-verifier report confirms it for run 2.

**3. Links checked**
- `../../docs/plans/L03-agent-workflow/run-2/README.md` exists.
- `../../docs/plans/L03-agent-workflow/run-1/README.md` does not exist in this checkout. This checkout is the run-2 clone based on `11723c3`, and `docs/plans/L03-agent-workflow/` holds only `run-2/` here. The old paragraph already linked to this path, and the run-2 README says `origin/main` holds run 1's result (`9dd74e9`).
- `#verification` is an existing heading in the same file.
- The issue #78 URL is unchanged.

**4. Open questions**
- I could not read the run-1 README, so I could not confirm that run 1 passed 18 of 18 or that it recorded per-agent token usage. Both claims come from the old Status paragraph.
- The run-1 link will only resolve once this change is on a branch that contains run 1's files.
- The run-2 README's usage table is marked "interim, written before the plan-verifier". The plan-verifier and doc-writer rows are not in it yet. The new wording says only that each run records token usage per agent, so it stays accurate.
