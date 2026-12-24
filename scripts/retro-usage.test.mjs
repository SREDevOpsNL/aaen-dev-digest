// node --test scripts/retro-usage.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildReport, redact, toMarkdown, unionSeconds } from "./retro-usage.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "retro-usage.mjs");
const BODY = "BODY-SENTINEL-do-not-print";
const SECRET = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";

const usage = (i, o, cw, cr) => ({ input_tokens: i, output_tokens: o, cache_creation_input_tokens: cw, cache_read_input_tokens: cr });
const assistant = (id, t, content, u, model = "claude-opus-5-5") => ({
  type: "assistant",
  timestamp: t,
  requestId: `req_${id}`,
  message: { id, model, content, ...(u ? { usage: u } : {}) },
});
const text = (s) => ({ type: "text", text: s });
const toolUse = (id, name) => ({ type: "tool_use", id, name, input: { prompt: BODY } });
const jsonl = (rows) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;

/**
 * A session with: the main agent (one response split over two lines, as Claude
 * Code writes it), an implementer it started, a researcher the implementer
 * started (depth 2) with one response that has no usage block, and a planted
 * secret, email and home path in a task description.
 */
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "retro-usage-"));
  const session = path.join(dir, "s1.jsonl");
  const u1 = usage(10, 100, 1000, 5000);
  writeFileSync(session, jsonl([
    { type: "user", timestamp: "2026-12-24T10:00:00.000Z", message: { role: "user", content: BODY } },
    assistant("m1", "2026-12-24T10:00:05.000Z", [text(BODY)], u1),
    assistant("m1", "2026-12-24T10:00:05.100Z", [toolUse("tu_impl", "Agent")], u1),
    assistant("m2", "2026-12-24T10:10:00.000Z", [text("done")], usage(5, 50, 0, 6000)),
    { type: "assistant", isSidechain: true, timestamp: "2026-12-24T10:01:00.000Z", message: { id: "legacy", usage: usage(999, 999, 999, 999) } },
  ]));
  const sub = path.join(dir, "s1", "subagents");
  mkdirSync(sub, { recursive: true });
  writeFileSync(path.join(sub, "agent-aaaa1111.jsonl"), jsonl([
    assistant("i1", "2026-12-24T10:01:00.000Z", [toolUse("tu_read", "Read"), toolUse("tu_res", "Agent")], usage(3, 30, 300, 3000), "claude-sonnet-5-5"),
    assistant("i2", "2026-12-24T10:05:00.000Z", [text(BODY)], usage(2, 20, 0, 4000), "claude-sonnet-5-5"),
  ]));
  writeFileSync(path.join(sub, "agent-aaaa1111.meta.json"), JSON.stringify({
    agentType: "implementer", model: "claude-sonnet-5-5", spawnDepth: 1, toolUseId: "tu_impl", finished: true,
    description: `Implement task 1 for dev@example.com in /home/alice/repo with ${SECRET}`,
  }));
  writeFileSync(path.join(sub, "agent-bbbb2222.jsonl"), jsonl([
    assistant("r1", "2026-12-24T10:02:00.000Z", [toolUse("tu_web", "WebSearch")], usage(1, 10, 0, 1000), "claude-sonnet-5-5"),
    assistant("r2", "2026-12-24T10:04:00.000Z", [text(BODY)], null, "claude-sonnet-5-5"),
  ]));
  writeFileSync(path.join(sub, "agent-bbbb2222.meta.json"), JSON.stringify({
    agentType: "researcher", spawnDepth: 2, toolUseId: "tu_res", finished: true, description: "Find the route",
  }));
  return { dir, session, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function withFixture(fn) {
  const f = fixture();
  try {
    fn(f);
  } finally {
    f.cleanup();
  }
}

test("usage is counted once per message id, not once per transcript line", () => {
  withFixture(({ session }) => {
    const r = buildReport({ session });
    assert.equal(r.main.api_messages, 2);
    assert.equal(r.main.input_tokens, 15);
    assert.equal(r.main.output_tokens, 150);
    assert.equal(r.main.cache_creation_tokens, 1000);
    assert.equal(r.main.cache_read_tokens, 11000);
    assert.equal(r.main.tool_calls, 1);
  });
});

test("legacy sidechain lines in the main transcript are not counted as the main agent", () => {
  withFixture(({ session }) => {
    const r = buildReport({ session });
    assert.notEqual(r.main.input_tokens, 15 + 999);
  });
});

test("subagents, including a nested one, are found with type, depth, parent and model", () => {
  withFixture(({ session }) => {
    const r = buildReport({ session });
    assert.deepEqual(r.agents.map((a) => [a.id, a.type, a.depth, a.parent]), [
      ["aaaa1111", "implementer", 1, "main"],
      ["bbbb2222", "researcher", 2, "aaaa1111"],
    ]);
    assert.deepEqual(r.agents[0].models, ["claude-sonnet-5-5"]);
    assert.equal(r.agents[0].tool_calls, 2);
    assert.equal(r.totals.agent_runs, 2);
    assert.deepEqual(r.totals.agent_runs_by_type, { implementer: 1, researcher: 1 });
    assert.equal(r.totals.max_depth, 2);
    assert.deepEqual(r.totals.models, ["claude-opus-5-5", "claude-sonnet-5-5"]);
    assert.equal(r.totals.input_tokens, 15 + 5 + 1);
    assert.equal(r.totals.tool_calls, 1 + 2 + 1);
  });
});

test("a response without usage is reported, and missing metrics are null, never 0", () => {
  withFixture(({ session }) => {
    const r = buildReport({ session });
    const researcher = r.agents[1];
    assert.equal(researcher.api_messages, 2);
    assert.equal(researcher.api_messages_without_usage, 1);
    assert.equal(researcher.input_tokens, 1);
    assert.equal(r.totals.fix_rounds, null);
    assert.equal(r.totals.verification, null);
    assert.equal(r.totals.cost_usd, null);
    const md = toMarkdown(r);
    assert.match(md, /Fix rounds: unavailable; verification: unavailable; cost \(USD\): unavailable/);
  });
});

test("caller-supplied fix rounds, verification and cost are carried through", () => {
  withFixture(({ session }) => {
    const r = buildReport({ session, fixRounds: 1, verification: "PASS", costUsd: 0 });
    assert.equal(r.totals.fix_rounds, 1);
    assert.equal(r.totals.verification, "PASS");
    assert.equal(r.totals.cost_usd, 0);
  });
});

test("durations: summed agent time and wall-clock union of overlapping agents", () => {
  withFixture(({ session }) => {
    const r = buildReport({ session });
    assert.equal(r.agents[0].duration_s, 240);
    assert.equal(r.agents[1].duration_s, 120);
    assert.equal(r.totals.agent_time_sum_s, 360);
    assert.equal(r.totals.agent_wall_time_s, 240);
    assert.equal(r.totals.session_duration_s, 600);
  });
  assert.equal(unionSeconds([]), null);
  assert.equal(unionSeconds([[0, 1000], [2000, 3000]]), 2);
});

test("a time window limits every transcript", () => {
  withFixture(({ session }) => {
    const r = buildReport({ session, since: "2026-12-24T10:03:00Z" });
    assert.equal(r.main.api_messages, 1);
    assert.deepEqual(r.agents.map((a) => a.id), ["aaaa1111", "bbbb2222"]);
    assert.equal(r.agents[0].api_messages, 1);
  });
});

test("output never contains message bodies, prompts, secrets, emails or home paths", () => {
  withFixture(({ session }) => {
    for (const format of ["json", "md"]) {
      const out = spawnSync(process.execPath, [SCRIPT, "--session", session, "--format", format], { encoding: "utf8" });
      assert.equal(out.status, 0, out.stderr);
      assert.doesNotMatch(out.stdout, /BODY-SENTINEL/);
      assert.doesNotMatch(out.stdout, /ghp_/);
      assert.doesNotMatch(out.stdout, /dev@example\.com/);
      assert.doesNotMatch(out.stdout, /\/home\/alice/);
    }
    const r = buildReport({ session });
    assert.match(r.agents[0].task, /\[REDACTED-EMAIL\]/);
    assert.match(r.agents[0].task, /\[REDACTED-TOKEN\]/);
  });
});

test("redact covers common key and token shapes", () => {
  assert.equal(redact("sk-or-v1-0123456789abcdef0123"), "[REDACTED-KEY]");
  assert.equal(redact("Authorization: Bearer abcdefghijklmnop1234"), "Authorization: Bearer [REDACTED]");
  assert.equal(redact("AKIAABCDEFGHIJKLMNOP"), "[REDACTED-KEY]");
  assert.equal(redact("C:\\Users\\bob\\x"), "~\\x");
  assert.equal(redact("plain words stay"), "plain words stay");
});

test("usage errors exit 2", () => {
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" }).status;
  assert.equal(run(), 2);
  assert.equal(run("--session", "/nonexistent/x.jsonl"), 2);
  assert.equal(run("--session"), 2);
  assert.equal(run("--session", "x.jsonl", "--format", "xml"), 2);
  assert.equal(run("--session", "x.jsonl", "--verification", "maybe"), 2);
});
