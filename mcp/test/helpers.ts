import { ApiClient } from '../src/api.js';
import type { ToolDeps } from '../src/tools/shared.js';
import { CancelledError } from '../src/api.js';

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** A route answers with a Response or throws (a network error). An array is used in order; its last entry repeats. */
export type Route = (call: Call) => Response | Promise<Response>;

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export const ok = (body: unknown) => () => json(200, body);
export const notFound = (message: string) => () => json(404, { error: { code: 'not_found', message } });
/** Fastify's own 404 for a route it does not have. */
export const fastify404 = () => () =>
  json(404, { message: 'Route GET:/x not found', error: 'Not Found', statusCode: 404 });
export const tooMany = () => () => json(429, { error: { code: 'rate_limited', message: 'Rate limit exceeded' } });
export const networkError = () => () => {
  throw new TypeError('fetch failed');
};

export const BASE = 'http://127.0.0.1:3001';

/** A fake DevDigest API. Every request is recorded; an unrouted request fails the test loudly. */
export function fakeApi(routes: Record<string, Route | Route[]>) {
  const calls: Call[] = [];
  const used = new Map<string, number>();
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const path = url.pathname + url.search;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const call = { method, path, body };
    calls.push(call);
    const key = `${method} ${path}`;
    const entry = routes[key];
    if (!entry) throw new Error(`unexpected request ${key}`);
    const list = Array.isArray(entry) ? entry : [entry];
    const index = used.get(key) ?? 0;
    used.set(key, index + 1);
    const route = list[Math.min(index, list.length - 1)]!;
    return route(call);
  }) as typeof fetch;
  const api = new ApiClient({ baseUrl: BASE, fetch: fetchImpl });
  return { api, calls, fetchImpl };
}

/** A clock that only moves when the code under test sleeps. */
export function fakeClock(start = 1_000_000) {
  let t = start;
  const sleeps: number[] = [];
  const sleep = async (ms: number, signal?: AbortSignal) => {
    if (signal?.aborted) throw new CancelledError();
    sleeps.push(ms);
    t += ms;
  };
  return { now: () => t, sleep, sleeps, advance: (ms: number) => (t += ms) };
}

export function deps(api: ApiClient, clock = fakeClock()): ToolDeps {
  return { api, now: clock.now, sleep: clock.sleep };
}

// ---- fixtures ----------------------------------------------------------------

export const REPO_ID = '11111111-1111-4111-8111-111111111111';
export const PR_ID = '22222222-2222-4222-8222-222222222222';
export const SECURITY_ID = '33333333-3333-4333-8333-333333333333';
export const GENERAL_ID = '44444444-4444-4444-8444-444444444444';
export const RUN_ID = '55555555-5555-4555-8555-555555555555';
export const OLD_RUN_ID = '66666666-6666-4666-8666-666666666666';

export const repos = [
  { id: REPO_ID, workspace_id: 'w', owner: 'SREDevOpsNL', name: 'aaen-dev-digest', full_name: 'SREDevOpsNL/aaen-dev-digest', default_branch: 'main', clone_path: null, last_polled_at: null, created_by: null },
];

export const agents = [
  { id: GENERAL_ID, name: 'General Reviewer', description: '', provider: 'openrouter', model: 'm1', system_prompt: '', enabled: true, version: 1 },
  { id: SECURITY_ID, name: 'Security Reviewer', description: '', provider: 'openrouter', model: 'm2', system_prompt: '', enabled: false, version: 1 },
];

export const prLookup = { id: PR_ID, number: 3, title: 'Add a file', status: 'closed', head_sha: 'abc', files_count: 1 };

export function runSummary(overrides: Record<string, unknown> = {}) {
  return {
    run_id: RUN_ID, agent_id: SECURITY_ID, agent_name: 'Security Reviewer', provider: 'openrouter', model: 'm2',
    status: 'running', error: null, duration_ms: null, tokens_in: null, tokens_out: null, cost_usd: null,
    findings_count: null, severity_counts: null, grounding: null, ran_at: '2026-12-22T10:00:00.000Z', score: null, blockers: null,
    ...overrides,
  };
}

export function finding(i: number, severity: 'CRITICAL' | 'WARNING' | 'SUGGESTION', overrides: Record<string, unknown> = {}) {
  return {
    id: `f${i}`, review_id: 'r1', severity, category: 'security', title: `Finding ${i}`, file: `src/file${String(i).padStart(2, '0')}.ts`,
    start_line: i, end_line: i + 1, rationale: `Why ${i}`, suggestion: null, confidence: 0.9,
    accepted_at: null, dismissed_at: null, ...overrides,
  };
}

export function review(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1', pr_id: PR_ID, agent_id: SECURITY_ID, run_id: RUN_ID, agent_name: 'Security Reviewer', kind: 'review',
    verdict: 'request_changes', summary: 's', score: 40, cost_usd: 0.01, model: 'm2', created_at: '2026-12-22T10:01:00.000Z',
    findings: [finding(1, 'CRITICAL')], ...overrides,
  };
}

/** Routes every resolving tool needs: repos, agents and the PR lookup. */
export function baseRoutes(): Record<string, Route | Route[]> {
  return {
    'GET /repos': ok(repos),
    'GET /agents': ok(agents),
    [`GET /repos/${REPO_ID}/pulls/3`]: ok(prLookup),
  };
}

export const PR = `/pulls/${PR_ID}`;

export function textOf(result: { content: unknown[] }): string {
  const first = result.content[0] as { type: string; text: string };
  return first.text;
}
