No security findings in the supplied change.

I checked these points:

- **Rate-limit docs** (`server/docs/architecture.md`, `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`): they match `server/src/app.ts`.
  - The exemption is registered only when `config.experiment` is set.
  - It covers only `127.0.0.1`, `::1` and `::ffff:127.0.0.1`.
  - It applies only where `req.routeOptions.config?.rateLimit == null`, so a route's own limit still applies.
  - The global limit is skipped when `nodeEnv` is `test`.
  - The docs state the exemption's scope accurately and don't widen it.
  - I did not check the "10 per minute" figure for `POST /experiments/runs`. I only confirmed the code comment mentions a 10-per-minute limit on that route.
  - I did not check the `DEVDIGEST_EXPERIMENT_*` environment variable name. The code only tests `config.experiment`, and I did not trace how it is set.
- **Operator guide prose** (`docs/plans/HW2-experiment-operator-guide.md`): the claims about `cli.ts authorize` match `server/src/experiments/hw2/cli.ts`.
  - It creates files with `openSync(path, 'wx', 0o600)`, so it does not replace anything, and it refuses a symlink.
  - It refuses while another `hw2f-*` stack holds a `capability.json`.
  - It takes `authorize.lock` at `dir/../authorize.lock`, shared across stacks.
  - I did not read the full body of `cli.ts` (around lines 100–160). So "a leftover lock is refused, not stolen" and "held only for the write" are unverified.
  - The edit changes prose only, and no bash fence changed.
- **agent-browser pin**: `.github/workflows/e2e-web.yml:120` pins `agent-browser@0.45.1`, which matches every doc and `scripts/e2e.sh` edit. The pin is an exact version, which improves supply-chain posture. Nothing unsafe was added to `scripts/e2e.sh`: only the hint string changed.
- **Test file** (`server/test/hw2-settlement-runbook.test.ts`): the diagnostics print the stdout, stderr, exit code and signal of the stubbed lifecycles. The environment the test passes in is `PATH`, `HOME` (a temp directory) and a few test variables, so I found no real secrets in that output. Test assertions are unchanged, and no production code changed.
