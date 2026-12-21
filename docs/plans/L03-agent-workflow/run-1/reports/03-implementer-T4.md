**Change**
- `README.md` (line 223), `TESTING.md` (77), `e2e/AGENTS.md` (16) and `e2e/README.md` (53): the install command is now `npm i -g agent-browser@0.45.1 && agent-browser install`. The trailing comments are kept.
- `scripts/e2e.sh` (94): the warning string names `agent-browser@0.45.1`. Nothing else in the script changed.
- `e2e/docs/agent-browser-usage.md`: the "pinned to nothing" text is replaced. It now says CI pins `agent-browser@0.45.1` (linked to the workflow) and to check a local install with `agent-browser --version`. The 0.27.0 sentence stays and now also points to the 0.45.1 entry in `../LEARNINGS.md`.

**Validation**
- `bash -n scripts/e2e.sh` exited 0.
- `node scripts/verify-agent-instructions.mjs` exited 0 with "All agent-instruction checks passed". Every `ok` line was a pass and none failed.
- Link check: the new relative links resolve. I confirmed that `.github/workflows/e2e-web.yml` and `e2e/LEARNINGS.md` exist. I did not run a separate link checker over all four Markdown files.
- `agent-browser --version` printed `agent-browser 0.27.0`. I did not install or upgrade it.
- I did not run the hermetic e2e suite. The orchestrator removed it for Markdown-only e2e changes, and CI runs it.

**Deviations**
- None. HEAD was 11723c3108e7b8a390bffde9dbbe72e64b360eb1 as required. The worktree path is `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/agent-a5994f3546ee48d84`.
- That path differs from the one in the scratch directory name; I assumed it is the worktree created for me.
- I wrote no logs, so I did not create the scratch directory.

**Blocked**
- Nothing.

**Open questions**
- None.
