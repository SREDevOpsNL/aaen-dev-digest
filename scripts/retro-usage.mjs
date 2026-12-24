#!/usr/bin/env node
// Token and activity metrics for one Claude Code session and its subagents,
// for the workflow-retro skill (docs/workflow/spec-driven-development.md,
// stage 4). Reads transcripts only; no network.
//
//   node scripts/retro-usage.mjs --session <path/to/<session-id>.jsonl>
//        [--since <ISO>] [--until <ISO>] [--fix-rounds N] [--verification PASS|FAIL]
//        [--cost-usd X] [--format json|md]
//
// Transcript facts this relies on (Claude Code 2.1.318, checked 2026-12-24):
// - Subagents live in `<session-id>/subagents/agent-<id>.jsonl`, each with an
//   `agent-<id>.meta.json` (agentType, model, spawnDepth, toolUseId, finished).
// - One API response is written as several `assistant` lines, one per content
//   block, and every line repeats the same `message.usage`. Usage is therefore
//   counted once per `message.id`, never per line.
//
// Output rules: counts, agent types, models and redacted short labels only —
// never message bodies or prompts. A metric the transcript does not contain is
// `null` (printed `unavailable`), never 0.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const AGENT_TOOLS = new Set(["Agent", "Task"]);

// ---------- redaction ----------

const REDACTIONS = [
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, "[REDACTED-KEY]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[REDACTED-TOKEN]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "[REDACTED-TOKEN]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED-KEY]"],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, "[REDACTED-TOKEN]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, "Bearer [REDACTED]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED-EMAIL]"],
  [/\/home\/[^/\s]+/g, "~"],
  [/\/Users\/[^/\s]+/g, "~"],
  [/[A-Za-z]:\\Users\\[^\\\s]+/g, "~"],
  [/\b[A-Za-z0-9_-]{40,}\b/g, "[REDACTED-LONG-TOKEN]"],
];

export function redact(text) {
  let out = String(text ?? "");
  for (const [re, rep] of REDACTIONS) out = out.replace(re, rep);
  return out;
}

const label = (text, max = 80) => {
  const r = redact(text).replace(/\s+/g, " ").trim();
  return r.length > max ? `${r.slice(0, max - 1)}…` : r;
};

// ---------- reading ----------

function readJsonl(file) {
  const rows = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // A truncated last line (session still running) is skipped, not fatal.
    }
  }
  return rows;
}

const ts = (row) => (row.timestamp ? Date.parse(row.timestamp) : NaN);

function inWindow(row, since, until) {
  const t = ts(row);
  if (Number.isNaN(t)) return since === undefined && until === undefined;
  return (since === undefined || t >= since) && (until === undefined || t <= until);
}

/** Aggregate one transcript's rows into metrics; never reads message text into the result. */
export function summarize(rows) {
  const messages = new Map(); // message.id -> { usage, model }
  const toolUses = new Map(); // tool_use id -> name
  let first = Infinity;
  let last = -Infinity;
  for (const row of rows) {
    const t = ts(row);
    if (!Number.isNaN(t)) {
      first = Math.min(first, t);
      last = Math.max(last, t);
    }
    if (row.type !== "assistant" || typeof row.message !== "object" || row.message === null) continue;
    const msg = row.message;
    const id = msg.id ?? row.requestId ?? row.uuid;
    const prev = messages.get(id);
    if (!prev || (!prev.usage && msg.usage)) messages.set(id, { usage: msg.usage ?? null, model: msg.model ?? null });
    for (const block of Array.isArray(msg.content) ? msg.content : []) {
      if (block && block.type === "tool_use" && block.id) toolUses.set(block.id, block.name ?? "unknown");
    }
  }
  const withUsage = [...messages.values()].filter((m) => m.usage);
  const sum = (key) => (withUsage.length === 0 ? null : withUsage.reduce((n, m) => n + (Number(m.usage[key]) || 0), 0));
  const models = [...new Set([...messages.values()].map((m) => m.model).filter(Boolean))].sort();
  const agentCalls = [...toolUses].filter(([, name]) => AGENT_TOOLS.has(name)).map(([id]) => id);
  return {
    api_messages: messages.size,
    api_messages_without_usage: messages.size - withUsage.length,
    models,
    input_tokens: sum("input_tokens"),
    output_tokens: sum("output_tokens"),
    cache_creation_tokens: sum("cache_creation_input_tokens"),
    cache_read_tokens: sum("cache_read_input_tokens"),
    tool_calls: messages.size === 0 ? null : toolUses.size,
    agent_tool_use_ids: agentCalls,
    start_ms: Number.isFinite(first) ? first : null,
    end_ms: Number.isFinite(last) ? last : null,
    duration_s: Number.isFinite(first) && Number.isFinite(last) ? Math.round((last - first) / 1000) : null,
  };
}

