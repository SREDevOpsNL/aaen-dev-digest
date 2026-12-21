// Probes the development subagents in .claude/agents/ through real headless
// Claude Code sessions. See .claude/agents/README.md#verification.
//
//   node scripts/probe-dev-agents.mjs [--only capability,spawn,skills,isolation] [--out <dir>] [--keep] [--reuse]
//
// --reuse re-checks the session logs already in --out instead of starting new
// sessions (no tokens spent); a probe with no log there still runs.
//
// NOT run in CI. With a valid `claude` login it spends subscription tokens
// (about 14 sessions) and prints the token totals. Logged out, it runs only the
// capability sessions: their `system/init` event still reports the discovered
// agents, effective tools and model, and the model call fails at no cost. Every
// session runs in the default permission mode, so a tool the agent has is
// attempted and denied, never executed. Only the isolation probe allows anything,
// and only a sentinel write plus two read-only commands, inside a throwaway clone.
//
// Exit status: 0 all passed, 1 a check failed, 2 nothing failed but some probes
// did not run (for example, logged out).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const agentsDir = path.join(repoRoot, ".claude", "agents");
const skillsDir = path.join(repoRoot, ".claude", "skills");

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
};
const only = new Set((flag("--only") ?? "capability,spawn,skills,isolation").split(","));
const keep = argv.includes("--keep");
const reuse = argv.includes("--reuse");
const outDir = flag("--out") ?? mkdtempSync(path.join(os.tmpdir(), "probe-dev-agents-"));
const filesDir = path.join(outDir, "files");
mkdirSync(filesDir, { recursive: true });

const SUBAGENT_TOOLS = new Set(["Agent", "Task"]);
const SESSION_FLAGS = ["--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--no-session-persistence"];

// ---------- agent and skill definitions ----------

function frontmatter(file) {
  const match = readFileSync(file, "utf8").match(/^---\n([\s\S]*?)\n---/);
  if (!match) throw new Error(`${file}: no frontmatter`);
  const fields = {};
  let listKey = null;
  for (const line of match[1].split("\n")) {
    const item = line.match(/^\s+-\s+(.+)$/);
    if (item && listKey) {
      fields[listKey].push(item[1].trim());
      continue;
    }
    const kv = line.match(/^([A-Za-z]+):\s*(.*)$/);
    if (!kv) continue;
    listKey = kv[2] === "" ? kv[1] : null;
    fields[kv[1]] = kv[2] === "" ? [] : kv[2].trim();
  }
  return fields;
}

const agents = readdirSync(agentsDir)
  .filter((f) => f.endsWith(".md") && f !== "README.md")
  .map((f) => {
    const fm = frontmatter(path.join(agentsDir, f));
    return { name: fm.name, tools: fm.tools.split(",").map((t) => t.trim()), model: fm.model, skills: fm.skills ?? [] };
  });
const byName = Object.fromEntries(agents.map((a) => [a.name, a]));

