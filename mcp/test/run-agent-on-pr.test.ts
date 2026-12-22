import { describe, expect, it } from 'vitest';
import { runAgentOnPr } from '../src/tools/run-agent-on-pr.js';
import { runTool } from '../src/tools/shared.js';
import {
  PR, PR_ID, RUN_ID, SECURITY_ID, baseRoutes, deps, fakeApi, fakeClock, finding, networkError, ok, review, runSummary, textOf, tooMany,
} from './helpers.js';

const ARGS = { repo: 'SREDevOpsNL/aaen-dev-digest', pr: 3, agent: 'security-reviewer' };
const started = ok({ pr_id: PR_ID, runs: [{ run_id: RUN_ID, agent_id: SECURITY_ID, agent_name: 'Security Reviewer' }], reviews: [] });
const running = ok([runSummary()]);
const done = ok([runSummary({ status: 'done', findings_count: 1, score: 40 })]);

function posts(calls: { method: string; path: string }[]) {
  return calls.filter((c) => c.method === 'POST');
}

async function call(routes: Parameters<typeof fakeApi>[0], args: Record<string, unknown> = ARGS, clock = fakeClock(), signal?: AbortSignal) {
  const fake = fakeApi(routes);
  const result = await runTool(runAgentOnPr, args as never, deps(fake.api, clock), { signal });
  return { ...fake, result, clock, body: result.isError ? undefined : JSON.parse(textOf(result)) };
}

describe('run_agent_on_pr', () => {
  it('starts one run, polls until done, and returns short findings most severe first', async () => {
    const findings = [finding(1, 'SUGGESTION'), finding(2, 'CRITICAL', { rationale: 'long text' })];
    const { body, calls, clock } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([]),
      [`POST ${PR}/review`]: started,
      [`GET ${PR}/runs`]: [running, running, done],
      [`GET ${PR}/reviews`]: ok([review({ findings })]),
    });
    expect(posts(calls)).toEqual([{ method: 'POST', path: `${PR}/review`, body: { agentId: SECURITY_ID } }]);
    expect(clock.sleeps).toEqual([2000, 2000]);
    expect(body).toMatchObject({
      run_id: RUN_ID, status: 'done', attached: false, agent: 'Security Reviewer', verdict: 'request_changes', score: 40,
      findings_total: 2, severity_counts: { CRITICAL: 1, WARNING: 0, SUGGESTION: 1 },
      next: { tool: 'get_findings', arguments: { repo: 'SREDevOpsNL/aaen-dev-digest', pr: 3, run_id: RUN_ID } },
    });
    expect(body.findings[0]).toEqual({ severity: 'CRITICAL', title: 'Finding 2', file: 'src/file02.ts', start_line: 2 });
    expect(body.findings[0]).not.toHaveProperty('rationale');
  });

  it('reports a failed run with its stored error', async () => {
    const { body } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([]),
      [`POST ${PR}/review`]: started,
      [`GET ${PR}/runs`]: ok([runSummary({ status: 'failed', error: 'provider 401' })]),
    });
    expect(body).toMatchObject({ run_id: RUN_ID, status: 'failed', error: 'provider 401' });
  });

  it('attaches to a run of the same agent already in flight instead of starting another', async () => {
    const { body, calls } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([{ run_id: RUN_ID, agent_id: SECURITY_ID, agent_name: 'Security Reviewer', ran_at: null }]),
      [`GET ${PR}/runs`]: done,
      [`GET ${PR}/reviews`]: ok([review()]),
    });
    expect(posts(calls)).toHaveLength(0);
    expect(body).toMatchObject({ run_id: RUN_ID, attached: true, status: 'done' });
  });

  it('does not attach to another agent’s active run', async () => {
    const { calls } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([{ run_id: 'other', agent_id: 'someone-else', agent_name: 'General', ran_at: null }]),
      [`POST ${PR}/review`]: started,
      [`GET ${PR}/runs`]: done,
      [`GET ${PR}/reviews`]: ok([review()]),
    });
    expect(posts(calls)).toHaveLength(1);
  });

  it('sends exactly one POST when its response is lost, and points to get_findings', async () => {
    const { result, calls } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([]),
      [`POST ${PR}/review`]: networkError(),
    });
    expect(posts(calls)).toHaveLength(1);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/may have started anyway/);
    expect(textOf(result)).toMatch(/Do not call run_agent_on_pr again: call get_findings/);
  });

  it('treats an unreadable POST reply like a lost one: one POST, and a pointer to get_findings', async () => {
    const { result, calls } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([]),
      [`POST ${PR}/review`]: ok({ unexpected: true }),
    });
    expect(posts(calls)).toHaveLength(1);
    expect(textOf(result)).toMatch(/Do not call run_agent_on_pr again: call get_findings/);
  });

  it('does not retry a POST that was rate limited', async () => {
    const { result, calls } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([]),
      [`POST ${PR}/review`]: tooMany(),
    });
    expect(posts(calls)).toHaveLength(1);
    expect(textOf(result)).toMatch(/rate limit/);
  });

  it('waits out a 429 and a network error while polling, then succeeds', async () => {
    const { body, calls } = await call({
      ...baseRoutes(),
      [`GET ${PR}/runs/active`]: ok([]),
      [`POST ${PR}/review`]: started,
      [`GET ${PR}/runs`]: [tooMany(), networkError(), done],
      [`GET ${PR}/reviews`]: ok([review()]),
    });
    expect(body.status).toBe('done');
    expect(calls.filter((c) => c.path === `${PR}/runs`)).toHaveLength(3);
    expect(posts(calls)).toHaveLength(1);
  });

  it('returns status running with the run id and next step on timeout', async () => {
    const { body, calls, clock } = await call(
      { ...baseRoutes(), [`GET ${PR}/runs/active`]: ok([]), [`POST ${PR}/review`]: started, [`GET ${PR}/runs`]: running },
      { ...ARGS, timeout_sec: 10 },
    );
    expect(body).toMatchObject({ run_id: RUN_ID, status: 'running', next: { tool: 'get_findings', arguments: { run_id: RUN_ID } } });
    expect(clock.sleeps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(10_000);
    expect(calls.filter((c) => c.path === `${PR}/runs`).length).toBeGreaterThanOrEqual(5);
  });

  it('caps timeout_sec at 600', async () => {
    const { body, clock } = await call(
      { ...baseRoutes(), [`GET ${PR}/runs/active`]: ok([]), [`POST ${PR}/review`]: started, [`GET ${PR}/runs`]: running },
      { ...ARGS, timeout_sec: 5000 },
    );
    expect(body.status).toBe('running');
    const waited = clock.sleeps.reduce((a, b) => a + b, 0);
    expect(waited).toBeLessThanOrEqual(600_000);
    expect(waited).toBeGreaterThan(590_000);
  });

  it('stops polling when the client cancels and leaves the run alone', async () => {
    const controller = new AbortController();
    const clock = fakeClock();
    const sleep = clock.sleep;
    clock.sleep = async (ms, signal) => {
      await sleep(ms, signal);
      controller.abort(); // the client gives up during the first wait
    };
    const { result, calls } = await call(
      { ...baseRoutes(), [`GET ${PR}/runs/active`]: ok([]), [`POST ${PR}/review`]: started, [`GET ${PR}/runs`]: running },
      ARGS,
      clock,
      controller.signal,
    );
    const afterCancel = calls.length;
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(`Run ${RUN_ID} continues`);
    expect(calls.filter((c) => c.path === `${PR}/runs`)).toHaveLength(1);
    expect(calls.some((c) => c.path.includes('/cancel'))).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.length).toBe(afterCancel);
  });
});
