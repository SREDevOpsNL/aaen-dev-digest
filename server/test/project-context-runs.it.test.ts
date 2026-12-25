/**
 * Project context in review runs (SPEC-06 AC-40, 42, 48, 50, 52, 55, 56, 58)
 * over a real Postgres and real temporary clones, with a fake provider.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { RepoRef, Review, RunTrace, StructuredRequest, StructuredResult, UnifiedDiff } from '@devdigest/shared';
import { wrapUntrusted } from '@devdigest/reviewer-core';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns, waitForRunTrace } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { loadProjectContext } from '../src/modules/project-context/loader.js';
import { ReviewService } from '../src/modules/reviews/service.js';
import * as t from '../src/db/schema.js';

vi.mock('../src/modules/project-context/loader.js', async (original) => {
  const actual = await original<typeof import('../src/modules/project-context/loader.js')>();
  return { ...actual, loadProjectContext: vi.fn(actual.loadProjectContext) };
});

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) console.warn('[project-context-runs] Docker not available — skipping integration tests.');

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** A real clone reader without a diff (the review uses the stored patches), with a pin hook. */
class TestGit extends SimpleGitClient {
  afterHead?: () => void;

  override async diff(): Promise<UnifiedDiff> {
    return { raw: '', files: [] };
  }
  override async currentHead(repo: RepoRef): Promise<string> {
    const sha = await super.currentHead(repo);
    const hook = this.afterHead;
    this.afterHead = undefined;
    hook?.();
    return sha;
  }
}

class ReviewLLM extends MockLLMProvider {
  prompts: string[] = [];
  fail = false;
  gate?: Promise<void>;
  onReview?: () => void;

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    // Intent pre-work: the Review fixture fails its schema, so runs have no intent.
    if (req.schemaName !== 'Review') return super.completeStructured(req);
    this.prompts.push(req.messages.map((m) => m.content).join('\n'));
    this.onReview?.();
    await this.gate;
    if (this.fail) throw new Error('provider exploded');
    return super.completeStructured(req);
  }
}