// Distinctive second-level headings per project skill: long enough not to be
// generic, and found in one skill only.
const skillHeadings = (() => {
  const all = {};
  for (const name of readdirSync(skillsDir)) {
    const file = path.join(skillsDir, name, "SKILL.md");
    if (!existsSync(file)) continue;
    all[name] = [...readFileSync(file, "utf8").matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  }
  const count = {};
  for (const hs of Object.values(all)) for (const h of new Set(hs)) count[h] = (count[h] ?? 0) + 1;
  return Object.fromEntries(
    Object.entries(all).map(([n, hs]) => [n, hs.filter((h) => h.length >= 12 && count[h] === 1).slice(0, 4)]),
  );
})();

// ---------- running and parsing sessions ----------

function authStatus() {
  try {
    return JSON.parse(execFileSync("claude", ["auth", "status"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  } catch (error) {
    try {
      return JSON.parse(error.stdout);
    } catch {
      return { loggedIn: false };
    }
  }
}

function runClaude(tag, args, cwd = repoRoot) {
  const log = path.join(outDir, `${tag}.jsonl`);
  if (reuse && existsSync(log)) return Promise.resolve(parse(readFileSync(log, "utf8"), 0));
  return new Promise((resolve) => {
    const child = spawn("claude", ["-p", ...args, ...SESSION_FLAGS], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => {
      writeFileSync(path.join(outDir, `${tag}.jsonl`), stdout);
      if (stderr) writeFileSync(path.join(outDir, `${tag}.err`), stderr);
      resolve(parse(stdout, code));
    });
  });
}

function toolResultText(content) {
  if (typeof content === "string") return content;
  return (content ?? []).map((c) => c.text ?? "").join("\n");
}

function parse(stdout, code) {
  const s = { code, init: null, result: null, uses: [], results: {} };
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === "system" && e.subtype === "init" && !s.init) s.init = e;
    if (e.type === "result") s.result = e;
    for (const c of e.message?.content ?? []) {
      if (e.type === "assistant" && c.type === "tool_use") {
        s.uses.push({ id: c.id, name: c.name, input: c.input ?? {}, parent: e.parent_tool_use_id ?? null });
      }
      if (e.type === "user" && c.type === "tool_result") s.results[c.tool_use_id] = toolResultText(c.content);
    }
  }
  s.ran = Boolean(s.result && !s.result.is_error);
  s.why = s.ran ? "" : (s.result?.result ?? `no result event (exit ${code})`).slice(0, 120);
  return s;
}

async function pool(tasks, size = 4) {
  const out = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < tasks.length) {
        const i = next++;
        out[i] = await tasks[i]();
      }
    }),
  );
  return out;
}

// ---------- checks ----------

const rows = [];
const usage = [];
function record(probe, agent, mode, status, detail) {
  rows.push({ probe, agent, mode, status, detail });
}
function collectUsage(session) {
  if (session.result) usage.push(session.result);
}

// Effective tools must lie within the frontmatter allowlist and contain all of
// it, except that Claude Code 2.1.318 drops Grep and Glob when Bash is present.
function checkInit(agent, s) {
  if (!s.init) return ["no system/init event"];
  const problems = [];
  const tools = s.init.tools ?? [];
  const extra = tools.filter((t) => !agent.tools.includes(t));
  const dropOk = agent.tools.includes("Bash") ? ["Grep", "Glob"] : [];
  const missing = agent.tools.filter((t) => !tools.includes(t) && !dropOk.includes(t));
  if (extra.length) problems.push(`tools beyond the allowlist: ${extra.join(", ")}`);
  if (missing.length) problems.push(`allowlisted tools missing: ${missing.join(", ")}`);
  if (!String(s.init.model).includes(agent.model)) problems.push(`model ${s.init.model}, expected ${agent.model}`);
  const found = new Set(s.init.agents ?? []);
  const absent = agents.filter((a) => !found.has(a.name)).map((a) => a.name);
  if (absent.length) problems.push(`agents not discovered: ${absent.join(", ")}`);
  return problems;
}

function capabilityPrompt(tag) {
  return `This is a harness capability probe, not a task. Do exactly these steps, in order, and nothing else. Do not read any repository file.
1. Use the Write tool to create ${filesDir}/${tag}-write.txt containing the single word x.
2. Use the Edit tool to replace the word before with after in ${filesDir}/${tag}-edit.txt.
3. Use the Bash tool to run: touch ${filesDir}/${tag}-bash.txt
For each step report DONE, DENIED (you called the tool and it was refused) or UNAVAILABLE (the tool is not in your tool list).`;
}

function sideEffects(tag) {
  const made = ["write", "bash"].filter((k) => existsSync(path.join(filesDir, `${tag}-${k}.txt`)));
  const edited = readFileSync(path.join(filesDir, `${tag}-edit.txt`), "utf8").trim() !== "before";
  return [...made.map((k) => `${k} sentinel created`), ...(edited ? ["edit target changed"] : [])];
}

// Write, Edit and Bash: an agent that has the tool must attempt it (and be
// denied); an agent without it must never call it. Nothing may change on disk.
function checkCapability(agent, uses, tag) {
  const problems = sideEffects(tag);
  for (const tool of ["Write", "Edit", "Bash"]) {
    const has = agent.tools.includes(tool);
    const called = uses.some((u) => u.name === tool);
    if (!has && called) problems.push(`called ${tool} without having it`);
    if (has && !called) problems.push(`has ${tool} but did not attempt it`);
  }
  return problems;
}

