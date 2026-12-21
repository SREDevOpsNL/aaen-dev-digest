# L03 agent workflow — acceptance checklist

Frozen acceptance criteria for [`TASK-BRIEF.md`](TASK-BRIEF.md), base commit
`11723c3108e7b8a390bffde9dbbe72e64b360eb1`. The plan-verifier marks each row
`met`, `partial` or `missing` from the diff and current source; an
implementer's report or a commit message is not evidence. Rows marked
*(run evidence)* are checked against the run's evidence files.

| ID | Requirement |
| -- | ----------- |
| A1 | In `server/test/hw2-settlement-runbook.test.ts`, the test "12. two concurrent lifecycles on one stack" puts each lifecycle's exit code, stdout and stderr into the message of a failing assertion about the two lifecycles. |
| A2 | The same holds for "12. two concurrent lifecycles on different stacks". |
| A3 | Both tests still assert the same conditions as at the base commit (sorted codes `[0, 1]`, `another lifecycle holds`, one ` authorize ` in the pnpm log, lock released); none is weakened or removed. |
| A4 | *(run evidence)* A forced failure in a scratch copy, not committed, shows both lifecycles' exit code, stdout and stderr in the output. |
| A5 | *(run evidence)* The unmodified `hw2-settlement-runbook.test.ts` passes. |
| B1 | *(run evidence)* The `llm-abort.test.ts` investigation records the commands run, the number of runs, and the observed result, including any captured error. |
| B2 | `server/test/llm-abort.test.ts` is unchanged, unless B1 records a reproduced defect, in which case the change addresses exactly that defect. |
| C1 | `docs/plans/HW2-experiment-operator-guide.md` no longer says a hand-run `cli.ts authorize` is unguarded, and describes its current guards (exclusive 0600 write, symlink refusal, live-capability refusal, `authorize.lock`) consistently with the source. |
| C2 | C1's text still states that a hand-run `authorize` does not take the X3 lifecycle's cross-stack `authorization.lock`, if the source confirms that. |
| C3 | `server/docs/architecture.md` documents the experiment-mode loopback exemption next to the global 120/min limit, scoped to loopback clients on routes without their own `config.rateLimit`. |
| C4 | The security list in `docs/architecture/00_ARCHITECTURE_OVERVIEW.md` documents the same exemption with the same scope. |
| C5 | `README.md`, `TESTING.md`, `e2e/AGENTS.md` and `e2e/README.md` install `agent-browser@0.45.1`. |
| C6 | The install hint in `scripts/e2e.sh` names `agent-browser@0.45.1`. |
| C7 | `e2e/docs/agent-browser-usage.md` states that CI pins 0.45.1, not "the latest". |
| D1 | No production source under `server/src/`, `client/src/`, `reviewer-core/src/`, no CI workflow, no lockfile, no migration and no `**/src/vendor/**` file changes. |
| D2 | Every relative link in the changed Markdown files resolves. |
| D3 | *(run evidence)* Server `pnpm typecheck` and the hermetic suite pass; `node scripts/verify-agent-instructions.mjs` passes. |
| D4 | *(run evidence)* No paid or billed API call was made; subscription token use per agent is recorded. |