d('project context in review runs (Testcontainers pg, temporary clones)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  let cloneDir: string;
  let git: TestGit;
  let llm: ReviewLLM;
  let seq = 0;
  const db = () => pg.handle.db;

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces);
    workspaceId = ws!.id;
    cloneDir = mkdtempSync(join(tmpdir(), 'context-runs-'));
    git = new TestGit(cloneDir);
    llm = new ReviewLLM('openai', { structured: REVIEW });
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: db(),
      overrides: { git, github: new MockGitHubClient(), llm: { openai: llm } },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (cloneDir) rmSync(cloneDir, { recursive: true, force: true });
  });

  function run(dir: string, ...args: string[]): string {
    return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
      cwd: dir,
      encoding: 'utf8',
    }).trim();
  }

  function commit(dir: string, files: Record<string, string>): string {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), body);
    }
    run(dir, 'add', '-A');
    run(dir, 'commit', '-q', '--allow-empty', '-m', 'c');
    return run(dir, 'rev-parse', 'HEAD');
  }

  /** A repo with a PR over three files; `files: null` leaves it without a clone. */
  async function newPr(files: Record<string, string> | null) {
    const name = `runs-${seq++}`;
    const dir = join(cloneDir, 'acme', name);
    let sha = '';
    if (files) {
      mkdirSync(dir, { recursive: true });
      run(dir, 'init', '-q');
      sha = commit(dir, files);
    }
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 1, title: 'Change', author: 'dev',
        branch: 'feat', base: 'main', headSha: 'head-sha-1',
      })
      .returning();
    await db()
      .insert(t.prFiles)
      .values(['a.ts', 'b.ts', 'c.ts'].map((path) => ({ prId: pr!.id, path, additions: 1, patch: '@@ -1,1 +1,2 @@\n x\n+y' })));
    return { repoId: repo!.id, prId: pr!.id, dir, sha };
  }

  async function newAgent(over: Partial<typeof t.agents.$inferInsert> = {}) {
    const [agent] = await db()
      .insert(t.agents)
      .values({
        workspaceId, name: `agent-${seq++}`, provider: 'openai', model: 'gpt-4.1', systemPrompt: 's',
        repoIntel: false, ...over,
      })
      .returning();
    return agent!;
  }

  async function newSkill(enabled: boolean) {
    const [skill] = await db()
      .insert(t.skills)
      .values({ workspaceId, name: `skill-${seq++}`, description: '', type: 'custom', source: 'manual', body: 'b', enabled })
      .returning();
    return skill!;
  }

  const attach = (agentId: string, repoId: string, paths: string[]) =>
    db()
      .insert(t.agentContextDocs)
      .values(paths.map((path, position) => ({ workspaceId, agentId, repoId, path, position })));

  async function start(prId: string, agentId: string) {
    const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { agentId } });
    expect(res.statusCode).toBe(200);
    return res.json().runs[0].run_id as string;
  }

  async function finished(prId: string, runId: string) {
    await waitForPrRuns(db(), prId);
    await waitForRunTrace(db(), runId);
    const trace = (await app.inject({ url: `/runs/${runId}/trace` })).json() as RunTrace;
    const [row] = await db().select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    return { trace, status: row!.status };
  }

  const review = async (prId: string, agentId: string) => finished(prId, await start(prId, agentId));

  it('reads the pinned commit even if the clone moves on, and records what it sent', async () => {
    const body = '# Rules\nPINNED-SENTINEL\n';
    const pr = await newPr({ 'docs/rules.md': body });
    const agent = await newAgent();
    await attach(agent.id, pr.repoId, ['docs/rules.md']);
    git.afterHead = () => {
      commit(pr.dir, { 'docs/rules.md': 'NEWER TEXT\n' });
    };
    llm.prompts = [];

    const { trace, status } = await review(pr.prId, agent.id);

    expect(status).toBe('done');
    expect(llm.prompts).toHaveLength(1);
    expect(llm.prompts[0]).toContain('PINNED-SENTINEL');
    expect(llm.prompts[0]).not.toContain('NEWER TEXT');
    expect(trace.specs_read).toEqual(['docs/rules.md']);
    expect(trace.prompt_assembly.specs).toBe(wrapUntrusted('spec-0', body));
    expect(trace.project_context).toMatchObject({
      budget_tokens: 8000,
      document_budget_tokens: 4000,
      skipped_tokens: 0,
      model_calls: 1,
      docs: [
        {
          repo_id: pr.repoId,
          path: 'docs/rules.md',
          commit_sha: pr.sha,
          content_sha256: sha256(body),
          source: 'agent',
          status: 'included',
        },
      ],
    });
    expect(trace.project_context!.included_tokens).toBe(trace.project_context!.docs[0]!.tokens);
  });

  it('gives every map call the set, loaded with the configured budgets', async () => {
    const pr = await newPr({ 'a.md': 'first', 'b.md': 'second', 'huge.md': 'word '.repeat(5000) });
    const agent = await newAgent({ strategy: 'map-reduce' });
    await attach(agent.id, pr.repoId, ['huge.md', 'a.md', 'gone.md', 'b.md']);
    llm.prompts = [];
    vi.mocked(loadProjectContext).mockClear();

    const { trace } = await review(pr.prId, agent.id);

    expect(vi.mocked(loadProjectContext)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(loadProjectContext).mock.calls[0]![1]).toMatchObject({
      commitSha: pr.sha,
      budget: app.container.config.projectContext,
    });
    expect(llm.prompts).toHaveLength(3);
    for (const prompt of llm.prompts) {
      expect(prompt).toContain(`${wrapUntrusted('spec-0', 'first')}\n\n${wrapUntrusted('spec-1', 'second')}`);
      expect(prompt).not.toContain('word word');
    }
    expect(trace.project_context!.model_calls).toBe(3);
    expect(trace.project_context!.docs.map((doc) => [doc.path, doc.status, doc.reason])).toEqual([
      ['huge.md', 'skipped', 'over_document_budget'],
      ['a.md', 'included', undefined],
      ['gone.md', 'skipped', 'missing'],
      ['b.md', 'included', undefined],
    ]);
    expect(trace.specs_read).toEqual(['a.md', 'b.md']);
  });

  it('omits a disabled skill, and still gives a disabled agent its own documents', async () => {
    const pr = await newPr({ 'own.md': 'OWN', 'on.md': 'FROM-ENABLED', 'off.md': 'FROM-DISABLED' });
    const agent = await newAgent({ enabled: false });
    const enabled = await newSkill(true);
    const disabled = await newSkill(false);
    await db().insert(t.agentSkills).values([
      { agentId: agent.id, skillId: disabled.id, order: 0 },
      { agentId: agent.id, skillId: enabled.id, order: 1 },
    ]);
    await attach(agent.id, pr.repoId, ['own.md']);
    await db().insert(t.skillContextDocs).values([
      { workspaceId, skillId: enabled.id, repoId: pr.repoId, path: 'on.md', position: 0 },
      { workspaceId, skillId: disabled.id, repoId: pr.repoId, path: 'off.md', position: 0 },
    ]);
    llm.prompts = [];

    const { trace } = await review(pr.prId, agent.id);

    expect(llm.prompts[0]).not.toContain('FROM-DISABLED');
    expect(trace.project_context!.docs.map((doc) => [doc.path, doc.source])).toEqual([
      ['own.md', 'agent'],
      ['on.md', `skill:${enabled.id}`],
    ]);
  });

  it('reviews without context when the clone cannot be read', async () => {
    const pr = await newPr(null);
    const agent = await newAgent();
    await attach(agent.id, pr.repoId, ['a.md', 'b.md']);

    const { trace, status } = await review(pr.prId, agent.id);

    expect(status).toBe('done');
    expect(trace.prompt_assembly.specs ?? null).toBeNull();
    expect(trace.specs_read).toEqual([]);
    expect(trace.project_context!.docs.map((doc) => [doc.path, doc.status, doc.reason, doc.tokens])).toEqual([
      ['a.md', 'skipped', 'unavailable', null],
      ['b.md', 'skipped', 'unavailable', null],
    ]);
    // `HEAD` could not be pinned.
    expect(trace.project_context!.docs.map((doc) => doc.commit_sha)).toEqual([null, null]);
  });

  it('gives no context and no record for a failure that is not about the clone', async () => {
    const pr = await newPr({ 'a.md': 'alpha' });
    const agent = await newAgent();
    await attach(agent.id, pr.repoId, ['a.md']);
    vi.mocked(loadProjectContext).mockRejectedValueOnce(new TypeError('a bug, not the clone'));

    const { trace, status } = await review(pr.prId, agent.id);

    expect(status).toBe('done');
    expect(trace.project_context ?? null).toBeNull();
    expect(trace.specs_read).toEqual([]);
    expect(trace.log.map((l) => l.msg)).toContain('project context: skipped — TypeError');
  });

  it('logs paths and hashes, never a body', async () => {
    const body = 'LOG-LEAK-SENTINEL';
    const pr = await newPr({ 'a.md': body });
    const agent = await newAgent();
    await attach(agent.id, pr.repoId, ['a.md']);
    const lines: string[] = [];
    const log = (obj: unknown, msg?: string) => lines.push(`${JSON.stringify(obj)} ${msg ?? ''}`);
    const service = new ReviewService(app.container);

    const { runs } = await service.runReview(workspaceId, pr.prId, [agent], {
      info: log, warn: log, error: log, debug: log,
    });
    const { trace } = await finished(pr.prId, runs[0]!.run_id);

    for (const text of [lines.join('\n'), trace.log.map((l) => l.msg).join('\n')]) {
      expect(text).toContain('a.md');
      expect(text).toContain(sha256(body));
      expect(text).not.toContain(body);
    }
  });

  it('keeps the record, and the sent text, when the run fails after loading', async () => {
    const pr = await newPr({ 'a.md': 'alpha', 'b.md': 'beta </untrusted> tail' });
    const agent = await newAgent();
    await attach(agent.id, pr.repoId, ['a.md', 'b.md']);
    // The engine's own rendering of the same documents, from a run that succeeds.
    const succeeded = await review(pr.prId, agent.id);
    expect(succeeded.status).toBe('done');
    llm.fail = true;

    const runId = await start(pr.prId, agent.id);
    // Both runs belong to one PR, so wait for this run's own trace.
    await waitForRunTrace(db(), runId);
    const { trace, status } = await finished(pr.prId, runId);
    llm.fail = false;

    expect(status).toBe('failed');
    expect(trace.project_context).toMatchObject({
      model_calls: 1,
      docs: [{ path: 'a.md', status: 'included' }, { path: 'b.md', status: 'included' }],
    });
    expect(trace.specs_read).toEqual(['a.md', 'b.md']);
    expect(trace.prompt_assembly.specs).toContain('source="spec-1"');
    expect(trace.prompt_assembly.specs).toBe(succeeded.trace.prompt_assembly.specs);
  });

  it('keeps the record when the run is cancelled during the model call', async () => {
    const pr = await newPr({ 'a.md': 'alpha' });
    const agent = await newAgent();
    await attach(agent.id, pr.repoId, ['a.md']);
    let release!: () => void;
    llm.gate = new Promise<void>((resolve) => (release = resolve));
    const called = new Promise<void>((resolve) => (llm.onReview = resolve));

    const runId = await start(pr.prId, agent.id);
    await called;
    await app.inject({ method: 'POST', url: `/runs/${runId}/cancel` });
    release();
    const { trace, status } = await finished(pr.prId, runId);
    llm.gate = undefined;
    llm.onReview = undefined;

    expect(status).toBe('cancelled');
    expect(trace.project_context).toMatchObject({ model_calls: 1, docs: [{ path: 'a.md', status: 'included' }] });
    expect(trace.specs_read).toEqual(['a.md']);
  });

  it('records an empty set for an agent with no attachments, and reads nothing', async () => {
    const pr = await newPr({ 'a.md': 'alpha' });
    const agent = await newAgent();
    const read = vi.spyOn(git, 'listFilesAt');

    const { trace } = await review(pr.prId, agent.id);

    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
    expect(trace.project_context).toMatchObject({ docs: [], included_tokens: 0 });
    expect(trace.prompt_assembly.specs ?? null).toBeNull();
    expect(trace.specs_read).toEqual([]);
  });
});
