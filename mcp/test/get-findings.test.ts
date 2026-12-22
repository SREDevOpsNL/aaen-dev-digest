import { describe, expect, it } from 'vitest';
import { getFindings } from '../src/tools/get-findings.js';
import { runTool } from '../src/tools/shared.js';
import {
  GENERAL_ID, OLD_RUN_ID, PR, RUN_ID, baseRoutes, deps, fakeApi, finding, ok, review, runSummary, textOf,
} from './helpers.js';

const BASE_ARGS = { repo: 'SREDevOpsNL/aaen-dev-digest', pr: 3 };

async function call(routes: Parameters<typeof fakeApi>[0], args: Record<string, unknown>) {
  const fake = fakeApi(routes);
  const result = await runTool(getFindings, { ...BASE_ARGS, ...args } as never, deps(fake.api), {});
  return { ...fake, result, text: textOf(result), body: result.isError ? undefined : JSON.parse(textOf(result)) };
}

describe('get_findings with a run_id', () => {
  it('running: says call again shortly, never "run a review"', async () => {
    const { body, text, calls } = await call({ ...baseRoutes(), [`GET ${PR}/runs`]: ok([runSummary()]) }, { run_id: RUN_ID });
    expect(body).toMatchObject({ run_id: RUN_ID, status: 'running' });
    expect(text).toMatch(/call get_findings again shortly/i);
    expect(text).not.toMatch(/run_agent_on_pr/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it.each(['failed', 'cancelled'])('%s: returns the status and the stored error', async (status) => {
    const { body } = await call(
      { ...baseRoutes(), [`GET ${PR}/runs`]: ok([runSummary({ status, error: 'provider 401' })]) },
      { run_id: RUN_ID },
    );
    expect(body).toEqual({ run_id: RUN_ID, agent: 'Security Reviewer', status, error: 'provider 401' });
  });

  it('done: returns full findings with end_line, rationale, suggestion and dismissed', async () => {
    const findings = [finding(1, 'WARNING', { suggestion: 'Use x', dismissed_at: '2026-12-22T10:02:00.000Z' }), finding(2, 'CRITICAL')];
    const { body } = await call(
      {
        ...baseRoutes(),
        [`GET ${PR}/runs`]: ok([runSummary({ status: 'done' })]),
        [`GET ${PR}/reviews`]: ok([review({ findings })]),
      },
      { run_id: RUN_ID },
    );
    expect(body).toMatchObject({ run_id: RUN_ID, status: 'done', verdict: 'request_changes', score: 40, findings_total: 2 });
    expect(body.findings).toEqual([
      { severity: 'CRITICAL', title: 'Finding 2', file: 'src/file02.ts', start_line: 2, end_line: 3, rationale: 'Why 2', suggestion: null, dismissed: false },
      { severity: 'WARNING', title: 'Finding 1', file: 'src/file01.ts', start_line: 1, end_line: 2, rationale: 'Why 1', suggestion: 'Use x', dismissed: true },
    ]);
  });

  it('a run of another PR: "run not found on PR #n"', async () => {
    const { result, text } = await call(
      { ...baseRoutes(), [`GET ${PR}/runs`]: ok([runSummary()]) },
      { run_id: '99999999-9999-4999-8999-999999999999' },
    );
    expect(result.isError).toBe(true);
    expect(text).toMatch(/not found on PR #3/);
  });
});

describe('get_findings without a run_id', () => {
  const general = review({ id: 'r2', agent_id: GENERAL_ID, run_id: OLD_RUN_ID, agent_name: 'General Reviewer', created_at: '2026-12-22T11:00:00.000Z' });
  const summaryKind = review({ id: 'r3', kind: 'summary', run_id: null, created_at: '2026-12-22T12:00:00.000Z' });

  it('returns the newest review of kind review, naming its agent', async () => {
    const { body } = await call(
      {
        ...baseRoutes(),
        [`GET ${PR}/runs`]: ok([runSummary({ run_id: OLD_RUN_ID, agent_id: GENERAL_ID, agent_name: 'General Reviewer', status: 'done' }), runSummary({ status: 'done' })]),
        [`GET ${PR}/reviews`]: ok([summaryKind, general, review()]),
      },
      {},
    );
    expect(body).toMatchObject({ run_id: OLD_RUN_ID, agent: 'General Reviewer', status: 'done' });
    expect(body).not.toHaveProperty('active_runs');
  });

  it('filters by agent and mentions an active run', async () => {
    const { body } = await call(
      {
        ...baseRoutes(),
        [`GET ${PR}/runs`]: ok([runSummary({ run_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }), runSummary({ status: 'done' })]),
        [`GET ${PR}/reviews`]: ok([general, review()]),
      },
      { agent: 'security-reviewer' },
    );
    expect(body).toMatchObject({ run_id: RUN_ID, agent: 'Security Reviewer', status: 'done' });
    expect(body.active_runs).toEqual([{ run_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', agent: 'Security Reviewer' }]);
  });

  it('no review but an active run: still running, never "run a review"', async () => {
    const { body, text } = await call(
      { ...baseRoutes(), [`GET ${PR}/runs`]: ok([runSummary()]), [`GET ${PR}/reviews`]: ok([]) },
      {},
    );
    expect(body.status).toBe('running');
    expect(text).not.toMatch(/run_agent_on_pr/);
  });

  it('no review and no active run: "no review yet, call run_agent_on_pr"', async () => {
    const { body } = await call(
      {
        ...baseRoutes(),
        [`GET ${PR}/runs`]: ok([runSummary({ status: 'failed', error: 'provider 401' })]),
        [`GET ${PR}/reviews`]: ok([]),
      },
      { agent: 'Security Reviewer' },
    );
    expect(body).toMatchObject({ status: 'none', last_run: { run_id: RUN_ID, status: 'failed', error: 'provider 401' } });
    expect(body.message).toMatch(/No review yet for PR #3 by Security Reviewer. Call run_agent_on_pr/);
  });
});