/** Union length of [start, end] intervals, in seconds. */
export function unionSeconds(intervals) {
  const sorted = intervals.filter(([a, b]) => a !== null && b !== null).sort((x, y) => x[0] - y[0]);
  if (sorted.length === 0) return null;
  let total = 0;
  let [curA, curB] = sorted[0];
  for (const [a, b] of sorted.slice(1)) {
    if (a <= curB) curB = Math.max(curB, b);
    else {
      total += curB - curA;
      [curA, curB] = [a, b];
    }
  }
  total += curB - curA;
  return Math.round(total / 1000);
}

const TOKEN_KEYS = ["input_tokens", "output_tokens", "cache_creation_tokens", "cache_read_tokens", "tool_calls"];

function addNullable(a, b) {
  if (a === null && b === null) return null;
  return (a ?? 0) + (b ?? 0);
}

export function buildReport({ session, since, until, fixRounds = null, verification = null, costUsd = null }) {
  if (!existsSync(session)) throw new Error(`no transcript at ${session}`);
  const sinceMs = since ? Date.parse(since) : undefined;
  const untilMs = until ? Date.parse(until) : undefined;
  const mainRows = readJsonl(session).filter((r) => inWindow(r, sinceMs, untilMs) && !r.isSidechain);
  const main = summarize(mainRows);

  const subDir = path.join(session.replace(/\.jsonl$/, ""), "subagents");
  const files = existsSync(subDir) ? readdirSync(subDir).filter((f) => /^agent-.*\.jsonl$/.test(f)).sort() : [];
  const agents = [];
  const byToolUse = new Map();
  for (const f of files) {
    const rows = readJsonl(path.join(subDir, f)).filter((r) => inWindow(r, sinceMs, untilMs));
    if (rows.length === 0) continue;
    const metaFile = path.join(subDir, f.replace(/\.jsonl$/, ".meta.json"));
    const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : {};
    const s = summarize(rows);
    const agent = {
      id: f.replace(/^agent-|\.jsonl$/g, "").slice(0, 8),
      type: label(meta.agentType ?? "unknown", 40),
      task: meta.description ? label(meta.description) : null,
      depth: Number.isInteger(meta.spawnDepth) ? meta.spawnDepth : null,
      finished: typeof meta.finished === "boolean" ? meta.finished : null,
      parent: null,
      ...s,
    };
    agents.push(agent);
    if (meta.toolUseId) byToolUse.set(meta.toolUseId, agent);
  }
  // Parent links: an agent's toolUseId appears in its parent's Agent tool calls.
  for (const parent of agents) for (const id of parent.agent_tool_use_ids) if (byToolUse.has(id)) byToolUse.get(id).parent = parent.id;
  for (const id of main.agent_tool_use_ids) if (byToolUse.has(id)) byToolUse.get(id).parent = "main";

  const all = [main, ...agents];
  const totals = Object.fromEntries(TOKEN_KEYS.map((k) => [k, all.reduce((acc, a) => addNullable(acc, a[k]), null)]));
  const cacheable = addNullable(totals.cache_read_tokens, addNullable(totals.cache_creation_tokens, totals.input_tokens));
  const strip = ({ agent_tool_use_ids, start_ms, end_ms, ...rest }) => rest;
  const agentSeconds = agents.reduce((n, a) => addNullable(n, a.duration_s), null);
  return {
    window: { since: since ?? null, until: until ?? null },
    main: strip(main),
    agents: agents.map(strip),
    totals: {
      ...totals,
      models: [...new Set(all.flatMap((a) => a.models))].sort(),
      agent_runs: agents.length,
      agent_runs_by_type: agents.reduce((m, a) => ({ ...m, [a.type]: (m[a.type] ?? 0) + 1 }), {}),
      max_depth: agents.reduce((m, a) => Math.max(m, a.depth ?? 0), 0) || null,
      cache_read_share: cacheable ? Number((totals.cache_read_tokens / cacheable).toFixed(3)) : null,
      session_duration_s: main.duration_s,
      agent_time_sum_s: agentSeconds,
      agent_wall_time_s: unionSeconds(agents.map((a) => [a.start_ms, a.end_ms])),
      fix_rounds: fixRounds,
      verification,
      cost_usd: costUsd,
    },
  };
}

