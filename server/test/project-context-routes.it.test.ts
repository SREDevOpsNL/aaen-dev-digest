/**
 * Project Context routes (SPEC-06) over a real Postgres and real temporary git
 * clones: listing states, preview safety, attachments and workspace scoping.
 * Nothing leaves the process.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { ContextAttachments, ContextListing } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) console.warn('[project-context-routes] Docker not available — skipping integration tests.');

const MISSING = '00000000-0000-4000-8000-000000000000';

d('project context routes (Testcontainers pg, temporary clones)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  let foreignWs: string;
  let cloneDir: string;
  let git: SimpleGitClient;
  let seq = 0;
  const tokenizer = new TiktokenTokenizer();
  const db = () => pg.handle.db;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await db().select().from(t.workspaces);
    workspaceId = ws!.id;
    const [foreign] = await db().insert(t.workspaces).values({ name: 'foreign-context' }).returning();
    foreignWs = foreign!.id;
    cloneDir = mkdtempSync(join(tmpdir(), 'context-routes-'));
    git = new SimpleGitClient(cloneDir);
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: db(),
      overrides: { git, github: new MockGitHubClient() },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (cloneDir) rmSync(cloneDir, { recursive: true, force: true });
  });

  // ---- fixtures -------------------------------------------------------------

  function run(dir: string, ...args: string[]): string {
    return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
      cwd: dir,
      encoding: 'utf8',
    }).trim();
  }

  function commit(dir: string, files: Record<string, string | Buffer>): string {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), body);
    }
    run(dir, 'add', '-A');
    run(dir, 'commit', '-q', '--allow-empty', '-m', 'c');
    return run(dir, 'rev-parse', 'HEAD');
  }

  async function newRepo(files: Record<string, string | Buffer> = {}, ws = workspaceId) {
    const name = `ctx-${seq++}`;
    const dir = join(cloneDir, 'acme', name);
    mkdirSync(dir, { recursive: true });
    run(dir, 'init', '-q');
    const sha = commit(dir, files);
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    return { id: repo!.id, dir, sha, name };
  }

  async function newAgent(ws = workspaceId, over: Partial<typeof t.agents.$inferInsert> = {}) {
    const [agent] = await db()
      .insert(t.agents)
      .values({ workspaceId: ws, name: `agent-${seq++}`, provider: 'openai', model: 'gpt-4.1', systemPrompt: 's', ...over })
      .returning();
    return agent!;
  }

  async function newSkill(ws = workspaceId, over: Partial<typeof t.skills.$inferInsert> = {}) {
    const [skill] = await db()
      .insert(t.skills)
      .values({ workspaceId: ws, name: `skill-${seq++}`, description: '', type: 'custom', source: 'manual', body: 'b', ...over })
      .returning();
    return skill!;
  }

  const link = (agentId: string, skillId: string, order = 0) =>
    db().insert(t.agentSkills).values({ agentId, skillId, order });

  const job = (repoId: string, status: 'queued' | 'running' | 'done' | 'failed', kind = 'clone', ws = workspaceId) =>
    db()
      .insert(t.jobs)
      .values({ workspaceId: ws, kind, status, payload: { repoId }, finishedAt: status === 'done' ? new Date() : null });

  const get = (url: string) => app.inject({ method: 'GET', url });
  const put = (owner: 'agents' | 'skills', id: string, docs: { repo_id: string; path: string }[]) =>
    app.inject({ method: 'PUT', url: `/${owner}/${id}/context`, payload: { docs } });
  const listing = async (repoId: string) => (await get(`/repos/${repoId}/context`)).json() as ContextListing;
  const preview = (repoId: string, path: string) =>
    get(`/repos/${repoId}/context/file?path=${encodeURIComponent(path)}`);
  const paths = (body: ContextAttachments) => body.entries.map((e) => e.path);
  const stored = async (agentId: string) =>
    (
      await db()
        .select()
        .from(t.agentContextDocs)
        .where(eq(t.agentContextDocs.agentId, agentId))
        .orderBy(asc(t.agentContextDocs.position))
    ).map((r) => r.path);

  // ---- listing --------------------------------------------------------------

  it('lists the documents at HEAD with tokens, links, totals and not-attachable files', async () => {
    const repo = await newRepo({
      '.devdigest/specs/a.md': 'alpha beta gamma',
      'docs/my spec.MD': 'one',
      'bad.md': Buffer.from([0xff, 0xfe]),
      'big.md': 'x'.repeat(256 * 1024 + 1),
      'node_modules/p/r.md': 'no',
      'code.ts': 'no',
    });
    await job(repo.id, 'done');

    const body = await listing(repo.id);

    expect(body).toMatchObject({ state: 'ready', commit_sha: repo.sha, not_listed_count: 0 });
    expect(body.last_synced_at).not.toBeNull();
    expect(body.docs.map((doc) => [doc.path, doc.tokens])).toEqual([
      ['.devdigest/specs/a.md', tokenizer.count('alpha beta gamma')],
      ['docs/my spec.MD', tokenizer.count('one')],
    ]);
    expect(body.docs[1]!.github_url).toBe(
      `https://github.com/acme/${repo.name}/blob/${repo.sha}/docs/my%20spec.MD`,
    );
    expect(body.not_attachable.map((n) => [n.path, n.reason])).toEqual([
      ['bad.md', 'not_text'],
      ['big.md', 'too_large'],
    ]);
    expect(body.totals).toEqual({
      files: 2,
      tokens: body.docs.reduce((sum, doc) => sum + doc.tokens, 0),
    });
  });

  it('reports cloning, and unavailable for a failed job or a missing clone', async () => {
    const repo = await newRepo({ 'a.md': 'a' });
    expect((await listing(repo.id)).last_synced_at).toBeNull();

    await job(repo.id, 'queued');
    expect(await listing(repo.id)).toMatchObject({ state: 'cloning', commit_sha: null, docs: [] });

    await job(repo.id, 'failed');
    expect(await listing(repo.id)).toMatchObject({ state: 'unavailable', docs: [] });

    const gone = await newRepo({ 'a.md': 'a' });
    rmSync(gone.dir, { recursive: true, force: true });
    expect(await listing(gone.id)).toMatchObject({ state: 'unavailable', commit_sha: null });

    // A directory without its own `.git` must not list an enclosing repository.
    const partial = await newRepo({ 'a.md': 'a' });
    rmSync(join(partial.dir, '.git'), { recursive: true, force: true });
    expect(await listing(partial.id)).toMatchObject({ state: 'unavailable', docs: [] });
  });

  it('lists the new HEAD on refresh without fetching', async () => {
    const spies = [vi.spyOn(git, 'sync'), vi.spyOn(git, 'clone'), vi.spyOn(git, 'fetchPullHead')];
    const repo = await newRepo({ 'a.md': 'a' });
    expect((await listing(repo.id)).commit_sha).toBe(repo.sha);

    const next = commit(repo.dir, { 'b.md': 'b' });
    const body = await listing(repo.id);

    expect(body.commit_sha).toBe(next);
    expect(body.docs.map((doc) => doc.path)).toEqual(['a.md', 'b.md']);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    spies.forEach((spy) => spy.mockRestore());
  });

  it('counts the agents that hold a document directly or through a skill, disabled ones included', async () => {
    const repo = await newRepo({ 'a.md': 'a' });
    const direct = await newAgent(workspaceId, { enabled: false });
    const viaSkills = await newAgent();
    const disabled = await newSkill(workspaceId, { enabled: false });
    const second = await newSkill();
    await link(viaSkills.id, disabled.id, 0);
    await link(viaSkills.id, second.id, 1);
    await link(direct.id, second.id, 0);
    await put('agents', direct.id, [{ repo_id: repo.id, path: 'a.md' }]);
    await put('skills', disabled.id, [{ repo_id: repo.id, path: 'a.md' }]);
    await put('skills', second.id, [{ repo_id: repo.id, path: 'a.md' }]);

    const [doc] = (await listing(repo.id)).docs;

    expect(doc!.used_by.agents.map((a) => a.id).sort()).toEqual([direct.id, viaSkills.id].sort());
    expect(doc!.used_by.skills.map((s) => s.id).sort()).toEqual([disabled.id, second.id].sort());
  });

  // ---- preview --------------------------------------------------------------

  it('previews a listed document and reads nothing for any other path', async () => {
    const repo = await newRepo({ 'docs/a.md': '# A\n', 'vendor/v.md': 'v', 'secret.env': 's' });
    symlinkSync('docs/a.md', join(repo.dir, 'link.md'));
    const sha = commit(repo.dir, {});

    const ok = await preview(repo.id, 'docs/a.md');
    expect(ok.json()).toEqual({
      path: 'docs/a.md',
      commit_sha: sha,
      body: '# A\n',
      tokens: tokenizer.count('# A\n'),
      github_url: `https://github.com/acme/${repo.name}/blob/${sha}/docs/a.md`,
    });

    const read = vi.spyOn(git, 'readFileAt');
    for (const path of ['../x.md', '/etc/passwd', 'link.md', 'vendor/v.md', 'secret.env', 'docs/../docs/a.md', 'no.md']) {
      expect((await preview(repo.id, path)).statusCode, path).toBe(404);
    }
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();

    expect((await get(`/repos/${repo.id}/context/file`)).statusCode).toBe(422);
    expect((await preview(repo.id, 'x'.repeat(4097))).statusCode).toBe(422);
  });

  // ---- tenancy --------------------------------------------------------------

  it('answers 404 outside the workspace on every surface and writes nothing', async () => {
    const mine = await newRepo({ 'a.md': 'a' });
    const theirs = await newRepo({ 'a.md': 'a' }, foreignWs);
    const theirAgent = await newAgent(foreignWs);
    const theirSkill = await newSkill(foreignWs);
    const myAgent = await newAgent();
    const mySkill = await newSkill();
    const doc = [{ repo_id: mine.id, path: 'a.md' }];
    const read = vi.spyOn(git, 'listFilesAt');

    expect((await get(`/repos/${theirs.id}/context`)).statusCode).toBe(404);
    expect((await preview(theirs.id, 'a.md')).statusCode).toBe(404);
    expect((await get(`/repos/${MISSING}/context`)).statusCode).toBe(404);
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();

    for (const [owner, id] of [['agents', theirAgent.id], ['skills', theirSkill.id], ['agents', MISSING]] as const) {
      expect((await get(`/${owner}/${id}/context`)).statusCode).toBe(404);
      expect((await put(owner, id, doc)).statusCode).toBe(404);
      expect((await put(owner, id, [])).statusCode).toBe(404);
    }
    for (const [owner, id] of [['agents', myAgent.id], ['skills', mySkill.id]] as const) {
      expect((await put(owner, id, [...doc, { repo_id: theirs.id, path: 'a.md' }])).statusCode).toBe(404);
    }
    expect(await stored(myAgent.id)).toEqual([]);
    const written = await db()
      .select()
      .from(t.skillContextDocs)
      .where(eq(t.skillContextDocs.skillId, mySkill.id));
    expect(written).toEqual([]);
  });

  // ---- saving ---------------------------------------------------------------

  it('rejects bad input with 422 before the handler', async () => {
    const repo = await newRepo({});
    const many = Array.from({ length: 21 }, (_, i) => ({ repo_id: repo.id, path: `${i}.md` }));
    // A nonexistent owner would be 404 if the handler ran.
    expect((await put('agents', MISSING, many)).statusCode).toBe(422);
    expect((await put('skills', MISSING, [many[0]!, many[0]!])).statusCode).toBe(422);
    expect((await put('agents', MISSING, [{ repo_id: 'x', path: 'a.md' }])).statusCode).toBe(422);
    expect((await put('agents', 'not-a-uuid', [])).statusCode).toBe(422);
  });

  it('checks only newly added paths, keeps a stale one and marks it missing', async () => {
    const repo = await newRepo({ 'a.md': 'a', 'b.md': 'bb', 'bad.md': Buffer.from([0xff]) });
    const agent = await newAgent();
    const doc = (path: string) => ({ repo_id: repo.id, path });

    const absent = await put('agents', agent.id, [doc('a.md'), doc('nope.md')]);
    expect(absent.statusCode).toBe(422);
    expect(absent.json().error.code).toBe('path_not_found');
    expect((await put('agents', agent.id, [doc('bad.md')])).json().error.code).toBe('not_attachable');
    expect(await stored(agent.id)).toEqual([]);

    expect((await put('agents', agent.id, [doc('a.md'), doc('b.md')])).statusCode).toBe(200);
    run(repo.dir, 'rm', '-q', 'a.md');
    const sha = commit(repo.dir, {});

    const reordered = await put('agents', agent.id, [doc('b.md'), doc('a.md')]);
    expect(reordered.statusCode).toBe(200);
    const body = reordered.json() as ContextAttachments;
    expect(body.entries).toEqual([
      { repo_id: repo.id, path: 'b.md', position: 0, present: true, tokens: tokenizer.count('bb') },
      { repo_id: repo.id, path: 'a.md', position: 1, present: false, tokens: null },
    ]);
    expect(body.repos.find((r) => r.repo_id === repo.id)).toEqual({
      repo_id: repo.id,
      full_name: `acme/${repo.name}`,
      state: 'ready',
      commit_sha: sha,
    });
    expect(body.budget).toEqual({ total_tokens: 8000, per_document_tokens: 4000 });
  });

  it('reads git before the save transaction, and inside it only for an entry removed meanwhile', async () => {
    const repo = await newRepo({ 'a.md': 'a', 'b.md': 'b' });
    const agent = await newAgent();
    const doc = (path: string) => ({ repo_id: repo.id, path });
    await put('agents', agent.id, [doc('a.md')]);

    // Which git reads ran while the save's transaction was open.
    let inTransaction = false;
    let beforeTransaction: (() => Promise<unknown>) | undefined;
    const inside: string[] = [];
    let outside = 0;
    const record = (name: string) => (inTransaction ? inside.push(name) : outside++);
    const originals = {
      currentHead: git.currentHead.bind(git),
      listFilesAt: git.listFilesAt.bind(git),
      readFileAt: git.readFileAt.bind(git),
    };
    const spies = [
      vi.spyOn(git, 'currentHead').mockImplementation((...args) => {
        record('currentHead');
        return originals.currentHead(...args);
      }),
      vi.spyOn(git, 'listFilesAt').mockImplementation((...args) => {
        record('listFilesAt');
        return originals.listFilesAt(...args);
      }),
      vi.spyOn(git, 'readFileAt').mockImplementation((...args) => {
        record('readFileAt');
        return originals.readFileAt(...args);
      }),
    ];
    const transaction = db().transaction.bind(db());
    const tx = vi.spyOn(db(), 'transaction').mockImplementation(async (fn, config) => {
      await beforeTransaction?.();
      return transaction(async (inner) => {
        inTransaction = true;
        try {
          return await fn(inner);
        } finally {
          inTransaction = false;
        }
      }, config);
    });
    try {
      expect((await put('agents', agent.id, [doc('a.md'), doc('b.md')])).statusCode).toBe(200);
      expect(tx).toHaveBeenCalledTimes(1);
      expect(outside).toBeGreaterThan(0);
      expect(inside).toEqual([]);

      // Another save drops `a.md` between the check and the lock: now it is new, and checked.
      run(repo.dir, 'rm', '-q', 'a.md');
      commit(repo.dir, {});
      beforeTransaction = () => db().delete(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, agent.id));
      const res = await put('agents', agent.id, [doc('a.md'), doc('b.md')]);
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('path_not_found');
      expect(inside).toContain('listFilesAt');
      expect(await stored(agent.id)).toEqual([]);
    } finally {
      tx.mockRestore();
      spies.forEach((spy) => spy.mockRestore());
    }
  });

  it('returns the documents an agent inherits from enabled skills, without repeats', async () => {
    const repo = await newRepo({ 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' });
    const agent = await newAgent();
    const off = await newSkill(workspaceId, { enabled: false });
    const first = await newSkill();
    const second = await newSkill();
    await link(agent.id, off.id, 0);
    await link(agent.id, first.id, 1);
    await link(agent.id, second.id, 2);
    const doc = (path: string) => ({ repo_id: repo.id, path });
    await put('skills', off.id, [doc('c.md')]);
    await put('skills', first.id, [doc('b.md'), doc('a.md')]);
    await put('skills', second.id, [doc('b.md')]);
    await put('agents', agent.id, [doc('a.md')]);

    const body = (await get(`/agents/${agent.id}/context`)).json() as ContextAttachments;

    expect(paths(body)).toEqual(['a.md']);
    expect(body.inherited).toEqual([
      { repo_id: repo.id, path: 'b.md', skill_id: first.id, skill_name: first.name, present: true, tokens: 1 },
    ]);
    const skillRead = (await get(`/skills/${first.id}/context`)).json() as ContextAttachments;
    expect(skillRead.inherited).toEqual([]);
  });

  it('keeps the old list when the write fails', async () => {
    const repo = await newRepo({ 'a.md': 'a', 'b.md': 'b', 'boom.md': 'x' });
    const agent = await newAgent();
    const doc = (path: string) => ({ repo_id: repo.id, path });
    await put('agents', agent.id, [doc('a.md')]);
    await db().execute(sql`
      create function fail_boom() returns trigger language plpgsql as
      $$ begin if new.path = 'boom.md' then raise exception 'boom'; end if; return new; end $$`);
    await db().execute(sql`
      create trigger fail_boom before insert on agent_context_docs
      for each row execute function fail_boom()`);

    const res = await put('agents', agent.id, [doc('b.md'), doc('boom.md')]);

    await db().execute(sql`drop trigger fail_boom on agent_context_docs`);
    expect(res.statusCode).toBe(500);
    expect(await stored(agent.id)).toEqual(['a.md']);
  });

  it('leaves exactly one submitted list after overlapping saves', async () => {
    const repo = await newRepo({ 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' });
    const agent = await newAgent();
    const skill = await newSkill();
    const doc = (path: string) => ({ repo_id: repo.id, path });
    for (const [owner, id] of [['agents', agent.id], ['skills', skill.id]] as const) {
      for (let i = 0; i < 5; i++) {
        const lists = [[doc('a.md'), doc('b.md')], [doc('c.md'), doc('a.md')]];
        const results = await Promise.all(lists.map((list) => put(owner, id, list)));
        expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
        const saved = paths((await get(`/${owner}/${id}/context`)).json() as ContextAttachments);
        expect(lists.map((list) => list.map((x) => x.path))).toContainEqual(saved);
        await put(owner, id, []);
      }
    }
  });

  it('creates no version on save, and restoring a skill version keeps its attachments', async () => {
    const repo = await newRepo({ 'a.md': 'a' });
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: `v-${seq++}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    const skill = (
      await app.inject({
        method: 'POST',
        url: '/skills',
        payload: { name: `v-skill-${seq++}`, type: 'custom', body: 'one' },
      })
    ).json();
    await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: 'two' } });
    const versions = async () => ({
      agent: (await get(`/agents/${agent.id}`)).json().version,
      agentRows: (await get(`/agents/${agent.id}/versions`)).json().length,
      skill: (await get(`/skills/${skill.id}`)).json().version,
      skillRows: (await get(`/skills/${skill.id}/versions`)).json().length,
    });
    const before = await versions();

    const doc = [{ repo_id: repo.id, path: 'a.md' }];
    expect((await put('agents', agent.id, doc)).statusCode).toBe(200);
    expect((await put('skills', skill.id, doc)).statusCode).toBe(200);
    expect(await versions()).toEqual(before);

    const restored = await app.inject({ method: 'POST', url: `/skills/${skill.id}/versions/1/restore` });
    expect(restored.statusCode).toBe(200);
    expect(paths((await get(`/skills/${skill.id}/context`)).json() as ContextAttachments)).toEqual(['a.md']);
  });

  it('deletes attachments with their agent, skill or repository', async () => {
    const repo = await newRepo({ 'a.md': 'a' });
    const doc = [{ repo_id: repo.id, path: 'a.md' }];
    const [agent, keeper] = [await newAgent(), await newAgent()];
    const [skill, keptSkill] = [await newSkill(), await newSkill()];
    for (const a of [agent, keeper]) await put('agents', a.id, doc);
    for (const s of [skill, keptSkill]) await put('skills', s.id, doc);
    const skillRows = (skillId: string) =>
      db()
        .select()
        .from(t.skillContextDocs)
        .where(and(eq(t.skillContextDocs.skillId, skillId), eq(t.skillContextDocs.repoId, repo.id)));

    expect((await app.inject({ method: 'DELETE', url: `/agents/${agent.id}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` })).statusCode).toBe(200);
    expect(await stored(agent.id)).toEqual([]);
    expect(await skillRows(skill.id)).toEqual([]);
    expect(await stored(keeper.id)).toEqual(['a.md']);

    expect((await app.inject({ method: 'DELETE', url: `/repos/${repo.id}` })).statusCode).toBe(200);
    expect(await stored(keeper.id)).toEqual([]);
    expect(await skillRows(keptSkill.id)).toEqual([]);
  });

  it('registers no route that duplicates an agent, so attachments are never copied', () => {
    expect(app.hasRoute({ method: 'PUT', url: '/agents/:id/context' })).toBe(true);
    expect(app.printRoutes({ commonPrefix: false })).not.toMatch(/duplicate|copy/i);
    for (const url of ['/agents/:id/duplicate', '/agents/:id/copy', '/agents/:id/clone']) {
      expect(app.hasRoute({ method: 'POST', url })).toBe(false);
    }
  });

  // ---- 500 documents and latency (plan R2) ---------------------------------

  const fiveHundredDocs = () =>
    Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [
        `docs/${String(i % 20).padStart(2, '0')}/spec-${String(i).padStart(3, '0')}.md`,
        `# Spec ${i}\n\n${'The system shall record the result of every operation. '.repeat(40)}\n`,
      ]),
    );
  const timedListing = async (repoId: string) => {
    const start = performance.now();
    const body = await listing(repoId);
    return { ms: Math.round(performance.now() - start), body };
  };

  it('lists 500 documents, warm from the token cache, and saves one past the cap', async () => {
    const repo = await newRepo(fiveHundredDocs());

    const cold = await timedListing(repo.id);
    const warm = await timedListing(repo.id);

    console.info(`[project-context] 500 documents: cold ${cold.ms} ms, warm ${warm.ms} ms`);
    expect(cold.body.totals.files).toBe(500);
    expect(warm.body.totals).toEqual(cold.body.totals);

    // A document past the 500th is not listed, but it exists at `HEAD` and can be attached.
    commit(repo.dir, { 'docs/zz-past-the-cap.md': 'still a document' });
    expect((await listing(repo.id)).docs.map((d) => d.path)).not.toContain('docs/zz-past-the-cap.md');
    const agent = await newAgent();
    const saved = await put('agents', agent.id, [{ repo_id: repo.id, path: 'docs/zz-past-the-cap.md' }]);
    expect(saved.statusCode).toBe(200);
  });

  // The wall-clock bound is a benchmark, not a parallel-suite check: with every
  // `.it.test` file running at once the cold listing took 4065 ms, alone
  // 2223-2331 ms. Run it serially:
  //   DEVDIGEST_LATENCY_BENCH=1 pnpm exec vitest run test/project-context-routes.it.test.ts -t 'within 3 s'
  it.runIf(process.env.DEVDIGEST_LATENCY_BENCH === '1')(
    'lists 500 documents cold within 3 s (serial benchmark)',
    async () => {
      const repo = await newRepo(fiveHundredDocs());

      const cold = await timedListing(repo.id);

      console.info(`[project-context] 500 documents benchmark: cold ${cold.ms} ms`);
      expect(cold.body.totals.files).toBe(500);
      expect(cold.ms).toBeLessThan(3000);
    },
  );

  it('reads an attachment list of an unavailable repository without failing', async () => {
    const repo = await newRepo({ 'a.md': 'a' });
    const agent = await newAgent();
    await put('agents', agent.id, [{ repo_id: repo.id, path: 'a.md' }]);
    renameSync(repo.dir, `${repo.dir}-moved`);

    const body = (await get(`/agents/${agent.id}/context`)).json() as ContextAttachments;

    expect(body.entries).toEqual([{ repo_id: repo.id, path: 'a.md', position: 0, present: false, tokens: null }]);
    expect(body.repos.find((r) => r.repo_id === repo.id)).toMatchObject({ state: 'unavailable', commit_sha: null });
    const newDoc = await put('agents', agent.id, [{ repo_id: repo.id, path: 'b.md' }]);
    expect(newDoc.json().error.code).toBe('clone_unavailable');
  });
});
