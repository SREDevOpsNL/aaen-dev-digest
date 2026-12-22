/**
 * Blast Radius over a real Postgres index (spec 05, "Facade changes"):
 * the caller query's LEFT join on file_rank, decl_file selection, the
 * per-symbol cap over real rows, facts of changed files, unindexed files, and
 * `index_partial`. Rows are inserted directly; no clone or indexer runs.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);

d('getBlastRadius on the persistent index (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    app = await buildApp({ config: config(), db: pg.handle.db });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function newRepo(status: 'full' | 'partial' = 'full') {
    const name = `blast-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    await pg.handle.db.insert(t.repoIndexState).values({
      repoId: repo!.id,
      lastIndexedSha: 'sha-1',
      indexerVersion: 2,
      status,
    });
    return repo!.id;
  }

  const sym = (repoId: string, path: string, name: string, line: number, endLine: number) => ({
    repoId,
    path,
    name,
    kind: 'function',
    line,
    endLine,
    exported: true,
  });

  it('keeps 20 callers per symbol and reports 25 for each of two symbols', async () => {
    const repoId = await newRepo();
    await pg.handle.db.insert(t.symbols).values([sym(repoId, 'src/a.ts', 'foo', 1, 5), sym(repoId, 'src/a.ts', 'bar', 6, 10)]);
    const refs = [];
    for (let i = 0; i < 25; i++) {
      refs.push({ repoId, fromPath: `src/f${i}.ts`, toSymbol: 'foo', line: 2, declFile: 'src/a.ts' });
      refs.push({ repoId, fromPath: `src/b${i}.ts`, toSymbol: 'bar', line: 2, declFile: 'src/a.ts' });
    }
    await pg.handle.db.insert(t.references).values(refs);

    const out = await app.container.repoIntel.getBlastRadius(repoId, ['src/a.ts'], { indexOnly: true });

    expect(out.degraded).toBe(false);
    expect(out.callers.filter((c) => c.viaSymbol === 'foo')).toHaveLength(20);
    expect(out.callers.filter((c) => c.viaSymbol === 'bar')).toHaveLength(20);
    expect(out.changedSymbols.map((s) => [s.name, s.callersTotal])).toEqual(
      expect.arrayContaining([
        ['foo', 25],
        ['bar', 25],
      ]),
    );
    expect(out.totals?.callers).toBe(50);
    expect(out.truncated).toBe(true);
    expect(out.index).toMatchObject({ status: 'full', sha: 'sha-1' });
  });

  it('keeps callers without a file_rank row (LEFT join) and orders ranked ones first', async () => {
    const repoId = await newRepo();
    await pg.handle.db.insert(t.symbols).values(sym(repoId, 'src/a.ts', 'foo', 1, 5));
    await pg.handle.db.insert(t.references).values([
      { repoId, fromPath: 'src/ranked.ts', toSymbol: 'foo', line: 3, declFile: 'src/a.ts' },
      { repoId, fromPath: 'src/unranked.ts', toSymbol: 'foo', line: 3, declFile: 'src/a.ts' },
    ]);
    await pg.handle.db
      .insert(t.fileRank)
      .values({ repoId, filePath: 'src/ranked.ts', pagerank: 0.5, hotness: 0, rank: 0.5, percentile: 90 });

    const out = await app.container.repoIntel.getBlastRadius(repoId, ['src/a.ts'], { indexOnly: true });

    expect(out.callers.map((c) => [c.file, c.rank, c.declFile])).toEqual([
      ['src/ranked.ts', 0.5, 'src/a.ts'],
      ['src/unranked.ts', 0, 'src/a.ts'],
    ]);
  });

  it('reads facts of changed files and caller files, ignoring test files', async () => {
    const repoId = await newRepo();
    await pg.handle.db.insert(t.symbols).values(sym(repoId, 'src/routes.ts', 'handler', 1, 5));
    await pg.handle.db.insert(t.references).values([
      { repoId, fromPath: 'src/app.ts', toSymbol: 'handler', line: 3, declFile: 'src/routes.ts' },
      { repoId, fromPath: 'test/routes.test.ts', toSymbol: 'handler', line: 3, declFile: 'src/routes.ts' },
    ]);
    await pg.handle.db.insert(t.fileFacts).values([
      { repoId, filePath: 'src/routes.ts', endpoints: ['POST /pulls/:id/review'], crons: [] },
      { repoId, filePath: 'src/app.ts', endpoints: ['GET /health'], crons: [] },
      { repoId, filePath: 'test/routes.test.ts', endpoints: ['GET /agents'], crons: [] },
    ]);

    const out = await app.container.repoIntel.getBlastRadius(repoId, ['src/routes.ts'], { indexOnly: true });

    expect(out.endpointsInChangedFiles).toEqual(['POST /pulls/:id/review']);
    expect(out.impactedEndpoints).toEqual(['GET /health']);
    expect(out.totals).toMatchObject({ callers: 2, testCallers: 1 });
  });

  it('reports changed source files with no index entry', async () => {
    const repoId = await newRepo();
    await pg.handle.db.insert(t.symbols).values(sym(repoId, 'src/a.ts', 'foo', 1, 5));
    // Indexed by a rank row alone (a file with no symbols still counts).
    await pg.handle.db
      .insert(t.fileRank)
      .values({ repoId, filePath: 'src/index.ts', pagerank: 0.1, hotness: 0, rank: 0.1, percentile: 10 });

    const out = await app.container.repoIntel.getBlastRadius(
      repoId,
      ['src/a.ts', 'src/index.ts', 'src/added.ts', 'docs/x.md'],
      { indexOnly: true },
    );

    expect(out.filesNotIndexed).toEqual(['src/added.ts']);
  });

  it('a partial index returns its data tagged index_partial', async () => {
    const repoId = await newRepo('partial');
    await pg.handle.db.insert(t.symbols).values(sym(repoId, 'src/a.ts', 'foo', 1, 5));
    await pg.handle.db
      .insert(t.references)
      .values({ repoId, fromPath: 'src/b.ts', toSymbol: 'foo', line: 3, declFile: 'src/a.ts' });

    const out = await app.container.repoIntel.getBlastRadius(repoId, ['src/a.ts'], { indexOnly: true });

    expect(out).toMatchObject({ degraded: true, reason: 'index_partial' });
    expect(out.callers).toHaveLength(1);
  });

  it('getIndexedPaths unions symbols, outgoing references and rank rows', async () => {
    const repoId = await newRepo();
    await pg.handle.db.insert(t.symbols).values(sym(repoId, 'src/s.ts', 'x', 1, 2));
    await pg.handle.db
      .insert(t.references)
      .values({ repoId, fromPath: 'src/r.ts', toSymbol: 'x', line: 1, declFile: 'src/s.ts' });
    await pg.handle.db
      .insert(t.fileRank)
      .values({ repoId, filePath: 'src/k.ts', pagerank: 0, hotness: 0, rank: 0, percentile: 0 });

    const repo = new RepoIntelRepository(pg.handle.db);
    const got = await repo.getIndexedPaths(repoId, ['src/s.ts', 'src/r.ts', 'src/k.ts', 'src/none.ts']);

    expect([...got].sort()).toEqual(['src/k.ts', 'src/r.ts', 'src/s.ts']);
    // Scoped to the repo: another repo's rows do not count.
    const other = await newRepo();
    expect((await repo.getIndexedPaths(other, ['src/s.ts'])).size).toBe(0);
    await pg.handle.db.delete(t.repos).where(eq(t.repos.id, other));
  });
});
