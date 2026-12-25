// node --test scripts/check-changed-paths.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { check, globToRegExp, matchesAny } from "./check-changed-paths.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "check-changed-paths.mjs");
const SPEC_GLOBS = ["specs/**", "*/specs/**"];

/** A throwaway repo whose `main` holds a spec, a doc and a source file. */
function fixtureRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), "check-changed-paths-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "check-changed-paths test");
  write(dir, "specs/01-old.md", "# old\n");
  write(dir, "docs/guide.md", "# guide\n");
  write(dir, "server/src/app.ts", "export {};\n");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "feature");
  return { dir, git, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function write(dir, file, content) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
}

function withRepo(fn) {
  const repo = fixtureRepo();
  try {
    fn(repo);
  } finally {
    repo.cleanup();
  }
}

const run = (dir, args) => spawnSync(process.execPath, [SCRIPT, "--cwd", dir, "--base", "main", ...args], { encoding: "utf8" });

test("glob semantics: ** spans directories, * stays in one segment", () => {
  assert.ok(globToRegExp("specs/**").test("specs/06-x.md"));
  assert.ok(globToRegExp("specs/**").test("specs/sub/dir/x.md"));
  assert.ok(globToRegExp("*/specs/**").test("client/specs/02-x.md"));
  assert.ok(!globToRegExp("*/specs/**").test("a/b/specs/x.md"));
  assert.ok(!globToRegExp("specs/**").test("docs/specs/x.md"));
  assert.ok(globToRegExp("**/README.md").test("README.md"));
  assert.ok(globToRegExp("**/README.md").test("a/b/README.md"));
  assert.ok(!globToRegExp("specs/*.md").test("specs/a/b.md"));
  assert.ok(!matchesAny("specsX/a.md", ["specs/**"]));
});

test("an allowed new spec and an edited spec pass", () => {
  withRepo(({ dir }) => {
    write(dir, "specs/06-new.md", "# new\n");
    write(dir, "specs/01-old.md", "# old, edited\n");
    write(dir, "client/specs/02-x.md", "# client spec\n");
    const r = check({ cwd: dir, base: "main", allow: SPEC_GLOBS });
    assert.deepEqual(r.violations, []);
    assert.deepEqual(r.paths, ["client/specs/02-x.md", "specs/01-old.md", "specs/06-new.md"]);
    const cli = run(dir, ["--allow", "specs/**", "--allow", "*/specs/**"]);
    assert.equal(cli.status, 0, cli.stderr);
  });
});

