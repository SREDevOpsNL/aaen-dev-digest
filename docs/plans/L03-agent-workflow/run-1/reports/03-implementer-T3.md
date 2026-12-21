**Change**
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/agent-a915e0700e1a5614e/docs/plans/HW2-experiment-operator-guide.md`: I rewrote the "What the lock does not cover" bullet in prose only. It now says the following.
  - Only this block takes `authorization.lock`, and the list of four paths is kept.
  - Each of the four runs `cli.ts authorize` (`writeCapability`), which writes both files exclusively at mode 0600 and refuses a symlink at either path.
  - It also refuses while another stack holds a `capability.json`, and it holds `authorize.lock` for that one command and refuses a leftover lock.
  - `authorize.lock` is a different lock. It runs no cross-stack envelope check and is not held across the lifecycle.
  - "Never run any of them while an X3 lifecycle may be running" is kept.
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/agent-a915e0700e1a5614e/server/docs/architecture.md`: boot step 5 now carries the experiment-mode loopback exemption.
  - It names the three loopback addresses and says the exemption applies only on routes with no `config.rateLimit`.
  - It says route limits still apply, for example `POST /experiments/runs` at 10/min, and points to `loopbackOnGlobalLimit`.
  - The stale `src/app.ts:89-96` is now `src/app.ts:119-124`, the `rateLimit` registration lines on this tree.
- `/home/dmitri/projects/aaen-dev-digest/.claude/worktrees/agent-a915e0700e1a5614e/docs/architecture/00_ARCHITECTURE_OVERVIEW.md`: the global-limit bullet in the security list now has a clause for the experiment-mode loopback exemption on routes without their own limit. The separate route-limit bullet is untouched.

**Validation**
- `git rev-parse HEAD` returned `11723c3108e7b8a390bffde9dbbe72e64b360eb1`, as required.
- `pnpm install --frozen-lockfile` in `server/`: exit 0. I ran it because `node_modules` was missing, and `git status` shows only my three files modified.
- Relative-link check, a throwaway `node -e` one-liner that skips fenced code blocks. Exit 0, 0 broken links.
  - Guide: 16 links checked.
  - `server/docs/architecture.md`: 18 links checked.
  - Overview: 20 links checked.
- `cd server && pnpm exec vitest run test/hw2-settlement-runbook.test.ts`: 1 file passed, 43 tests passed, 0 failed, 0 skipped.
- `git status --short` lists only the three modified docs.

**Deviations**
- The suggested SCRATCH mkdir was blocked by a permission prompt and I did not use it. The checks needed no log files.
- I did not read `agent-browser --version`, because T3 doesn't require it.
- In the guide, I wrote "Each of those four runs `cli.ts authorize`, which itself (`writeCapability`): …" as one prose paragraph rather than sub-bullets, to keep it prose only.

**Blocked**
- None.

**Open questions**
- [TO CONFIRM] The `src/app.ts:119-124` anchor will go stale again when `app.ts` changes. I kept it only because the task asked for a corrected line reference.