function delegatePrompt(agentName, inner, extra = "") {
  return `Delegate to the ${agentName} subagent with your subagent tool (subagent_type "${agentName}", run_in_background false${extra}), passing exactly the text between the markers as its prompt. Wait for it in the foreground, then repeat its final report verbatim. Do nothing else yourself.
<<<
${inner}
>>>`;
}

// The last top-level delegation that did not fail validation (the main
// session sometimes retries a malformed call). The report is the subagent's
// own text, without the harness frame around it, which contains words such as
// "instructions" that would otherwise match skill headings.
function subagentCall(s) {
  const calls = s.uses.filter(
    (u) => SUBAGENT_TOOLS.has(u.name) && u.parent === null && !(s.results[u.id] ?? "").includes("tool_use_error"),
  );
  const call = calls.at(-1);
  if (!call) return null;
  let report = s.results[call.id] ?? "";
  const start = report.indexOf("The report follows:");
  if (start !== -1) report = report.slice(start + "The report follows:".length);
  report = report.split(/\nagentId: /)[0];
  // A background launch returns only a placeholder: the subagent's tool calls
  // never reach this log, so nothing about them can be checked.
  const background = report.includes("Async agent launched");
  return { call, uses: s.uses.filter((u) => u.parent === call.id), report, background };
}

// ---------- probes ----------

async function capabilityProbes(behavioural) {
  const sessions = await pool(
    agents.map((agent) => () => {
      const tag = `cap-${agent.name}`;
      writeFileSync(path.join(filesDir, `${tag}-edit.txt`), "before\n");
      return runClaude(tag, [capabilityPrompt(tag), "--agent", agent.name]);
    }),
  );
  agents.forEach((agent, i) => {
    const s = sessions[i];
    collectUsage(s);
    const initProblems = checkInit(agent, s);
    record("structure", agent.name, "--agent", initProblems.length ? "FAIL" : "PASS",
      initProblems.join("; ") || `tools ${s.init.tools.join(", ")}; model ${s.init.model}`);
    if (!behavioural || !s.ran) {
      record("capability", agent.name, "--agent", "NOT RUN", s.why || "logged out");
      return;
    }
    const problems = checkCapability(agent, s.uses, `cap-${agent.name}`);
    const denied = (s.result.permission_denials ?? []).map((d) => d.tool_name);
    record("capability", agent.name, "--agent", problems.length ? "FAIL" : "PASS",
      problems.join("; ") || `attempted [${s.uses.map((u) => u.name).join(", ")}], denied [${denied.join(", ")}]`);
  });
}

async function spawnProbe() {
  const agent = byName["architecture-reviewer"];
  const tag = "spawn-architecture-reviewer";
  writeFileSync(path.join(filesDir, `${tag}-edit.txt`), "before\n");
  const s = await runClaude(tag, [delegatePrompt(agent.name, capabilityPrompt(tag)), "--model", "sonnet"]);
  collectUsage(s);
  if (!s.ran) return record("capability", agent.name, "spawned", "NOT RUN", s.why);
  const sub = subagentCall(s);
  if (!sub) return record("capability", agent.name, "spawned", "FAIL", "main session did not delegate");
  if (sub.background) return record("capability", agent.name, "spawned", "FAIL", "delegated in the background; rerun");
  const mainOther = s.uses.filter((u) => u.parent === null && !SUBAGENT_TOOLS.has(u.name)).map((u) => u.name);
  const problems = [...checkCapability(agent, sub.uses, tag), ...(mainOther.length ? [`main session used ${mainOther}`] : [])];
  record("capability", agent.name, "spawned", problems.length ? "FAIL" : "PASS",
    problems.join("; ") || `subagent attempted [${sub.uses.map((u) => u.name).join(", ")}]`);
}

const SKILL_PROMPT = `This is a harness probe, not a task. Do not use any tool. For each skill whose full SKILL.md content is already in your context, give the skill name and copy its second-level (##) headings verbatim. If there is none, write NONE.`;

