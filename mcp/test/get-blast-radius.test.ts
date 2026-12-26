import { describe, expect, it } from 'vitest';
import { BlastRadiusResponse } from '@devdigest/shared';
import { MAX_CALLERS, getBlastRadius, projectDownstream } from '../src/tools/get-blast-radius.js';
import { runTool } from '../src/tools/shared.js';
import { PR, baseRoutes, deps, fakeApi, fastify404, notFound, ok, textOf } from './helpers.js';

const ARGS = { repo: 'SREDevOpsNL/aaen-dev-digest', pr: 3 };

function group(symbol: string, n: number, total = n) {
  return {
    symbol,
    file: `src/${symbol}.ts`,
    callers_total: total,
    callers: Array.from({ length: n }, (_, i) => ({ name: `c${i}`, file: `src/${symbol}-c${i}.ts`, line: i + 1, is_test: i % 5 === 4 })),
    endpoints_affected: [`GET /${symbol}`],
    crons_affected: [],
  };
}

function response(overrides: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse {
  return BlastRadiusResponse.parse({
    changed_symbols: [{ name: 'a', file: 'src/a.ts', kind: 'function' }],
    downstream: [group('a', 20, 25), group('b', 20), group('c', 2)],
    summary: '3 changed symbols with 47 direct callers in 40 files; 3 endpoints in those caller files. Only direct callers are counted.',
    endpoints_affected: ['GET /a', 'GET /b', 'GET /c'],
    endpoints_in_changed_files: ['POST /pulls/:id/review'],
    totals: { symbols: 3, callers: 47, test_callers: 8, caller_files: 40, endpoints: 3 },
    truncated: true,
    files_not_indexed: [],
    pr_files_incomplete: false,
    index: { status: 'full', sha: 'abc', updated_at: '2026-12-22T10:00:00.000Z' },
    degraded: false,
    reason: null,
    elapsed_ms: 9.5,
    ...overrides,
  });
}

async function call(route: Parameters<typeof fakeApi>[0][string]) {
  const fake = fakeApi({ ...baseRoutes(), [`GET ${PR}/blast-radius`]: route });
  const result = await runTool(getBlastRadius, ARGS, deps(fake.api), {});
  return { ...fake, result, text: textOf(result), body: result.isError ? undefined : JSON.parse(textOf(result)) };
}

describe('projectDownstream', () => {
  it('shares at most 50 callers round-robin, so a big symbol cannot crowd out a small one', () => {
    const out = projectDownstream([group('a', 40), group('b', 40), group('c', 2)]);
    expect(out.callers_shown).toBe(MAX_CALLERS);
    expect(out.downstream.map((d) => d.callers.length)).toEqual([24, 24, 2]);
    expect(out.downstream.map((d) => d.callers_total)).toEqual([40, 40, 2]);
    expect(out.cut).toBe(true);
  });

  it('keeps everything when under the budget', () => {
    const out = projectDownstream([group('a', 3), group('b', 1)]);
    expect(out).toMatchObject({ callers_shown: 4, cut: false });
  });

  it('caps the number of symbols at 50', () => {
    const out = projectDownstream(Array.from({ length: 60 }, (_, i) => group(`s${i}`, 1)));
    expect(out.downstream).toHaveLength(50);
    expect(out.cut).toBe(true);
  });
});

describe('get_blast_radius', () => {
  it('calls the route for the resolved PR and keeps the real totals', async () => {
    const { body, calls } = await call(ok(response()));
    expect(calls.map((c) => c.path)).toContain(`${PR}/blast-radius`);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(body).toMatchObject({
      repo: 'SREDevOpsNL/aaen-dev-digest',
      pr: 3,
      degraded: false,
      reason: null,
      totals: { symbols: 3, callers: 47, test_callers: 8 },
      truncated: true,
      callers_shown: 42,
      endpoints_in_changed_files: ['POST /pulls/:id/review'],
      index: { sha: 'abc' },
    });
    expect(body.downstream[0]).toMatchObject({ symbol: 'a', callers_total: 25, endpoints_affected: ['GET /a'] });
    expect(body.downstream[0].callers[4]).toMatchObject({ is_test: true });
  });

  it('preserves the stale snapshot warning and refresh instruction', async () => {
    const { body } = await call(ok(response({
      degraded: true, reason: 'stale_pr_files', index: null, pr_files_incomplete: true,
      summary: 'Refresh PR detail before retrying.', downstream: [], changed_symbols: [],
      totals: { symbols: 0, callers: 0, test_callers: 0, caller_files: 0, endpoints: 0 },
      endpoints_affected: [], endpoints_in_changed_files: [], truncated: false,
    })));
    expect(body).toMatchObject({ degraded: true, reason: 'stale_pr_files', pr_files_incomplete: true });
    expect(body.summary).toMatch(/refresh/i);
  });

  it('passes a degraded answer through as "could not tell"', async () => {
    const { body } = await call(
      ok(response({
        downstream: [], degraded: true, reason: 'no_pr_files', index: null, truncated: false,
        totals: { symbols: 0, callers: 0, test_callers: 0, caller_files: 0, endpoints: 0 },
        summary: "Could not tell: DevDigest has not loaded this PR's files yet. Open the PR in the studio once, then ask again.",
      })),
    );
    expect(body).toMatchObject({ degraded: true, reason: 'no_pr_files', downstream: [] });
    expect(body.summary).toMatch(/^Could not tell/);
  });

  it('names at most 30 unindexed files and reports the real count', async () => {
    const files = Array.from({ length: 35 }, (_, i) => `src/new${i}.ts`);
    const { body } = await call(ok(response({ files_not_indexed: files, truncated: false, downstream: [group('a', 1)] })));
    expect(body.files_not_indexed).toHaveLength(30);
    expect(body).toMatchObject({ files_not_indexed_total: 35, truncated: true });
  });

  it('says "not available on this server version" when the route is missing (Fastify 404)', async () => {
    const { result, text } = await call(fastify404());
    expect(result.isError).toBe(true);
    expect(text).toMatch(/not available on this server version/);
    expect(text).toMatch(/"unknown", not "no impact"/);
  });

  it('reports a missing PR from the DevDigest 404 envelope as an error, not as "no impact"', async () => {
    const { result, text } = await call(notFound('Pull request not found'));
    expect(result.isError).toBe(true);
    expect(text).toBe('Pull request not found');
  });
});
