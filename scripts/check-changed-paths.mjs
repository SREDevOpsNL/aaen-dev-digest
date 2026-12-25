#!/usr/bin/env node
// Deterministic write boundary for an agent turn: reports every path the turn
// changed outside the allowed globs. The SDD workflow runs it around every
// spec-creator turn, and run-plan around every writing subagent, because a
// prompt rule is not a permission (docs/workflow/spec-driven-development.md).
//
//   # before the turn: record what is already changed
//   node scripts/check-changed-paths.mjs --save-snapshot <file> [--base origin/main]
//   # after the turn: check only what the turn changed
//   node scripts/check-changed-paths.mjs --snapshot <file> --allow 'specs/**' [--allow …]
//
// Changed paths are compared against the merge-base of `--base` and HEAD, so
// commits that land on the base branch later never count. Committed, staged,
// unstaged and untracked changes all count; a rename counts as a delete plus
// an add, so both paths must be allowed. With `--snapshot`, a path counts only
// if it is new since the snapshot or its content changed since it; changes
// that were already in the checkout are not the turn's. `.claude/worktrees/**`
// (subagent worktrees, ignored only through .git/info/exclude) never counts.
//
// The script only reports. It never reverts: the orchestrator shows the
// violations to the human and leaves the files out of any commit.
//
// Exit 0: every counted path allowed (or snapshot saved). Exit 1: violations,
// listed on stderr. Exit 2: usage or Git error. Plain Node, no dependencies.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ALWAYS_IGNORED = [".claude/worktrees/**"];

/** Glob to RegExp: `**` spans directories, `*` and `?` stay within one segment. */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        // `**/` matches zero or more whole directories; a trailing `**` matches the rest.
        if (glob[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${re}$`);
}

export const matchesAny = (file, globs) => globs.some((g) => globToRegExp(g).test(file));

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const splitZ = (out) => out.split("\0").filter(Boolean);

/** The merge-base of `base` and HEAD: the point this branch started from. */
export function mergeBase({ cwd, base }) {
  return git(cwd, ["merge-base", base, "HEAD"]).trim();
}

/** Every path that differs from the merge-base, plus untracked files, deduplicated and sorted. */
export function changedPaths({ cwd, base }) {
  const from = mergeBase({ cwd, base });
  const tracked = splitZ(git(cwd, ["diff", "--name-only", "--no-renames", "-z", from]));
  const untracked = splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]));
  return [...new Set([...tracked, ...untracked])]
    .filter((p) => !matchesAny(p, ALWAYS_IGNORED))
    .sort();
}

/** Content fingerprint of a working-tree path; null when it does not exist (deleted). */
function fingerprint(cwd, file) {
  const full = path.join(cwd, file);
  if (!existsSync(full)) return null;
  return createHash("sha256").update(readFileSync(full)).digest("hex");
}

export function takeSnapshot({ cwd, base }) {
  const files = {};
  for (const p of changedPaths({ cwd, base })) files[p] = fingerprint(cwd, p);
  return { base, merge_base: mergeBase({ cwd, base }), files };
}

export function check({ cwd, base, allow, snapshot = null }) {
  let paths = changedPaths({ cwd, base });
  let preExisting = [];
  if (snapshot) {
    const before = snapshot.files ?? {};
    preExisting = paths.filter((p) => p in before && before[p] === fingerprint(cwd, p));
    paths = paths.filter((p) => !preExisting.includes(p));
  }
  return { paths, preExisting, violations: paths.filter((p) => !matchesAny(p, allow)) };
}

function parseArgs(argv) {
  const opts = { base: "origin/main", cwd: process.cwd(), allow: [], saveSnapshot: null, snapshot: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--allow") opts.allow.push(next());
    else if (a === "--base") opts.base = next();
    else if (a === "--cwd") opts.cwd = next();
    else if (a === "--save-snapshot") opts.saveSnapshot = next();
    else if (a === "--snapshot") opts.snapshot = next();
    else throw new Error(`unknown argument: ${a}`);
  }
  if (opts.saveSnapshot && (opts.allow.length > 0 || opts.snapshot)) throw new Error("--save-snapshot takes no --allow or --snapshot");
  if (!opts.saveSnapshot && opts.allow.length === 0) throw new Error("at least one --allow <glob> is required");
  return opts;
}

const USAGE =
  "usage: node scripts/check-changed-paths.mjs --save-snapshot <file> [--base <ref>] [--cwd <dir>]\n" +
  "       node scripts/check-changed-paths.mjs --allow <glob> [--allow <glob>…] [--snapshot <file>] [--base <ref>] [--cwd <dir>]";

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`check-changed-paths: ${e.message}`);
    console.error(USAGE);
    process.exit(2);
  }
  try {
    if (opts.saveSnapshot) {
      const snap = takeSnapshot(opts);
      writeFileSync(opts.saveSnapshot, `${JSON.stringify(snap, null, 2)}\n`);
      console.log(`check-changed-paths: snapshot of ${Object.keys(snap.files).length} already-changed path(s) saved`);
      return;
    }
    const snapshot = opts.snapshot ? JSON.parse(readFileSync(opts.snapshot, "utf8")) : null;
    const result = check({ ...opts, snapshot });
    const note = result.preExisting.length ? ` (${result.preExisting.length} unchanged since the snapshot, not counted)` : "";
    if (result.violations.length > 0) {
      console.error(`check-changed-paths: ${result.violations.length} path(s) outside ${opts.allow.join(", ")}${note}:`);
      for (const p of result.violations) console.error(`  ${p}`);
      console.error("Nothing was reverted. Show these to the human and keep them out of the commit.");
      process.exit(1);
    }
    console.log(`check-changed-paths: ${result.paths.length} changed path(s), all within ${opts.allow.join(", ")}${note}`);
  } catch (e) {
    console.error(`check-changed-paths: ${(e.stderr || e.message).toString().trim()}`);
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
