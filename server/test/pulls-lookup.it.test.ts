/**
 * `GET /repos/:id/pulls/:number` — resolve a PR number from the database only.
 *
 * Every app here gets a GitHub client that records any call. The lookup must
 * leave it untouched; a positive control shows the same recorder does see the
 * syncing `GET /repos/:id/pulls`, so "zero calls" is not vacuous.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { GitHubClient, PrLookup } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/** A GitHub client whose every method records its name and then fails. */
function recordingGitHub(): { client: GitHubClient; calls: string[] } {
  const calls: string[] = [];
  const client = new Proxy({} as GitHubClient, {
    get(_target, prop) {
      if (prop === 'then') return undefined; // not a thenable
      return async () => {
        calls.push(String(prop));
        throw new Error(`GitHub must not be called (${String(prop)})`);
      };
    },
  });
  return { client, calls };
}

let seq = 0;
async function insertRepo(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `lookup-${seq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  return repo!;
}

async function insertPr(
  db: PgFixture['handle']['db'],
  workspaceId: string,
  repoId: string,
  number: number,
  overrides: Partial<typeof t.pullRequests.$inferInsert> = {},
) {
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId,
      number,
      title: `PR ${number}`,
      author: 'dev',
      branch: `feat/${number}`,
      base: 'main',
      headSha: `sha${number}`,
      additions: 1,
      deletions: 0,
      filesCount: 2,
      status: 'open',
      ...overrides,
    })
    .returning();
  return pr!;
}

d('GET /repos/:id/pulls/:number (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let app: FastifyInstance;
  let gh: ReturnType<typeof recordingGitHub>;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    gh = recordingGitHub();
    app = await buildApp({ config: config(), db: pg.handle.db, overrides: { github: gh.client } });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('returns the imported PR by number without calling GitHub', async () => {
    const repo = await insertRepo(pg.handle.db, workspaceId);
    const pr = await insertPr(pg.handle.db, workspaceId, repo.id, 3, { title: 'Add forwarder' });
    // Same number in another repo must not be picked.
    const other = await insertRepo(pg.handle.db, workspaceId);
    await insertPr(pg.handle.db, workspaceId, other.id, 3, { title: 'Other repo' });

    const before = gh.calls.length;
    const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls/3` });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual<PrLookup>({
      id: pr.id,
      number: 3,
      title: 'Add forwarder',
      status: 'open',
      head_sha: 'sha3',
      files_count: 2,
    });
    expect(gh.calls.slice(before)).toEqual([]);
  });

  it('answers 404 not_found for a PR number that is not imported', async () => {
    const repo = await insertRepo(pg.handle.db, workspaceId);
    await insertPr(pg.handle.db, workspaceId, repo.id, 4);

    const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls/5` });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found', message: 'Pull request #5 is not imported' } });
  });

  it('answers 404 not_found for an unknown repo', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/repos/00000000-0000-4000-8000-0000000000aa/pulls/3',
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found', message: 'Repo not found' } });
  });

  it("never returns another workspace's repo or PR", async () => {
    const [foreignWs] = await pg.handle.db.insert(t.workspaces).values({ name: `foreign-${seq++}` }).returning();
    const foreignRepo = await insertRepo(pg.handle.db, foreignWs!.id);
    await insertPr(pg.handle.db, foreignWs!.id, foreignRepo.id, 3);

    const res = await app.inject({ method: 'GET', url: `/repos/${foreignRepo.id}/pulls/3` });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('maps an unknown stored status to needs_review instead of failing', async () => {
    const repo = await insertRepo(pg.handle.db, workspaceId);
    await insertPr(pg.handle.db, workspaceId, repo.id, 6, { status: 'something-new' });

    const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls/6` });

    expect(res.statusCode).toBe(200);
    expect((res.json() as PrLookup).status).toBe('needs_review');
  });

  it('positive control: the recorder sees the syncing list route', async () => {
    const repo = await insertRepo(pg.handle.db, workspaceId);
    const before = gh.calls.length;

    const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });

    // The list route tolerates GitHub failures and still serves persisted PRs.
    expect(res.statusCode).toBe(200);
    expect(gh.calls.slice(before)).toContain('listPullRequests');
  });
});
