#!/usr/bin/env node
// Deterministic write boundary for an agent stage: fails when any changed,
// staged or untracked path lies outside the allowed globs. The SDD workflow
// runs it after every spec-creator turn, because a prompt rule is not a
// permission (docs/workflow/spec-driven-development.md, stage 1).
//
//   node scripts/check-changed-paths.mjs --allow 'specs/**' --allow '*/specs/**' [--base origin/main] [--cwd <dir>]
//
// Paths are compared against the base tree and the working tree together, so
// committed, staged, unstaged and untracked changes all count. Renames count
// as a delete plus an add: both paths must be allowed. `.claude/worktrees/**`
// (subagent worktrees, ignored only through .git/info/exclude) never counts.
//
// Exit 0: every path allowed. Exit 1: violations, listed on stderr.
// Exit 2: usage or Git error. Plain Node, no dependencies.
import { execFileSync } from "node:child_process";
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

/** Every path that differs from `base`, plus untracked files, deduplicated and sorted. */
export function changedPaths({ cwd, base }) {
  const tracked = splitZ(git(cwd, ["diff", "--name-only", "--no-renames", "-z", base]));
  const untracked = splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]));
  return [...new Set([...tracked, ...untracked])]
    .filter((p) => !matchesAny(p, ALWAYS_IGNORED))
    .sort();
}

export function check({ cwd, base, allow }) {
  const paths = changedPaths({ cwd, base });
  return { paths, violations: paths.filter((p) => !matchesAny(p, allow)) };
}

function parseArgs(argv) {
  const opts = { base: "origin/main", cwd: process.cwd(), allow: [] };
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
    else throw new Error(`unknown argument: ${a}`);
  }
  if (opts.allow.length === 0) throw new Error("at least one --allow <glob> is required");
  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`check-changed-paths: ${e.message}`);
    console.error("usage: node scripts/check-changed-paths.mjs --allow <glob> [--allow <glob>…] [--base <ref>] [--cwd <dir>]");
    process.exit(2);
  }
  let result;
  try {
    result = check(opts);
  } catch (e) {
    console.error(`check-changed-paths: git failed: ${(e.stderr || e.message).toString().trim()}`);
    process.exit(2);
  }
  if (result.violations.length > 0) {
    console.error(`check-changed-paths: ${result.violations.length} path(s) outside ${opts.allow.join(", ")}:`);
    for (const p of result.violations) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`check-changed-paths: ${result.paths.length} changed path(s), all within ${opts.allow.join(", ")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
