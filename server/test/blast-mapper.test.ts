/**
 * Pure Blast Radius projection (specs/05-blast-radius.md, "Contract changes"):
 * grouping, totals, the summary wording, and each `reason`.
 */
import { describe, it, expect } from 'vitest';
import { BlastRadiusResponse } from '@devdigest/shared';
import { blastSummary, noPrFilesResponse, toBlastResponse, type BlastContext } from '../src/modules/blast/mapper.js';
import type { BlastResult } from '../src/modules/repo-intel/types.js';

const ctx: BlastContext = { storedFiles: 3, prFilesCount: 3, elapsedMs: 12.345 };
const index = { status: 'full' as const, sha: 'abc123', updatedAt: new Date('2026-12-22T10:00:00.000Z') };

function result(overrides: Partial<BlastResult> = {}): BlastResult {
  return {
    changedSymbols: [
      // `GET /late` is reached only through a caller cut by the cap: it must still show.
      { file: 'src/a.ts', name: 'run', kind: 'function', callersTotal: 25, endpoints: ['GET /a', 'GET /late'], crons: ['0 * * * *'] },
      { file: 'src/b.ts', name: 'run', kind: 'function', callersTotal: 1, endpoints: ['POST /b'], crons: [] },
      { file: 'src/b.ts', name: 'idle', kind: 'function', callersTotal: 0, endpoints: [], crons: [] },
    ],
    callers: [
      { file: 'src/x.ts', symbol: 'main', viaSymbol: 'run', declFile: 'src/a.ts', line: 4, rank: 0.9, isTest: false },
      { file: 'test/a.test.ts', symbol: 'it', viaSymbol: 'run', declFile: 'src/a.ts', line: 7, rank: 0, isTest: true },
      { file: 'src/y.ts', symbol: 'boot', viaSymbol: 'run', declFile: 'src/b.ts', line: 2, rank: 0.1, isTest: false },
    ],
    impactedEndpoints: ['POST /b', 'GET /a'],
    factsByFile: { 'src/x.ts': { endpoints: ['GET /a'], crons: ['0 * * * *'] }, 'src/y.ts': { endpoints: ['POST /b'], crons: [] } },
    endpointsInChangedFiles: ['GET /routes'],
    totals: { symbols: 3, callers: 26, testCallers: 1, callerFiles: 22, endpoints: 2 },
    truncated: true,
    callerCapPerSymbol: 20,
    filesNotIndexed: [],
    index,
    degraded: false,
    ...overrides,
  };
}

