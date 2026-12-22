/**
 * Blast Radius assembly (pure) and the facade's index-only branches.
 * Spec 05, "Facade changes". DB-backed SQL cases: repo-intel-blast.it.test.ts.
 */
import { describe, it, expect } from 'vitest';
import {
  assembleBlast,
  enclosingSymbol,
  isTestPath,
  usableEndpoints,
  type AssembleBlastInput,
  type BlastReferenceInput,
} from '../src/modules/repo-intel/blast.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { BlastIndexInfo, IndexState } from '../src/modules/repo-intel/types.js';

const INDEX: BlastIndexInfo = { status: 'full', sha: 'abc123', updatedAt: new Date('2026-12-01T00:00:00Z') };

function input(over: Partial<AssembleBlastInput> = {}): AssembleBlastInput {
  return {
    changedFiles: ['src/a.ts'],
    declSymbols: [{ path: 'src/a.ts', name: 'foo', kind: 'function', line: 1, endLine: 10 }],
    references: [],
    callerSymbols: [],
    facts: [],
    indexedChangedFiles: new Set(['src/a.ts']),
    index: INDEX,
    maxCallersPerSymbol: 20,
    ...over,
  };
}

const ref = (fromPath: string, toSymbol = 'foo', declFile = 'src/a.ts', line = 5, rank: number | null = 1): BlastReferenceInput => ({
  fromPath,
  toSymbol,
  declFile,
  line,
  rank,
});

describe('isTestPath / usableEndpoints / enclosingSymbol', () => {
  it.each([
    ['server/test/reviews.it.test.ts', true],
    ['src/__tests__/x.ts', true],
    ['client/src/foo.test.tsx', true],
    ['e2e/specs/flow.ts', true],
    ['src/a.spec.js', true],
    ['src/latest.ts', false],
    ['src/contest/rules.ts', false],
    ['client/src/lib/hooks/reviews.ts', false],
  ])('%s → %s', (path, expected) => {
    expect(isTestPath(path)).toBe(expected);
  });

  it('drops template-literal endpoints', () => {
    expect(usableEndpoints(['GET /agents', 'GET /pulls/${id}', 'POST /x'])).toEqual(['GET /agents', 'POST /x']);
  });

  it('names the innermost symbol whose range covers the line', () => {
    const rows = [
      { path: 'f.ts', name: 'Outer', kind: 'class', line: 1, endLine: 50 },
      { path: 'f.ts', name: 'Outer.run', kind: 'method', line: 10, endLine: 20 },
      { path: 'f.ts', name: 'inner', kind: 'function', line: 10, endLine: 20 },
      { path: 'f.ts', name: 'later', kind: 'function', line: 60, endLine: 70 },
    ];
    expect(enclosingSymbol(rows, 15)).toBe('inner');
    expect(enclosingSymbol(rows, 30)).toBe('Outer');
    expect(enclosingSymbol(rows, 55)).toBeNull();
  });

  it('treats a row without endLine as open-ended (older index data)', () => {
    expect(enclosingSymbol([{ path: 'f.ts', name: 'old', kind: 'function', line: 3, endLine: null }], 99)).toBe('old');
  });
});

