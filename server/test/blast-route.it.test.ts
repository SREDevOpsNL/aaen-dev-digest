/**
 * `GET /pulls/:id/blast-radius` over a real Postgres index (specs/05).
 *
 * The app gets recording doubles for every outside call the route must not
 * make: GitHub, `codeIndex` (the ripgrep/clone fallback), the three LLM
 * providers and the embedder. Each records any method call. The route tests
 * assert they stay at zero; the positive controls at the end show that each
 * recorder is really the one the app uses, so "zero" is not vacuous.
 */
import { MockGitHubClient } from "../src/adapters/mocks.js";
import { vi, describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { BlastRadiusResponse, type CodeIndex, type Embedder, type GitHubClient, type LLMProvider } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);

/** A double whose every method records `<label>.<method>` and then fails. */
function recorder<T extends object>(label: string, calls: string[], fixed: Record<string, unknown> = {}): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      if (prop === 'then') return undefined; // not a thenable
      if (typeof prop === 'string' && prop in fixed) return fixed[prop];
      return async () => {
        calls.push(`${label}.${String(prop)}`);
        throw new Error(`${label}.${String(prop)} must not be called`);
      };
    },
  });
}

d('GET /pulls/:id/blast-radius (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  const calls: string[] = [];
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const llm = (id: 'openai' | 'anthropic' | 'openrouter') => recorder<LLMProvider>(`llm:${id}`, calls, { id });
    app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        github: recorder<GitHubClient>('github', calls),
        codeIndex: recorder<CodeIndex>('codeIndex', calls),
        embedder: recorder<Embedder>('embedder', calls),
        llm: { openai: llm('openai'), anthropic: llm('anthropic'), openrouter: llm('openrouter') },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function newRepo(opts: { ws?: string; indexed?: boolean; clonePath?: string } = {}) {
    const name = `blast-route-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: opts.ws ?? workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath: opts.clonePath ?? null })
      .returning();
    if (opts.indexed !== false) {
      await pg.handle.db
        .insert(t.repoIndexState)
        .values({ repoId: repo!.id, lastIndexedSha: 'sha-idx', indexerVersion: 2, status: 'full' });
    }
    return repo!;
  }

  async function newPr(repoId: string, files: string[], opts: { ws?: string; filesCount?: number } = {}) {
    const number = 100 + seq++;
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: opts.ws ?? workspaceId,
        repoId,
        number,
        title: `PR ${number}`,
        author: 'dev',
        branch: `feat/${number}`,
        base: 'main',
        headSha: `head${number}`,
        filesHeadSha: files.length ? `head${number}` : null,
        filesCount: opts.filesCount ?? files.length,
        status: 'open',
      })
      .returning();
    if (files.length > 0) {
      await pg.handle.db.insert(t.prFiles).values(files.map((path) => ({ prId: pr!.id, path, additions: 1, deletions: 0 })));
    }
    return pr!;
  }

  const sym = (repoId: string, path: string, name: string, line: number, endLine: number) => ({
    repoId, path, name, kind: 'function', line, endLine, exported: true,
  });

  async function get(prId: string) {
    return app.inject({ method: 'GET', url: `/pulls/${prId}/blast-radius` });
  }

  it('returns the contract shape from the index, with zero outside calls', async () => {
    const repo = await newRepo();
    const db = pg.handle.db;
    await db.insert(t.symbols).values([
      sym(repo.id, 'src/routes.ts', 'handler', 1, 10),
      sym(repo.id, 'src/app.ts', 'boot', 1, 20),
    ]);
    await db.insert(t.references).values([
      { repoId: repo.id, fromPath: 'src/app.ts', toSymbol: 'handler', line: 5, declFile: 'src/routes.ts' },
      { repoId: repo.id, fromPath: 'test/routes.test.ts', toSymbol: 'handler', line: 3, declFile: 'src/routes.ts' },
    ]);
    await db.insert(t.fileFacts).values([
      { repoId: repo.id, filePath: 'src/routes.ts', endpoints: ['POST /pulls/:id/review'], crons: [] },
      { repoId: repo.id, filePath: 'src/app.ts', endpoints: ['GET /health'], crons: [] },
    ]);
    const pr = await newPr(repo.id, ['src/routes.ts', 'src/added.ts', 'README.md'], { filesCount: 5 });

    const before = calls.length;
    const res = await get(pr.id);

    expect(res.statusCode).toBe(200);
    const body = BlastRadiusResponse.parse(res.json());
    expect(body).toMatchObject({
      degraded: false,
      reason: null,
      endpoints_affected: ['GET /health'],
      endpoints_in_changed_files: ['POST /pulls/:id/review'],
      totals: { symbols: 1, callers: 2, test_callers: 1, caller_files: 2, endpoints: 1 },
      files_not_indexed: ['src/added.ts'],
      pr_files_incomplete: true,
      index: { status: 'full', sha: 'sha-idx' },
    });
    expect(body.downstream).toEqual([
      {
        symbol: 'handler',
        file: 'src/routes.ts',
        callers_total: 2,
        callers: [
          { name: 'boot', file: 'src/app.ts', line: 5, is_test: false },
          // No enclosing symbol: the caller is named after its file.
          { name: 'routes.test.ts', file: 'test/routes.test.ts', line: 3, is_test: true },
        ],
        endpoints_affected: ['GET /health'],
        crons_affected: [],
      },
    ]);
    expect(body.summary).toContain('Impact unknown for 1 changed source file not in the index');
    expect(body.elapsed_ms).toBeGreaterThanOrEqual(0);
    expect(calls.slice(before)).toEqual([]);
  });

  it('requires a detail refresh for legacy files with no recorded head', async () => {
    const repo = await newRepo();
    const pr = await newPr(repo.id, [], { filesCount: 1 });
    await pg.handle.db.insert(t.prFiles).values({ prId: pr.id, path: 'src/legacy.ts' });

    const body = BlastRadiusResponse.parse((await get(pr.id)).json());
    expect(body).toMatchObject({ degraded: true, reason: 'stale_pr_files', index: null, files_not_indexed: [] });
  });

  it('rejects a previous head with the same file count until PR detail refreshes the paths', async () => {
    const repo = await newRepo();
    const pr = await newPr(repo.id, [], { filesCount: 1 });
    const github = new MockGitHubClient();
    const detail = await github.getPullRequest(repo, pr.number);
    const list = vi.spyOn(github, 'listPullRequests');
    const load = vi.spyOn(github, 'getPullRequest');
    const client = vi.spyOn(app.container, 'github').mockResolvedValue(github);
    const radius = vi.spyOn(app.container.repoIntel, 'getBlastRadius');
    const readBlast = async () => {
      const before = calls.length;
      const githubCalls = client.mock.calls.length;
      const result = BlastRadiusResponse.parse((await get(pr.id)).json());
      expect(client).toHaveBeenCalledTimes(githubCalls);
      expect(calls.slice(before)).toEqual([]);
      return result;
    };
    const sync = async (head: string, path: string) => {
      const current = {
        ...detail, head_sha: head, files_count: 1, commits: [],
        files: [{ path, additions: 1, deletions: 0, patch: null }],
      };
      list.mockResolvedValue([current]);
      load.mockResolvedValue(current);
      const synced = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      expect(synced.statusCode).toBe(200);
    };
    const open = async () => {
      const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}` });
      expect(res.statusCode).toBe(200);
    };
    try {
      await sync('first', 'src/old.ts');
      await open();
      expect((await readBlast()).files_not_indexed).toEqual(['src/old.ts']);

      await sync('second', 'src/new.ts');
      const stale = await readBlast();
      expect(stale).toMatchObject({
        degraded: true, reason: 'stale_pr_files', pr_files_incomplete: true,
        index: null, changed_symbols: [], downstream: [], files_not_indexed: [],
      });
      expect(stale.summary).toMatch(/refresh/i);
      expect(radius).toHaveBeenCalledTimes(1);

      await open();
      const fresh = await readBlast();
      expect(fresh).toMatchObject({
        degraded: false, reason: null, pr_files_incomplete: false, files_not_indexed: ['src/new.ts'],
      });
      expect(radius).toHaveBeenLastCalledWith(repo.id, ['src/new.ts'], { indexOnly: true });
    } finally {
      list.mockRestore();
      load.mockRestore();
      client.mockRestore();
      radius.mockRestore();
    }
  });

  it("answers 404 for another workspace's PR", async () => {
    const [foreign] = await pg.handle.db.insert(t.workspaces).values({ name: `foreign-${seq++}` }).returning();
    const repo = await newRepo({ ws: foreign!.id });
    const pr = await newPr(repo.id, ['src/a.ts'], { ws: foreign!.id });

    const res = await get(pr.id);

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('answers 404 for an unknown PR and 422 for a malformed id', async () => {
    expect((await get('00000000-0000-4000-8000-0000000000bb')).statusCode).toBe(404);
    expect((await get('not-a-uuid')).statusCode).toBe(422);
  });

  it('a PR with no pr_files: degraded no_pr_files, and the index is not consulted', async () => {
    const repo = await newRepo();
    const pr = await newPr(repo.id, [], { filesCount: 4 });
    const before = calls.length;

    const body = BlastRadiusResponse.parse((await get(pr.id)).json());

    expect(body).toMatchObject({ degraded: true, reason: 'no_pr_files', index: null, pr_files_incomplete: true });
    expect(body.summary).toMatch(/Open the PR in the studio once/);
    expect(calls.slice(before)).toEqual([]);
  });

  it('a PR whose only file is added: not indexed, impact unknown, never "no impact"', async () => {
    const repo = await newRepo();
    await pg.handle.db.insert(t.symbols).values(sym(repo.id, 'src/existing.ts', 'x', 1, 2));
    const pr = await newPr(repo.id, ['src/forwarder.ts']);

    const body = BlastRadiusResponse.parse((await get(pr.id)).json());

    expect(body).toMatchObject({ degraded: false, files_not_indexed: ['src/forwarder.ts'], downstream: [] });
    expect(body.totals.symbols).toBe(0);
    expect(body.summary).toContain('Impact unknown for 1 changed source file not in the index');
  });

  it('a repository that was never indexed: no_data, without the ripgrep fallback', async () => {
    const repo = await newRepo({ indexed: false, clonePath: '/nonexistent/clone' });
    const pr = await newPr(repo.id, ['src/a.ts']);
    const before = calls.length;

    const body = BlastRadiusResponse.parse((await get(pr.id)).json());

    expect(body).toMatchObject({ degraded: true, reason: 'no_data' });
    expect(calls.slice(before)).toEqual([]);
  });

  describe('positive controls: each recorder is the one the app uses', () => {
    it('codeIndex: the non-index-only facade path reaches it', async () => {
      const repo = await newRepo({ indexed: false, clonePath: '/nonexistent/clone' });
      const before = calls.length;
      await app.container.repoIntel.getBlastRadius(repo.id, ['src/a.ts']);
      expect(calls.slice(before)).toEqual(['codeIndex.symbols']);
    });

    it('github: the syncing PR list reaches it', async () => {
      const repo = await newRepo();
      const before = calls.length;
      await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      expect(calls.slice(before)).toContain('github.listPullRequests');
    });

    it('llm and embedder: the container hands out the recorders', async () => {
      const before = calls.length;
      for (const id of ['openai', 'anthropic', 'openrouter'] as const) {
        await (await app.container.llm(id)).complete({} as never).catch(() => undefined);
      }
      await (await app.container.embedder()).embed(['x']).catch(() => undefined);
      expect(calls.slice(before)).toEqual(['llm:openai.complete', 'llm:anthropic.complete', 'llm:openrouter.complete', 'embedder.embed']);
    });
  });
});
