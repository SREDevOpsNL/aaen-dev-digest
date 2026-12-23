// Measures Blast Radius latency on a running DevDigest stack (spec 05,
// acceptance: "p95 under 200 ms over 20 paced calls each to the route and to
// the MCP tool").
//
//   node mcp/scripts/measure-blast-radius.mjs --repo owner/name --pr 4 [--calls 20]
//        [--interval-ms 1500] [--api http://127.0.0.1:3001] [--out file.json]
//
// The route is timed with fetch; the tool through the built dist/index.js over
// stdio with the MCP SDK client, so the tool figure includes its three API
// requests and the protocol round trip. Calls are paced: each tool call makes
// three requests, and the API allows 120 a minute per client.
//
// Exits 1 when a response is degraded, has zero callers, or p95 >= 200 ms.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const TARGET_P95_MS = 200;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const repoArg = arg('repo');
const prNumber = Number(arg('pr'));
const calls = Number(arg('calls', '20'));
const intervalMs = Number(arg('interval-ms', '1500'));
const api = (arg('api', process.env.DEVDIGEST_API_URL ?? 'http://127.0.0.1:3001')).replace(/\/+$/, '');
const out = arg('out');
if (!repoArg || !Number.isInteger(prNumber) || prNumber <= 0) {
  console.error('usage: measure-blast-radius.mjs --repo owner/name --pr <number> [--calls 20] [--interval-ms 1500] [--out file]');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Nearest-rank percentile. */
function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const round = (n) => Math.round(n * 10) / 10;

function stats(samples) {
  return { n: samples.length, p50_ms: round(percentile(samples, 50)), p95_ms: round(percentile(samples, 95)), max_ms: round(Math.max(...samples)) };
}

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

const problems = [];
function check(label, body) {
  if (body.degraded) problems.push(`${label}: degraded (${body.reason})`);
  if (!(body.totals?.callers > 0)) problems.push(`${label}: zero callers`);
}

// ---- resolve once ----------------------------------------------------------
const repos = await getJson(`${api}/repos`);
const repo = repos.find((r) => r.full_name.toLowerCase() === repoArg.toLowerCase());
if (!repo) throw new Error(`repository ${repoArg} is not in DevDigest`);
const pull = await getJson(`${api}/repos/${repo.id}/pulls/${prNumber}`);
const routeUrl = `${api}/pulls/${pull.id}/blast-radius`;

// ---- route -----------------------------------------------------------------
const route = [];
const serverElapsed = [];
let first;
for (let i = 0; i < calls; i++) {
  const t0 = performance.now();
  const body = await getJson(routeUrl);
  route.push(performance.now() - t0);
  serverElapsed.push(body.elapsed_ms);
  if (i === 0) first = body;
  check(`route call ${i + 1}`, body);
  await sleep(intervalMs);
}

// ---- tool ------------------------------------------------------------------
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, 'dist', 'index.js')],
  env: { PATH: process.env.PATH ?? '', DEVDIGEST_API_URL: api },
  stderr: 'ignore',
});
const client = new Client({ name: 'measure-blast-radius', version: '0' });
await client.connect(transport);
const tool = [];
try {
  for (let i = 0; i < calls; i++) {
    const t0 = performance.now();
    const result = await client.callTool({ name: 'get_blast_radius', arguments: { repo: repo.full_name, pr: prNumber } });
    tool.push(performance.now() - t0);
    if (result.isError) {
      problems.push(`tool call ${i + 1}: ${result.content?.[0]?.text}`);
    } else {
      check(`tool call ${i + 1}`, JSON.parse(result.content[0].text));
    }
    await sleep(intervalMs * 3);
  }
} finally {
  await client.close();
}

const report = {
  measured_at: new Date().toISOString(),
  api,
  repo: repo.full_name,
  pr: prNumber,
  calls,
  interval_ms: intervalMs,
  index: first.index,
  degraded: first.degraded,
  reason: first.reason,
  totals: first.totals,
  files_not_indexed: first.files_not_indexed.length,
  pr_files_incomplete: first.pr_files_incomplete,
  route: stats(route),
  route_server_elapsed: stats(serverElapsed),
  tool: stats(tool),
  target_p95_ms: TARGET_P95_MS,
  problems,
};
for (const [label, s] of [['route', report.route], ['tool', report.tool]]) {
  if (s.p95_ms >= TARGET_P95_MS) problems.push(`${label}: p95 ${s.p95_ms} ms >= ${TARGET_P95_MS} ms`);
}
report.pass = problems.length === 0;

const text = JSON.stringify(report, null, 2);
console.log(text);
if (out) writeFileSync(out, `${text}\n`);
process.exit(report.pass ? 0 : 1);
