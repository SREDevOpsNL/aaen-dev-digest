No security findings in the supplied change.

I checked every claim the docs make against the current source. I did not run anything, and I did not read any `clones/` directory.

**Rate-limit claims** (`server/docs/architecture.md`, `docs/architecture/00_ARCHITECTURE_OVERVIEW.md`), checked against `server/src/app.ts`:
- The loopback set is `127.0.0.1`, `::1` and `::ffff:127.0.0.1` (line 42).
- `loopbackOnGlobalLimit` returns true only for loopback and only when `req.routeOptions.config?.rateLimit == null` (line 51).
- The exemption is added only when `config.experiment` is set (line 122), so route-level limits still apply and the `POST /experiments/runs` 10/min example holds.
- The corrected citation `src/app.ts:119-124` matches the `if (config.nodeEnv !== 'test')` block and its `rateLimit` registration.
- The new wording does not overstate the exemption. It says "experiment mode", "loopback" and "only on routes without their own limit".

**Operator guide bullet** (`docs/plans/HW2-experiment-operator-guide.md`), checked against `writeCapability` in `server/src/experiments/hw2/cli.ts`:
- `writeExclusive` opens with `'wx'` and mode `0o600`, so it never replaces a file and fails on a symlink at either path. That covers `capability.json` and `capability.token` (lines 77-84, 153, 158).
- `otherLiveCapabilities` refuses while another `hw2f-*` stack directory holds a `capability.json`, using `lstat`, so a symlink counts (lines 87-99, 136-137).
- `authorize.lock` is created exclusively, removed in `finally`, and a leftover one is refused rather than stolen (lines 122-132).
- The guide is right that this lock is separate from `authorization.lock`. It is held only for the one `authorize` command, and it does not run the envelope check.
- The edit is prose only, with no bash fence changed. The guide cites `writeCapability` by name.

**agent-browser pin**, checked against `.github/workflows/e2e-web.yml` line 120:
- CI runs `npm i -g agent-browser@0.45.1`, which matches the docs and the `scripts/e2e.sh` warning string.
- The pin is a supply-chain improvement, because CI no longer installs whatever version is latest.
- The `e2e.sh` change alters only a warning string, so no shell or argument-injection surface is added.

**Test diagnostics** (`server/test/hw2-settlement-runbook.test.ts`):
- The change only returns `stdout` and `stderr` and adds them to assertion messages.
- The test environment is stubbed (`PATH`, `HOME`, and a temp home), and I found no real secret in that output. Nothing is persisted or sent over the network.
- `out` is unchanged, so other tests are unaffected.

**Out of scope, not caused by this change:**
- `src/app.ts` uses `req.ip` for the loopback check. If `trustProxy` were ever enabled in experiment mode, a proxied client could appear as loopback. This code was not touched, and I did not check whether `trustProxy` is set.
- The `/health` citation `src/app.ts:100-104` in `server/docs/architecture.md` now looks stale. The handlers sit around lines 127-138. This is a doc-accuracy issue, not a security one.