describe('toBlastResponse', () => {
  it('keeps equal names declared in two files apart, with their own callers and totals', () => {
    const out = toBlastResponse(result(), ctx);
    expect(BlastRadiusResponse.parse(out)).toEqual(out);
    expect(out.downstream.map((d) => [d.file, d.symbol, d.callers_total, d.callers.length])).toEqual([
      ['src/a.ts', 'run', 25, 2],
      ['src/b.ts', 'run', 1, 1],
    ]);
    expect(out.downstream[0]!.callers).toEqual([
      { name: 'main', file: 'src/x.ts', line: 4, is_test: false },
      { name: 'it', file: 'test/a.test.ts', line: 7, is_test: true },
    ]);
    expect(out.downstream[0]).toMatchObject({ endpoints_affected: ['GET /a', 'GET /late'], crons_affected: ['0 * * * *'] });
    expect(out.downstream[1]).toMatchObject({ endpoints_affected: ['POST /b'], crons_affected: [] });
  });

  it('maps totals, endpoints, index and flags', () => {
    const out = toBlastResponse(result(), ctx);
    expect(out.totals).toEqual({ symbols: 3, callers: 26, test_callers: 1, caller_files: 22, endpoints: 2 });
    expect(out.endpoints_affected).toEqual(['GET /a', 'POST /b']);
    expect(out.endpoints_in_changed_files).toEqual(['GET /routes']);
    expect(out.changed_symbols).toHaveLength(3);
    expect(out).toMatchObject({
      truncated: true,
      degraded: false,
      reason: null,
      pr_files_incomplete: false,
      index: { status: 'full', sha: 'abc123', updated_at: '2026-12-22T10:00:00.000Z' },
      elapsed_ms: 12.3,
    });
  });

  it('flags a PR whose stored files are fewer than its file count', () => {
    const out = toBlastResponse(result(), { storedFiles: 100, prFilesCount: 104, elapsedMs: 1 });
    expect(out.pr_files_incomplete).toBe(true);
    expect(out.summary).toContain("DevDigest stores 100 of the PR's 104 files; the rest were not checked.");
  });

  it.each(['flag_off', 'no_data', 'index_failed'] as const)('%s: degraded, empty, and "Could not tell"', (reason) => {
    const out = toBlastResponse(
      { changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason },
      ctx,
    );
    expect(out).toMatchObject({ degraded: true, reason, downstream: [], index: null });
    expect(out.totals.symbols).toBe(0);
    expect(out.summary).toMatch(/^Could not tell: /);
  });

  it('index_partial: returns the data, degraded, and says it may be incomplete', () => {
    const out = toBlastResponse(result({ degraded: true, reason: 'index_partial' }), ctx);
    expect(out).toMatchObject({ degraded: true, reason: 'index_partial' });
    expect(out.downstream).toHaveLength(2);
    expect(out.summary).toContain('The index is partial, so this may be incomplete.');
  });

  it('reports any other degraded reason as index_failed, never as success', () => {
    const out = toBlastResponse({ changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason: 'repo_too_large' }, ctx);
    expect(out.reason).toBe('index_failed');
  });

  it('marks a stale snapshot incomplete even when the file counts agree', () => {
    const out = BlastRadiusResponse.parse(noPrFilesResponse(ctx, 'stale_pr_files'));
    expect(out).toMatchObject({ degraded: true, reason: 'stale_pr_files', pr_files_incomplete: true });
    expect(out.summary).toMatch(/refresh/i);
  });

  it('no_pr_files: degraded, and tells the user to open the PR once', () => {
    const out = noPrFilesResponse({ storedFiles: 0, prFilesCount: 4, elapsedMs: 0.4 });
    expect(BlastRadiusResponse.parse(out)).toEqual(out);
    expect(out).toMatchObject({ degraded: true, reason: 'no_pr_files', index: null, pr_files_incomplete: true });
    expect(out.summary).toMatch(/^Could not tell: .*Open the PR in the studio once/);
  });
});

describe('blastSummary wording', () => {
  const base = {
    totals: { symbols: 3, callers: 26, test_callers: 1, caller_files: 22, endpoints: 2 },
    files_not_indexed: [] as string[],
    pr_files_incomplete: false,
    reason: null,
    endpoints_in_changed_files: [] as string[],
    truncated: false,
  };
  const files = { storedFiles: 3, prFilesCount: 3 };

  it('states counts from the totals', () => {
    expect(blastSummary(base, files)).toBe(
      '3 changed symbols with 26 direct callers in 22 files (1 in tests); 2 endpoints in those caller files. Only direct callers are counted.',
    );
  });

  it('uses singular forms', () => {
    const s = blastSummary({ ...base, totals: { symbols: 1, callers: 1, test_callers: 0, caller_files: 1, endpoints: 1 } }, files);
    expect(s).toMatch(/^1 changed symbol with 1 direct caller in 1 file; 1 endpoint in those caller files\./);
  });

  it('says "no direct callers" only when every changed file is indexed', () => {
    const none = { ...base, totals: { symbols: 2, callers: 0, test_callers: 0, caller_files: 0, endpoints: 0 } };
    expect(blastSummary(none, files)).toBe('2 changed symbols with no direct callers in the index. Only direct callers are counted.');
    const s = blastSummary({ ...none, files_not_indexed: ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'] }, files);
    expect(s).toContain('Impact unknown for 5 changed source files not in the index (added, vendored or skipped): a.ts, b.ts, c.ts and 2 more.');
  });

  it('never reads as "no impact" when the only file is not indexed', () => {
    const s = blastSummary(
      { ...base, totals: { symbols: 0, callers: 0, test_callers: 0, caller_files: 0, endpoints: 0 }, files_not_indexed: ['src/new.ts'] },
      files,
    );
    expect(s).toBe(
      'No changed symbols were found in the index for the files of this PR. Only direct callers are counted. ' +
        'Impact unknown for 1 changed source file not in the index (added, vendored or skipped): src/new.ts.',
    );
  });

  it('mentions endpoints in changed files and the caller cap', () => {
    const s = blastSummary({ ...base, endpoints_in_changed_files: ['GET /a'], truncated: true }, { ...files, capPerSymbol: 20 });
    expect(s).toContain('The changed files declare 1 endpoint.');
    expect(s).toContain('Caller lists are cut to 20 per symbol; the counts and endpoints are complete.');
  });
});