// ---------- output ----------

const show = (v) => (v === null || v === undefined ? "unavailable" : Array.isArray(v) ? v.join(", ") || "unavailable" : String(v));

export function toMarkdown(report) {
  const rows = [
    ["main", "orchestrator", report.main],
    ...report.agents.map((a) => [a.id, `${a.type}${a.depth && a.depth > 1 ? ` (depth ${a.depth})` : ""}`, a]),
  ];
  const head = "| Agent | Role | Models | Input | Output | Cache write | Cache read | Tool calls | Duration (s) |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const body = rows
    .map(([id, role, a]) => `| ${id} | ${role} | ${show(a.models)} | ${show(a.input_tokens)} | ${show(a.output_tokens)} | ${show(a.cache_creation_tokens)} | ${show(a.cache_read_tokens)} | ${show(a.tool_calls)} | ${show(a.duration_s)} |`)
    .join("\n");
  const t = report.totals;
  const lines = [
    `- Models: ${show(t.models)}`,
    `- Tokens: input ${show(t.input_tokens)}, output ${show(t.output_tokens)}, cache write ${show(t.cache_creation_tokens)}, cache read ${show(t.cache_read_tokens)} (cache-read share ${show(t.cache_read_share)})`,
    `- Tool calls: ${show(t.tool_calls)}`,
    `- Agent runs: ${t.agent_runs} (${Object.entries(t.agent_runs_by_type).map(([k, v]) => `${k} ×${v}`).join(", ") || "none"}), max depth ${show(t.max_depth)}`,
    `- Time: session ${show(t.session_duration_s)} s; agents ${show(t.agent_time_sum_s)} s summed, ${show(t.agent_wall_time_s)} s wall clock`,
    `- Fix rounds: ${show(t.fix_rounds)}; verification: ${show(t.verification)}; cost (USD): ${show(t.cost_usd)}`,
  ];
  return `${head}\n${body}\n\n${lines.join("\n")}\n`;
}

function parseArgs(argv) {
  const opts = { format: "json" };
  const num = (v, name) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a non-negative number`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (v === undefined) throw new Error(`${a} needs a value`);
    i++;
    if (a === "--session") opts.session = v;
    else if (a === "--since") opts.since = v;
    else if (a === "--until") opts.until = v;
    else if (a === "--fix-rounds") opts.fixRounds = num(v, a);
    else if (a === "--cost-usd") opts.costUsd = num(v, a);
    else if (a === "--verification") {
      if (!["PASS", "FAIL"].includes(v)) throw new Error("--verification must be PASS or FAIL");
      opts.verification = v;
    } else if (a === "--format") {
      if (!["json", "md"].includes(v)) throw new Error("--format must be json or md");
      opts.format = v;
    } else throw new Error(`unknown argument: ${a}`);
  }
  if (!opts.session) throw new Error("--session <transcript.jsonl> is required");
  for (const k of ["since", "until"]) if (opts[k] && Number.isNaN(Date.parse(opts[k]))) throw new Error(`--${k} is not a date`);
  return opts;
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const report = buildReport(opts);
    process.stdout.write(opts.format === "md" ? toMarkdown(report) : `${JSON.stringify(report, null, 2)}\n`);
  } catch (e) {
    console.error(`retro-usage: ${redact(e.message)}`);
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
