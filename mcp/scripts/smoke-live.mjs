// Live smoke for devdigest-mcp against a running, seeded DevDigest API.
//
//   node mcp/scripts/smoke-live.mjs [--api http://127.0.0.1:3001]
//
// The unit tests fake `fetch`, so they cannot see the real API drift away from
// what the tools parse. This starts the built dist/index.js over stdio with the
// MCP SDK client and calls the tools against the seed (`acme/payments-api`,
// PR #482, its stored review and conventions). Nothing here starts a review or
// calls an LLM: run_agent_on_pr is only called with an unknown agent, and the
// run count of the PR must not change.
//
// Exits 1 on the first failed check. Requires `npm run build` first.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const REPO = 'acme/payments-api';
const PR = 482;
const TOOLS = ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--api');
const api = (i >= 0 ? process.argv[i + 1] : process.env.DEVDIGEST_API_URL ?? 'http://127.0.0.1:3001').replace(/\/+$/, '');

let failed = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  if (!ok) failed += 1;
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

/** Calls a tool and returns { isError, text, body } with body parsed when it is JSON. */
async function call(client, name, args) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.[0]?.text ?? '';
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  return { isError: result.isError === true, text, body };
}

const repos = await getJson(`${api}/repos`);
const repo = repos.find((r) => r.full_name === REPO);
if (!repo) throw new Error(`${REPO} is not in DevDigest: is the API seeded?`);
const pull = await getJson(`${api}/repos/${repo.id}/pulls/${PR}`);
const runsBefore = (await getJson(`${api}/pulls/${pull.id}/runs`)).length;

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, 'dist', 'index.js')],
  env: { PATH: process.env.PATH ?? '', DEVDIGEST_API_URL: api },
  stderr: 'ignore',
});
const client = new Client({ name: 'devdigest-mcp-smoke', version: '0' });
await client.connect(transport);

try {
  const { tools } = await client.listTools();
  check('exactly the five tools', JSON.stringify(tools.map((t) => t.name).sort()) === JSON.stringify(TOOLS), tools.map((t) => t.name).join(', '));

  const agents = await call(client, 'list_agents', {});
  check('list_agents returns the seeded agents', !agents.isError && agents.body?.total > 0, agents.text.slice(0, 200));
  check('list_agents includes Security Reviewer', agents.body?.agents?.some((a) => a.slug === 'security-reviewer'));

  // Cross-check against the API itself, so the check holds on any history:
  // the newest stored review is what get_findings must report.
  const reviews = (await getJson(`${api}/pulls/${pull.id}/reviews`)).filter((r) => r.kind === 'review');
  const newest = reviews.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  const findings = await call(client, 'get_findings', { repo: REPO, pr: PR });
  check('get_findings reads the newest stored review', !findings.isError && newest !== undefined, findings.text.slice(0, 200));
  const apiFindings = newest?.findings ?? [];
  check(
    'get_findings reports the same number of findings as the API',
    findings.body?.findings_total === apiFindings.length,
    `${findings.body?.findings_total} vs ${apiFindings.length}`,
  );
  const rank = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };
  const worst = apiFindings.map((f) => f.severity).sort((a, b) => rank[a] - rank[b])[0];
  check(
    'get_findings puts the most severe finding first',
    apiFindings.length === 0 || findings.body?.findings?.[0]?.severity === worst,
    `${findings.body?.findings?.[0]?.severity} vs ${worst}`,
  );

  const conventions = await call(client, 'get_conventions', { repo: REPO });
  check('get_conventions answers with a total', !conventions.isError && typeof conventions.body?.total === 'number', conventions.text.slice(0, 200));

  const blast = await call(client, 'get_blast_radius', { repo: REPO, pr: PR });
  check('get_blast_radius answers from the route', !blast.isError && typeof blast.body?.degraded === 'boolean', blast.text.slice(0, 200));
  check(
    'get_blast_radius never reads "could not tell" as "no impact"',
    blast.body?.degraded === false || /^Could not tell/.test(blast.body?.summary ?? ''),
    blast.body?.summary,
  );

  const unknown = await call(client, 'run_agent_on_pr', { repo: REPO, pr: PR, agent: 'no-such-agent-smoke' });
  check('run_agent_on_pr with an unknown agent names list_agents', unknown.isError && /list_agents/.test(unknown.text), unknown.text);
} finally {
  await client.close();
}

const runsAfter = (await getJson(`${api}/pulls/${pull.id}/runs`)).length;
check('no run was started', runsAfter === runsBefore, `${runsBefore} → ${runsAfter}`);

console.log(failed === 0 ? 'devdigest-mcp live smoke passed' : `devdigest-mcp live smoke: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