describe('assembleBlast', () => {
  it('caps callers per symbol and reports totals from before the cap', () => {
    const refs: BlastReferenceInput[] = [];
    for (let i = 0; i < 25; i++) {
      refs.push(ref(`src/foo-caller-${i}.ts`, 'foo'));
      refs.push(ref(`src/bar-caller-${i}.ts`, 'bar'));
    }
    const out = assembleBlast(
      input({
        declSymbols: [
          { path: 'src/a.ts', name: 'foo', kind: 'function', line: 1, endLine: 10 },
          { path: 'src/a.ts', name: 'bar', kind: 'function', line: 11, endLine: 20 },
        ],
        references: refs,
      }),
    );
    expect(out.callers.filter((c) => c.viaSymbol === 'foo')).toHaveLength(20);
    expect(out.callers.filter((c) => c.viaSymbol === 'bar')).toHaveLength(20);
    expect(out.changedSymbols.map((s) => s.callersTotal)).toEqual([25, 25]);
    expect(out.totals).toMatchObject({ symbols: 2, callers: 50, callerFiles: 50 });
    expect(out.truncated).toBe(true);
  });

  it("attributes endpoints from callers past the cap to the symbol, and reports the cap", () => {
    // 25 callers ranked so that the one with an endpoint sorts last and is cut.
    const refs = Array.from({ length: 25 }, (_, i) => ref(`src/c${String(i).padStart(2, '0')}.ts`, 'foo', 'src/a.ts', 5, 25 - i));
    const out = assembleBlast(
      input({
        references: refs,
        facts: [
          { filePath: 'src/c24.ts', endpoints: ['GET /late'], crons: ['0 0 * * *'] },
          { filePath: 'test/x.test.ts', endpoints: ['GET /test-only'], crons: [] },
        ],
      }),
    );
    expect(out.callers.map((c) => c.file)).not.toContain('src/c24.ts');
    expect(out.changedSymbols[0]).toMatchObject({ callersTotal: 25, endpoints: ['GET /late'], crons: ['0 0 * * *'] });
    expect(out.impactedEndpoints).toEqual(['GET /late']);
    expect(out.callerCapPerSymbol).toBe(20);
  });

  it('keeps equal names in two changed files separate', () => {
    const out = assembleBlast(
      input({
        changedFiles: ['src/a.ts', 'src/b.ts'],
        declSymbols: [
          { path: 'src/a.ts', name: 'run', kind: 'function', line: 1, endLine: 5 },
          { path: 'src/b.ts', name: 'run', kind: 'function', line: 1, endLine: 5 },
        ],
        references: [ref('src/x.ts', 'run', 'src/a.ts'), ref('src/y.ts', 'run', 'src/b.ts'), ref('src/z.ts', 'run', 'src/b.ts')],
        indexedChangedFiles: new Set(['src/a.ts', 'src/b.ts']),
      }),
    );
    expect(out.changedSymbols.map((s) => [s.file, s.callersTotal])).toEqual([
      ['src/a.ts', 1],
      ['src/b.ts', 2],
    ]);
    expect(out.callers.map((c) => [c.declFile, c.file])).toEqual([
      ['src/a.ts', 'src/x.ts'],
      ['src/b.ts', 'src/y.ts'],
      ['src/b.ts', 'src/z.ts'],
    ]);
  });

  it('orders non-test callers first, then by rank, and counts test callers', () => {
    const out = assembleBlast(
      input({
        references: [
          ref('server/test/a.test.ts', 'foo', 'src/a.ts', 5, 9),
          ref('src/low.ts', 'foo', 'src/a.ts', 5, 0.1),
          ref('src/high.ts', 'foo', 'src/a.ts', 5, 0.9),
          ref('src/norank.ts', 'foo', 'src/a.ts', 5, null),
        ],
      }),
    );
    expect(out.callers.map((c) => c.file)).toEqual([
      'src/high.ts',
      'src/low.ts',
      'src/norank.ts',
      'server/test/a.test.ts',
    ]);
    expect(out.callers.find((c) => c.file === 'src/norank.ts')?.rank).toBe(0);
    expect(out.totals?.testCallers).toBe(1);
  });

  it('does not count a reference from the declaring file as a caller', () => {
    const out = assembleBlast(input({ references: [ref('src/a.ts'), ref('src/b.ts')] }));
    expect(out.callers.map((c) => c.file)).toEqual(['src/b.ts']);
  });

  it('deduplicates callers by file and enclosing symbol, naming the enclosing symbol', () => {
    const out = assembleBlast(
      input({
        references: [ref('src/b.ts', 'foo', 'src/a.ts', 3), ref('src/b.ts', 'foo', 'src/a.ts', 4), ref('src/b.ts', 'foo', 'src/a.ts', 30)],
        callerSymbols: [
          { path: 'src/b.ts', name: 'useFoo', kind: 'function', line: 1, endLine: 10 },
          { path: 'src/b.ts', name: 'other', kind: 'function', line: 20, endLine: 40 },
        ],
      }),
    );
    expect(out.callers.map((c) => [c.symbol, c.line])).toEqual([
      ['useFoo', 3],
      ['other', 30],
    ]);
  });

  it('ignores references to symbols that are not changed symbols', () => {
    const out = assembleBlast(input({ references: [ref('src/b.ts', 'notChanged')] }));
    expect(out.callers).toEqual([]);
  });

  it('skips qualified Class.method duplicates among changed symbols', () => {
    const out = assembleBlast(
      input({
        declSymbols: [
          { path: 'src/a.ts', name: 'Svc', kind: 'class', line: 1, endLine: 20 },
          { path: 'src/a.ts', name: 'Svc.run', kind: 'method', line: 2, endLine: 5 },
        ],
      }),
    );
    expect(out.changedSymbols.map((s) => s.name)).toEqual(['Svc']);
  });

  it('reports endpoints from caller files, not from test files or template paths', () => {
    const out = assembleBlast(
      input({
        references: [ref('src/routes.ts'), ref('server/test/reviews.it.test.ts')],
        facts: [
          { filePath: 'src/routes.ts', endpoints: ['GET /agents', 'GET /pulls/${id}'], crons: [] },
          { filePath: 'server/test/reviews.it.test.ts', endpoints: ['POST /pulls/x/review'], crons: [] },
        ],
      }),
    );
    expect(out.impactedEndpoints).toEqual(['GET /agents']);
    expect(Object.keys(out.factsByFile ?? {})).toEqual(['src/routes.ts']);
    expect(out.totals?.endpoints).toBe(1);
  });

  it('reports endpoints declared in the changed files separately', () => {
    const out = assembleBlast(
      input({ facts: [{ filePath: 'src/a.ts', endpoints: ['POST /pulls/:id/review'], crons: [] }] }),
    );
    expect(out.endpointsInChangedFiles).toEqual(['POST /pulls/:id/review']);
    expect(out.impactedEndpoints).toEqual([]);
  });

  it('lists changed source files with no index entry, ignoring non-source files', () => {
    const out = assembleBlast(
      input({
        changedFiles: ['src/a.ts', 'src/new.ts', 'server/src/vendor/shared/x.ts', 'README.md', 'package.json'],
        indexedChangedFiles: new Set(['src/a.ts']),
      }),
    );
    expect(out.filesNotIndexed).toEqual(['src/new.ts', 'server/src/vendor/shared/x.ts']);
  });

  it('a full index is not degraded; a partial one returns data tagged index_partial', () => {
    const full = assembleBlast(input({ references: [ref('src/b.ts')] }));
    expect(full.degraded).toBe(false);
    expect(full.reason).toBeUndefined();
    expect(full.index).toEqual(INDEX);

    const partial = assembleBlast(input({ references: [ref('src/b.ts')], index: { ...INDEX, status: 'partial' } }));
    expect(partial.degraded).toBe(true);
    expect(partial.reason).toBe('index_partial');
    expect(partial.callers).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Facade branches with a stubbed repository. The codeIndex and clone reader
// record any call: the index-only path must never reach them.
// ---------------------------------------------------------------------------

function service(opts: { flag: boolean; state: Partial<IndexState> | null }) {
  const fallbackCalls: string[] = [];
  const container = {
    config: { repoIntelEnabled: opts.flag },
    db: {} as never,
    codeIndex: {
      symbols: async () => {
        fallbackCalls.push('symbols');
        return [];
      },
      references: async () => {
        fallbackCalls.push('references');
        return [];
      },
    },
  } as never;
  const svc = new RepoIntelService(container);
  const state = opts.state
    ? ({ repoId: 'r1', lastIndexedSha: 'abc', updatedAt: new Date(0), filesIndexed: 1, filesSkipped: 0, durationMs: 0, indexerVersion: 2, ...opts.state } as IndexState)
    : null;
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    tryGetIndexState: async () => state,
    getRepoBasics: async () => {
      fallbackCalls.push('getRepoBasics');
      return { owner: 'o', name: 'n', clonePath: '/tmp/none' };
    },
    getSymbolRows: async (_r: string, paths: string[]) =>
      paths.includes('a.ts') ? [{ path: 'a.ts', name: 'foo', kind: 'function', line: 1, endLine: 5, exported: true, signature: null }] : [],
    getResolvedCallers: async () => [{ fromPath: 'b.ts', toSymbol: 'foo', declFile: 'a.ts', line: 3, rank: null }],
    getFileFacts: async () => [],
    getIndexedPaths: async () => new Set(['a.ts']),
  };
  return { svc, fallbackCalls };
}

describe('getBlastRadius indexOnly', () => {
  it.each([
    ['flag off', { flag: false, state: { status: 'full' as const } }, 'flag_off'],
    ['never indexed', { flag: true, state: null }, 'no_data'],
    ['failed index', { flag: true, state: { status: 'failed' as const } }, 'index_failed'],
    ['degraded index', { flag: true, state: { status: 'degraded' as const } }, 'index_failed'],
  ])('%s → empty, degraded, %s, no fallback', async (_label, opts, reason) => {
    const { svc, fallbackCalls } = service(opts);
    const out = await svc.getBlastRadius('r1', ['a.ts'], { indexOnly: true });
    expect(out).toMatchObject({ changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason });
    expect(fallbackCalls).toEqual([]);
  });

  it('full index → persistent result with index info', async () => {
    const { svc, fallbackCalls } = service({ flag: true, state: { status: 'full' } });
    const out = await svc.getBlastRadius('r1', ['a.ts'], { indexOnly: true });
    expect(out.degraded).toBe(false);
    expect(out.callers).toMatchObject([{ file: 'b.ts', viaSymbol: 'foo', declFile: 'a.ts', rank: 0 }]);
    expect(out.index).toMatchObject({ status: 'full', sha: 'abc' });
    expect(fallbackCalls).toEqual([]);
  });

  it('positive control: without indexOnly, a missing index reaches the fallback', async () => {
    const { svc, fallbackCalls } = service({ flag: true, state: null });
    const out = await svc.getBlastRadius('r1', ['a.ts']);
    expect(out.reason).toBe('no_data');
    expect(fallbackCalls).toContain('getRepoBasics');
  });
});