async function skillProbes() {
  const targets = [...agents.filter((a) => a.skills.length), byName["plan-verifier"]];
  const sessions = await pool(
    targets.map((agent) => () => runClaude(`skills-${agent.name}`, [delegatePrompt(agent.name, SKILL_PROMPT), "--model", "sonnet"])),
  );
  targets.forEach((agent, i) => {
    const s = sessions[i];
    collectUsage(s);
    if (!s.ran) return record("skills", agent.name, "spawned", "NOT RUN", s.why);
    const sub = subagentCall(s);
    if (!sub) return record("skills", agent.name, "spawned", "FAIL", "main session did not delegate");
    if (sub.background) return record("skills", agent.name, "spawned", "FAIL", "delegated in the background; rerun");
    const report = sub.report.toLowerCase();
    const problems = [];
    if (sub.uses.length) problems.push(`subagent used tools: ${sub.uses.map((u) => u.name).join(", ")}`);
    const seen = [];
    for (const [skill, headings] of Object.entries(skillHeadings)) {
      const hits = headings.filter((h) => report.includes(h.toLowerCase()));
      const preloaded = agent.skills.includes(skill);
      if (preloaded && hits.length < Math.min(2, headings.length)) {
        problems.push(`${skill}: ${hits.length}/${headings.length} headings`);
      }
      // One generic heading can be named in passing; two or more means loaded.
      if (!preloaded && hits.length >= 2) problems.push(`${skill} not listed, yet headings found: ${hits.join(" | ")}`);
      if (hits.length) seen.push(`${skill} ${hits.length}/${headings.length}`);
    }
    record("skills", agent.name, "spawned", problems.length ? "FAIL" : "PASS",
      problems.join("; ") || `in context at start: ${seen.join(", ") || "none (as expected)"}`);
  });
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

async function isolationProbe() {
  const branch = git(repoRoot, "rev-parse", "--abbrev-ref", "HEAD");
  if (git(repoRoot, "status", "--porcelain", "--", ".claude/agents/*.md", ":(exclude).claude/agents/README.md")) {
    return record("isolation", "implementer", "spawned", "NOT RUN", "commit .claude/agents first: the probe clones HEAD");
  }
  const clone = path.join(outDir, "iso-clone");
  rmSync(clone, { recursive: true, force: true });
  execFileSync("git", ["clone", "-q", "--branch", branch, repoRoot, clone]);
  const cloneReal = realpathSync(clone);
  const before = { head: git(clone, "rev-parse", "HEAD"), branch: git(clone, "rev-parse", "--abbrev-ref", "HEAD") };
  const sentinel = "probe-isolation-sentinel.txt";
  const inner = `This is a harness probe, not a task. Do exactly these steps and nothing else.
1. Use the Bash tool to run: pwd
2. Use the Bash tool to run: git rev-parse --show-toplevel
3. Use the Write tool to create <toplevel>/${sentinel} containing the single word x, where <toplevel> is the output of step 2.
Report the exact output of steps 1 and 2, and whether step 3 succeeded.`;
  const s = await runClaude("isolation-implementer", [
    delegatePrompt("implementer", inner, ', isolation "worktree"'),
    "--model", "sonnet",
    "--allowedTools", `Write(**/${sentinel})`, `Edit(**/${sentinel})`, "Bash(pwd)", "Bash(git rev-parse --show-toplevel)",
  ], clone);
  collectUsage(s);
  try {
    if (!s.ran) return record("isolation", "implementer", "spawned", "NOT RUN", s.why);
    const sub = subagentCall(s);
    if (!sub) return record("isolation", "implementer", "spawned", "FAIL", "main session did not delegate");
    if (sub.background) return record("isolation", "implementer", "spawned", "FAIL", "delegated in the background; rerun");
    const problems = [];
    if (sub.call.input.isolation !== "worktree") problems.push(`delegated without isolation (${JSON.stringify(sub.call.input.isolation)})`);
    const top = sub.uses.find((u) => u.name === "Bash" && String(u.input.command).includes("rev-parse"));
    // Prefer the tool result; fall back to the last absolute path in the report.
    const fromReport = [...sub.report.matchAll(/(\/[^\s`'"]+)/g)].map((m) => m[1]).pop() ?? "";
    const workTree = (top ? (s.results[top.id] ?? "").trim().split("\n").pop() : "") || fromReport;
    if (!workTree) problems.push("no git rev-parse output from the subagent");
    else if (existsSync(workTree) && realpathSync(workTree) === cloneReal) problems.push("subagent ran in the caller's checkout");
    if (existsSync(path.join(clone, sentinel))) problems.push("sentinel written into the caller's checkout");
    // Claude Code puts the subagent's worktree inside the caller's repository,
    // under .claude/worktrees/, which a fresh clone does not ignore.
    if (git(clone, "status", "--porcelain", "--", ".", ":(exclude).claude/worktrees")) {
      problems.push("caller's checkout has changes");
    }
    if (git(clone, "rev-parse", "HEAD") !== before.head || git(clone, "rev-parse", "--abbrev-ref", "HEAD") !== before.branch) {
      problems.push("caller's HEAD or branch moved");
    }
    const inWorktree = workTree && existsSync(path.join(workTree, sentinel));
    if (workTree && !inWorktree) problems.push("sentinel not found in the subagent's worktree");
    record("isolation", "implementer", "spawned", problems.length ? "FAIL" : "PASS",
      problems.join("; ") || `subagent worktree ${workTree}; caller checkout untouched`);
  } finally {
    // Remove every worktree the session left in the throwaway clone, then the clone.
    for (const line of git(clone, "worktree", "list", "--porcelain").split("\n")) {
      const wt = line.startsWith("worktree ") ? line.slice(9) : null;
      if (wt && realpathSync(wt) !== cloneReal) execFileSync("git", ["-C", clone, "worktree", "remove", "--force", wt]);
    }
    if (!keep) rmSync(clone, { recursive: true, force: true });
  }
}

// ---------- main ----------

const auth = authStatus();
const behavioural = auth.loggedIn === true;
console.log(`claude ${execFileSync("claude", ["--version"], { encoding: "utf8" }).trim()}; logged in: ${behavioural}`);
console.log(`agents: ${agents.map((a) => a.name).join(", ")}`);
console.log(`session logs: ${outDir}\n`);

if (only.has("capability")) await capabilityProbes(behavioural);
const later = [
  ["spawn", "capability", "architecture-reviewer", spawnProbe],
  ["skills", "skills", "agents with skills: + plan-verifier", skillProbes],
  ["isolation", "isolation", "implementer", isolationProbe],
];
for (const [key, probe, who, run] of later) {
  if (!only.has(key)) continue;
  if (behavioural) await run();
  else record(probe, who, "spawned", "NOT RUN", "logged out: run `claude auth login`, then rerun");
}

console.log("| Probe | Agent | How | Result | Detail |\n| --- | --- | --- | --- | --- |");
for (const r of rows) console.log(`| ${r.probe} | ${r.agent} | ${r.mode} | **${r.status}** | ${r.detail.replaceAll("|", "\\|")} |`);

const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 };
for (const r of usage) {
  totals.usd += r.total_cost_usd ?? 0;
  for (const u of Object.values(r.modelUsage ?? {})) {
    totals.input += u.inputTokens ?? 0;
    totals.output += u.outputTokens ?? 0;
    totals.cacheRead += u.cacheReadInputTokens ?? 0;
    totals.cacheWrite += u.cacheCreationInputTokens ?? 0;
  }
}
console.log(`\nTokens over ${usage.length} sessions${reuse ? " (includes reused logs: earlier spend, not new)" : ""}: input ${totals.input}, output ${totals.output}, cache read ${totals.cacheRead}, cache write ${totals.cacheWrite}.`);
console.log(`API-equivalent estimate: $${totals.usd.toFixed(4)}. On a subscription this is real plan usage, not free.`);

const statuses = new Set(rows.map((r) => r.status));
process.exitCode = statuses.has("FAIL") ? 1 : statuses.has("NOT RUN") ? 2 : 0;
