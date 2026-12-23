/**
 * Route smoke over a real Postgres: one happy path plus the edge that matters
 * (usually workspace scoping) for every registered route that no other test
 * calls. Found by mapping all registered routes to the URLs the test suite
 * injects (2026-12-23: 63 routes, 12 never called).
 *
 * Outside services are mocks: git (clone / fetch jobs), GitHub and the LLM
 * providers, so nothing leaves the process and no key is needed.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);

d('route smoke for otherwise untested routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  let foreignWs: string;
  let seq = 0;
  const llm = new MockLLMProvider('openai', { models: [{ id: 'gpt-4.1', provider: 'openai' }] });

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [foreign] = await pg.handle.db.insert(t.workspaces).values({ name: 'foreign-smoke' }).returning();
    foreignWs = foreign!.id;
    app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        llm: { openai: llm },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const db = () => pg.handle.db;
  const MISSING = '00000000-0000-4000-8000-000000000000';

  async function newRepo(ws = workspaceId) {
    const name = `smoke-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    return repo!;
  }

  async function newPr(repoId: string, ws = workspaceId) {
    const number = 900 + seq++;
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: ws, repoId, number, title: `PR ${number}`, author: 'dev',
        branch: `feat/${number}`, base: 'main', headSha: `h${number}`, filesCount: 0, status: 'open',
      })
      .returning();
    return pr!;
  }

  async function newRun(prId: string, status: string, ws = workspaceId) {
    const [run] = await db().insert(t.agentRuns).values({ workspaceId: ws, prId, status }).returning();
    return run!;
  }

  // ---- health ---------------------------------------------------------------

  it('GET /health/ready is 200 when the database answers', async () => {
    const res = await app.inject({ url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ready: true });
  });

  // ---- workspace ------------------------------------------------------------

  it("GET /workspace lists this workspace's repos and none of another's", async () => {
    const mine = await newRepo();
    const theirs = await newRepo(foreignWs);
    const res = await app.inject({ url: '/workspace' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { workspaceId: string; repos: Array<{ id: string }> };
    expect(body.workspaceId).toBe(workspaceId);
    const ids = body.repos.map((r) => r.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
  });

  // ---- runs -----------------------------------------------------------------

  it('GET /pulls/:id/runs/active lists only running runs of this workspace', async () => {
    // run_agent_on_pr (devdigest-mcp) attaches to these instead of paying for a second run.
    const pr = await newPr((await newRepo()).id);
    const running = await newRun(pr.id, 'running');
    await newRun(pr.id, 'done');
    await newRun(pr.id, 'running', foreignWs);

    const res = await app.inject({ url: `/pulls/${pr.id}/runs/active` });
    expect(res.statusCode).toBe(200);
    expect((res.json() as Array<{ run_id: string }>).map((r) => r.run_id)).toEqual([running.id]);
  });

  it('DELETE /runs/:id removes a run from the history; a foreign run is left alone', async () => {
    const pr = await newPr((await newRepo()).id);
    const mine = await newRun(pr.id, 'done');
    const theirs = await newRun(pr.id, 'done', foreignWs);

    const del = await app.inject({ method: 'DELETE', url: `/runs/${mine.id}` });
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ ok: true });
    const history = (await app.inject({ url: `/pulls/${pr.id}/runs` })).json() as Array<{ id?: string; run_id?: string }>;
    expect(history.map((r) => r.id ?? r.run_id)).not.toContain(mine.id);

    const foreign = await app.inject({ method: 'DELETE', url: `/runs/${theirs.id}` });
    expect(foreign.json()).toEqual({ ok: false });
    const [still] = await db().select().from(t.agentRuns).where(eq(t.agentRuns.id, theirs.id));
    expect(still).toBeDefined();
  });

  // ---- repos ----------------------------------------------------------------

  it('POST /repos/:id/refresh queues a clone job; a foreign repo is a 404', async () => {
    const repo = await newRepo();
    const res = await app.inject({ method: 'POST', url: `/repos/${repo.id}/refresh` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'refreshing' });
    const jobs = await db()
      .select()
      .from(t.jobs)
      .where(and(eq(t.jobs.workspaceId, workspaceId), eq(t.jobs.kind, 'clone')));
    expect(jobs.some((j) => (j.payload as { repoId?: string }).repoId === repo.id)).toBe(true);

    const foreign = await newRepo(foreignWs);
    const res404 = await app.inject({ method: 'POST', url: `/repos/${foreign.id}/refresh` });
    expect(res404.statusCode).toBe(404);
    expect(res404.json().error.code).toBe('not_found');
  });

  it('DELETE /repos/:id removes the repo; a foreign repo is a 404 and survives', async () => {
    const repo = await newRepo();
    const res = await app.inject({ method: 'DELETE', url: `/repos/${repo.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ deleted: repo.id });
    const listed = (await app.inject({ url: '/repos' })).json() as Array<{ id: string }>;
    expect(listed.map((r) => r.id)).not.toContain(repo.id);

    const foreign = await newRepo(foreignWs);
    expect((await app.inject({ method: 'DELETE', url: `/repos/${foreign.id}` })).statusCode).toBe(404);
    const [still] = await db().select().from(t.repos).where(eq(t.repos.id, foreign.id));
    expect(still).toBeDefined();
  });

  // ---- repo intelligence ------------------------------------------------------

  it('GET /repos/:id/index-state reads an owned repo; a foreign or unknown repo is a 404', async () => {
    const repo = await newRepo();
    await db()
      .insert(t.repoIndexState)
      .values({ repoId: repo.id, lastIndexedSha: 'sha-smoke', indexerVersion: 2, status: 'full' });
    const res = await app.inject({ url: `/repos/${repo.id}/index-state` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ repoId: repo.id, status: 'full', lastIndexedSha: 'sha-smoke' });

    const foreign = await newRepo(foreignWs);
    await db()
      .insert(t.repoIndexState)
      .values({ repoId: foreign.id, lastIndexedSha: 'sha-foreign', indexerVersion: 2, status: 'full' });
    const leak = await app.inject({ url: `/repos/${foreign.id}/index-state` });
    expect(leak.statusCode).toBe(404);
    expect(leak.body).not.toContain('sha-foreign');
    expect((await app.inject({ url: `/repos/${MISSING}/index-state` })).statusCode).toBe(404);
  });

  it('POST /repos/:id/resync is 202 for an owned repo; a foreign repo is a 404 and queues nothing', async () => {
    const repo = await newRepo();
    const res = await app.inject({ method: 'POST', url: `/repos/${repo.id}/resync` });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ status: 'accepted' });

    const foreign = await newRepo(foreignWs);
    const res404 = await app.inject({ method: 'POST', url: `/repos/${foreign.id}/resync` });
    expect(res404.statusCode).toBe(404);
    const queued = await db().select().from(t.jobs).where(eq(t.jobs.kind, 'repo-intel-resync'));
    expect(queued.some((j) => (j.payload as { repoId?: string }).repoId === foreign.id)).toBe(false);
  });

  // ---- conventions ------------------------------------------------------------

  it('GET /repos/:id/conventions lists the repo candidates; a foreign repo is a 404', async () => {
    const repo = await newRepo();
    await db().insert(t.conventions).values({ workspaceId, repoId: repo.id, rule: 'Use named exports.', category: 'imports' });
    const res = await app.inject({ url: `/repos/${repo.id}/conventions` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([expect.objectContaining({ rule: 'Use named exports.', status: 'pending' })]);

    const foreign = await newRepo(foreignWs);
    expect((await app.inject({ url: `/repos/${foreign.id}/conventions` })).statusCode).toBe(404);
  });

  // ---- skills and agents --------------------------------------------------------

  it('GET /skills/:id/agents lists the linked agents; an unknown skill is a 404', async () => {
    const agent = (await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `Smoke agent ${seq++}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.' },
    })).json() as { id: string; name: string };
    const skill = (await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: `smoke-skill-${seq++}`, description: 'Smoke.', type: 'rubric', body: 'Check things.', link_agent_id: agent.id },
    })).json() as { id: string };

    const res = await app.inject({ url: `/skills/${skill.id}/agents` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([{ id: agent.id, name: agent.name }]);
    expect((await app.inject({ url: `/skills/${MISSING}/agents` })).statusCode).toBe(404);
  });

  it("GET /agents/:id/models and /providers/:id/models list the provider's models", async () => {
    const agent = (await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `Models agent ${seq++}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.' },
    })).json() as { id: string };

    const byAgent = await app.inject({ url: `/agents/${agent.id}/models` });
    expect(byAgent.statusCode).toBe(200);
    expect(byAgent.json()).toEqual([expect.objectContaining({ id: 'gpt-4.1' })]);
    const byProvider = await app.inject({ url: '/providers/openai/models' });
    expect(byProvider.json()).toEqual([expect.objectContaining({ id: 'gpt-4.1' })]);

    expect((await app.inject({ url: `/agents/${MISSING}/models` })).statusCode).toBe(404);
    expect((await app.inject({ url: '/providers/not-a-provider/models' })).statusCode).toBe(422);
  });
});