test("an edit outside the allowed globs fails", () => {
  withRepo(({ dir }) => {
    write(dir, "specs/06-new.md", "# new\n");
    write(dir, "server/src/app.ts", "export const x = 1;\n");
    const cli = run(dir, ["--allow", "specs/**"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /server\/src\/app\.ts/);
    assert.doesNotMatch(cli.stderr, /specs\/06-new\.md/);
  });
});

test("an untracked file outside the allowed globs fails", () => {
  withRepo(({ dir }) => {
    write(dir, "notes.txt", "scratch\n");
    const r = check({ cwd: dir, base: "main", allow: SPEC_GLOBS });
    assert.deepEqual(r.violations, ["notes.txt"]);
  });
});

test("staged and committed changes count, not only the working tree", () => {
  withRepo(({ dir, git }) => {
    write(dir, "docs/guide.md", "# staged\n");
    git("add", "docs/guide.md");
    write(dir, "server/src/committed.ts", "export {};\n");
    git("add", "server/src/committed.ts");
    git("commit", "-q", "-m", "on feature");
    write(dir, "docs/guide.md", "# staged\n"); // unchanged since staging
    const r = check({ cwd: dir, base: "main", allow: SPEC_GLOBS });
    assert.deepEqual(r.violations, ["docs/guide.md", "server/src/committed.ts"]);
  });
});

test("a rename out of an allowed folder fails on its new path; a delete counts too", () => {
  withRepo(({ dir, git }) => {
    git("mv", "specs/01-old.md", "docs/01-old.md");
    let r = check({ cwd: dir, base: "main", allow: SPEC_GLOBS });
    assert.deepEqual(r.violations, ["docs/01-old.md"]);
    git("mv", "docs/01-old.md", "specs/01-old.md");
    git("rm", "-q", "docs/guide.md");
    r = check({ cwd: dir, base: "main", allow: SPEC_GLOBS });
    assert.deepEqual(r.violations, ["docs/guide.md"]);
  });
});

test("subagent worktrees under .claude/worktrees never count", () => {
  withRepo(({ dir }) => {
    write(dir, ".claude/worktrees/agent-1/server/src/x.ts", "export {};\n");
    const r = check({ cwd: dir, base: "main", allow: SPEC_GLOBS });
    assert.deepEqual(r.paths, []);
  });
});

test("usage errors and a bad base exit 2", () => {
  withRepo(({ dir }) => {
    assert.equal(run(dir, []).status, 2);
    assert.equal(run(dir, ["--allow"]).status, 2);
    assert.equal(run(dir, ["--allow", "specs/**", "--bogus"]).status, 2);
    const bad = spawnSync(process.execPath, [SCRIPT, "--cwd", dir, "--base", "no-such-ref", "--allow", "specs/**"], { encoding: "utf8" });
    assert.equal(bad.status, 2);
  });
});

test("commits that land on the base branch after branching never count", () => {
  withRepo(({ dir, git }) => {
    git("checkout", "-q", "main");
    write(dir, "server/src/later.ts", "export {};\n");
    git("add", ".");
    git("commit", "-q", "-m", "main moved on");
    git("checkout", "-q", "feature");
    write(dir, "specs/06-new.md", "# new\n");
    const r = check({ cwd: dir, base: "main", allow: SPEC_GLOBS });
    assert.deepEqual(r.violations, []);
    assert.deepEqual(r.paths, ["specs/06-new.md"]);
  });
});

test("with a snapshot, changes already in the checkout are not the turn's, unless the turn changed them again", () => {
  withRepo(({ dir }) => {
    write(dir, "server/src/app.ts", "export const userWork = 1;\n"); // the user's uncommitted work
    write(dir, "notes.txt", "user scratch\n");
    const snapFile = path.join(dir, "..", `${path.basename(dir)}.snap.json`);
    const save = spawnSync(process.execPath, [SCRIPT, "--cwd", dir, "--base", "main", "--save-snapshot", snapFile], { encoding: "utf8" });
    assert.equal(save.status, 0, save.stderr);

    write(dir, "specs/06-new.md", "# new\n"); // the agent's turn
    let cli = run(dir, ["--snapshot", snapFile, "--allow", "specs/**"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /2 unchanged since the snapshot, not counted/);

    write(dir, "notes.txt", "agent touched this\n"); // the turn edits a pre-existing change
    write(dir, "docs/new.md", "# stray\n"); // and adds a stray file
    cli = run(dir, ["--snapshot", snapFile, "--allow", "specs/**"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /docs\/new\.md/);
    assert.match(cli.stderr, /notes\.txt/);
    assert.doesNotMatch(cli.stderr, /server\/src\/app\.ts/);
    assert.match(cli.stderr, /Nothing was reverted/);
    rmSync(snapFile, { force: true });
  });
});

test("--save-snapshot refuses --allow", () => {
  withRepo(({ dir }) => {
    assert.equal(run(dir, ["--save-snapshot", "x.json", "--allow", "specs/**"]).status, 2);
  });
});

test("prose specs in e2e/specs match the Markdown glob; executable flows do not", () => {
  const globs = ["specs/**", "client/specs/**", "server/specs/**", "reviewer-core/specs/**", "mcp/specs/**", "e2e/specs/**/*.md"];
  assert.ok(matchesAny("e2e/specs/written/07-context.md", globs));
  assert.ok(matchesAny("e2e/specs/README.md", globs));
  assert.ok(!matchesAny("e2e/specs/07-context.flow.json", globs));
  assert.ok(matchesAny("mcp/specs/01-x.md", globs));
});
