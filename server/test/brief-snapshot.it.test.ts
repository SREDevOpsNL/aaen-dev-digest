/**
 * A brief and the PR snapshot (SPEC-07 AC-89 to AC-99): staleness, the one
 * refresh, a head that moves during a generation, late finishes, one captured
 * snapshot and sharing across refreshes. Ordering uses gates, never sleeps.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  PrBriefView,
  type IntentAnalysis,
  type PrBrief,
  type PrBriefAnswer,
  type PrDetail,
  type RepoRef,
  type StructuredRequest,
  type StructuredResult,
} from '@devdigest/shared';
import { INTENT_PROMPT_VERSION } from '@devdigest/reviewer-core';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { Container } from '../src/platform/container.js';
import {
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { saveSyncedPull } from '../src/modules/pulls/repository.js';
import { contextHash, issueHash } from '../src/modules/intent/helpers.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

const limits = vi.hoisted(() => ({ request: 60_000 }));
vi.mock('../src/modules/brief/constants.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/modules/brief/constants.js')>()),
  get BRIEF_TIMEOUT_MS() {
    return limits.request;
  },
}));

/** Counts start stamps: each capture and each refresh takes one. */
const stamps = vi.hoisted(() => ({ count: 0 }));
vi.mock('../src/modules/_shared/start-stamp.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/modules/_shared/start-stamp.js')>();
  return {
    nextStartStamp: (...stored: (Date | null)[]) => {
      stamps.count += 1;
      return real.nextStartStamp(...stored);
    },
  };
});

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const PATCH = '@@ -1,1 +1,2 @@\n a\n+b';
const file = (path: string) => ({ path, additions: 1, deletions: 0, patch: PATCH });
/** The same path and counts at every commit; only the SHA and patch text differ. */
function detailOf(sha: string, over: Partial<PrDetail> = {}): PrDetail {
  return {
    number: 7,
    title: 'Add a limiter',
    author: 'dev',
    branch: 'feat/x',
    base: 'main',
    head_sha: sha,
    additions: 1,
    deletions: 0,
    files_count: 1,
    status: 'open',
    body: 'Limits requests.',
    files: [{ ...file('src/a.ts'), patch: `${PATCH} // ${sha}` }],
    commits: [{ sha, message: 'm', author: 'dev', committed_at: null }],
    ...over,
  };
}

/** A provider whose answers can be held one by one, each with its own summary. */
class GatedLLM extends MockLLMProvider {
  requests: StructuredRequest<unknown>[] = [];
  gates: { reached: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> }[] = [];
  /** How many of the next requests are held. */
  holding = 0;
  error: Error | null = null;

  constructor() {
    super('openai', {});
  }

  hold() {
    const gate = { reached: deferred(), release: deferred() };
    this.gates.push(gate);
    this.holding += 1;
    return gate;
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const n = this.requests.push(req as StructuredRequest<unknown>);
    req.singleRequest?.onHttpRequest?.();
    if (this.holding > 0) {
      const gate = this.gates[this.gates.length - this.holding]!;
      this.holding -= 1;
      gate.reached.resolve();
      await gate.release.promise;
    }
    if (this.error) throw this.error;
    const answer: PrBriefAnswer = { summary: `Answer ${n}.`, risks: [], review_focus: [] };
    return {
      data: req.schema.parse(answer),
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      providerCostUsd: null,
      costUsd: null,
      raw: '',
      attempts: 1,
    };
  }
}

class ScriptedGitHub extends MockGitHubClient {
  detailCalls = 0;
  headCalls = 0;
  head = 'sha-b';
  detail: (() => PrDetail) | null = null;
  /** Holds every detail reply until released. */
  gate: Promise<void> | null = null;
  /** Each head read moves the head on, so the two never agree. */
  unstable = false;
  down = false;

  override async getPullRequest(_repo: RepoRef, _n: number): Promise<PrDetail> {
    this.detailCalls += 1;
    const reply = this.detail ? this.detail() : detailOf(this.head);
    if (this.down) throw new Error('down');
    if (this.gate) await this.gate;
    return reply;
  }
  override async getPullHeadSha(_repo: RepoRef, _n: number): Promise<string> {
    this.headCalls += 1;
    return this.unstable ? `moved-${this.headCalls}` : this.head;
  }
}

const ANALYSIS: IntentAnalysis = {
  claimed_purpose: 'INTENTPURPOSE',
  supported_points: [],
  discrepancies: [],
  in_scope: [],
  out_of_scope: [],
  confidence: 'low',
  unverified_statements: [],
};

let seq = 0;

d('PR Brief and the snapshot (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const apps: { close: () => Promise<unknown> }[] = [];
  afterEach(async () => {
    limits.request = 60_000;
    for (const app of apps.splice(0)) await app.close();
    vi.restoreAllMocks();
  });

  async function start(opts: { llm?: GatedLLM; github?: ScriptedGitHub | null; intel?: RepoIntel } = {}) {
    const llm = opts.llm ?? new GatedLLM();
    const github = opts.github === undefined ? new ScriptedGitHub() : opts.github;
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        secrets: new MockSecretsProvider({}),
        git: new MockGitClient(),
        ...(github ? { github } : {}),
        llm: { openai: llm },
        repoIntel:
          opts.intel ??
          ({ getBlastRadius: async () => ({ changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason: 'no_data' }) } as unknown as RepoIntel),
      },
    });
    apps.push(app);
    const lines: unknown[] = [];
    const push = (record: unknown) => void lines.push(record);
    const recorder = { info: push, warn: push, error: push, debug: push, trace: push, fatal: push, level: 'info', silent: push, child: () => recorder };
    app.addHook('onRequest', async (req) => {
      req.log = recorder as never;
    });
    /** The generation records this app's requests wrote. */
    const records = () =>
      (lines as Record<string, unknown>[]).filter((r) => r?.event === 'pr_brief_generation');
    // `then` sends the request now rather than when the caller awaits it.
    const post = (prId: string) => app.inject({ method: 'POST', url: `/pulls/${prId}/brief` }).then((r) => r);
    const get = async (prId: string) =>
      PrBriefView.parse((await app.inject({ url: `/pulls/${prId}/brief` })).json());
    return { app, llm, github: github!, post, get, records };
  }

  async function makePr(opts: { snapshot?: string | null; head?: string } = {}) {
    const name = `brief-snapshot-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const old = detailOf('sha-a');
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
        title: old.title,
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: opts.head ?? 'sha-a',
        filesHeadSha: opts.snapshot === undefined ? 'sha-a' : opts.snapshot,
        filesCount: 1,
        body: old.body,
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({ prId: pr!.id, ...file('src/a.ts') });
    return { id: pr!.id, repoId: repo!.id, pr: pr! };
  }

  const pull = async (prId: string) =>
    (await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId)))[0]!;
  const patchPr = (prId: string, set: Partial<typeof t.pullRequests.$inferInsert>) =>
    pg.handle.db.update(t.pullRequests).set(set).where(eq(t.pullRequests.id, prId));
  const stored = async (prId: string) =>
    (await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId)))[0]?.json as PrBrief | undefined;
  /** What the list sync or polling writes when it sees a new head. */
  async function syncHead(prId: string, headSha: string) {
    const row = await pull(prId);
    await saveSyncedPull(pg.handle.db, { ...row, id: undefined, headSha });
  }
  async function addFreshIntent(prId: string) {
    const row = await pull(prId);
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
    await pg.handle.db.insert(t.prIntent).values({
      prId,
      intent: 'i',
      status: 'ready',
      analysis: ANALYSIS,
      headSha: row.headSha,
      contextHash: contextHash({ title: row.title, body: row.body, files, linkedIssueNumber: null }),
      issueHash: issueHash(null),
      promptVersion: INTENT_PROMPT_VERSION,
    });
  }

  describe('staleness (AC-89, 90, 91, 93)', () => {
    it('is stale with every reason that applies', async () => {
      const { id } = await makePr();
      const app = await start();
      expect((await app.post(id)).statusCode).toBe(200);
      expect((await app.get(id)).stale_reasons).toEqual([]);

      await syncHead(id, 'sha-b');
      expect(await app.get(id)).toMatchObject({ stale: true, stale_reasons: ['head_changed'], snapshot_sha: 'sha-a' });

      await patchPr(id, { filesHeadSha: 'sha-b', title: 'Renamed' });
      const brief = (await stored(id))!;
      await pg.handle.db
        .update(t.prBrief)
        .set({ json: { ...brief, meta: { ...brief.meta, prompt_version: 0 } } })
        .where(eq(t.prBrief.prId, id));
      expect((await app.get(id)).stale_reasons).toEqual([
        'snapshot_changed',
        'head_changed',
        'prompt_changed',
        'context_changed',
      ]);
      // A stale brief stays readable and nothing was regenerated.
      expect(app.llm.requests).toHaveLength(1);
    });

    it('becomes stale after a commit that keeps the paths and counts (AC-91)', async () => {
      const { id } = await makePr();
      const app = await start();
      await app.post(id);
      await syncHead(id, 'sha-b');
      expect((await app.app.inject({ url: `/pulls/${id}` })).json().head_sha).toBe('sha-b');

      const view = await app.get(id);
      expect(view).toMatchObject({ stale: true, snapshot_sha: 'sha-b' });
      expect(view.stale_reasons).toEqual(['snapshot_changed', 'head_changed']);
    });

    it('says when a fresh intent is available for a brief made without one (AC-93)', async () => {
      const { id } = await makePr();
      const app = await start();
      expect((await app.post(id)).json().intent_available).toBe(false);
      await addFreshIntent(id);
      expect(await app.get(id)).toMatchObject({ intent_available: true, stale: false });
      expect((await app.post(id)).json().intent_available).toBe(false);
      expect((await app.get(id)).intent_available).toBe(false);
    });
  });

  describe('a snapshot that does not agree (AC-94, 95, 96)', () => {
    it.each([
      ['a newer known head', { head: 'sha-b' }],
      ['files of unknown origin', { snapshot: null, head: 'sha-b' }],
    ])('refreshes once and goes on: %s', async (_label, opts) => {
      const { id } = await makePr(opts);
      const app = await start();
      const res = await app.post(id);

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ snapshot_refreshed: true, snapshot_sha: 'sha-b', stale: false });
      expect(res.json().brief.meta.snapshot_sha).toBe('sha-b');
      expect(app.github.detailCalls).toBe(1);
      expect(app.llm.requests).toHaveLength(1);
    });

    it.each([
      ['GitHub is down', (g: ScriptedGitHub) => void (g.down = true)],
      ['the head keeps moving', (g: ScriptedGitHub) => void (g.unstable = true)],
      ['the refresh agrees with an older head', (g: ScriptedGitHub) => void (g.head = 'sha-c')],
    ])('fails without a model request and keeps the brief when %s', async (label, arrange) => {
      const { id } = await makePr();
      const first = await start();
      await first.post(id);
      const before = await stored(id);
      await syncHead(id, 'sha-b');

      const github = new ScriptedGitHub();
      arrange(github);
      // The refresh started after the sync, so its head wins: it then agrees.
      if (label === 'the refresh agrees with an older head') {
        github.detail = () => {
          void syncHead(id, 'sha-d');
          return detailOf('sha-c');
        };
        github.gate = vi.waitFor(async () => expect((await pull(id)).headSha).toBe('sha-d'));
      }
      const app = await start({ github });
      const res = await app.post(id);

      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatchObject({
        code: 'snapshot_not_agreeing',
        message: "The PR's files could not be matched to its latest commit",
        details: { snapshot_refreshed: label === 'the refresh agrees with an older head' },
      });
      expect(app.llm.requests).toEqual([]);
      expect(await stored(id)).toEqual(before);
    });

    it('writes one record for a request that fails before it joins a generation (AC-74)', async () => {
      const { id } = await makePr({ head: 'sha-b' });
      const github = new ScriptedGitHub();
      github.down = true;
      const app = await start({ github });
      expect((await app.post(id)).statusCode).toBe(409);

      expect(app.records()).toEqual([
        expect.objectContaining({
          pr_id: id,
          outcome: 'snapshot_not_agreeing',
          http_requests: 0,
          provider: null,
          model: null,
        }),
      ]);
    });

    it('never asks GitHub when the snapshot agrees, also without a token (AC-96)', async () => {
      const { id } = await makePr();
      const app = await start();
      expect((await app.post(id)).statusCode).toBe(200);
      expect([app.github.detailCalls, app.github.headCalls]).toEqual([0, 0]);

      const offline = await start({ github: null });
      expect((await offline.post(id)).statusCode).toBe(200);
      expect(offline.llm.requests).toHaveLength(1);
    });

    it('reports a timeout, not a disagreement, when the refresh outlasts the deadline', async () => {
      const { id } = await makePr({ head: 'sha-b' });
      const github = new ScriptedGitHub();
      github.gate = new Promise(() => {});
      limits.request = 300;
      const app = await start({ github });
      const res = await app.post(id);

      expect(res.statusCode).toBe(504);
      expect(res.json().error).toMatchObject({ code: 'timeout', details: { snapshot_refreshed: false } });
      expect(app.llm.requests).toEqual([]);
      expect((await pull(id)).filesHeadSha).toBe('sha-a');
    });

    it('says the snapshot was refreshed when the generation then fails or times out (AC-108)', async () => {
      const failing = await makePr({ head: 'sha-b' });
      const llm = new GatedLLM();
      llm.error = new Error('no');
      const app = await start({ llm });
      expect((await app.post(failing.id)).json().error).toMatchObject({
        code: 'provider_error',
        details: { snapshot_refreshed: true },
      });

      const slow = await makePr({ head: 'sha-b' });
      const stuck = new GatedLLM();
      stuck.hold();
      limits.request = 500;
      const other = await start({ llm: stuck });
      expect((await other.post(slow.id)).json().error).toMatchObject({
        code: 'timeout',
        details: { snapshot_refreshed: true },
      });
    });
  });

  describe('a generation the PR moves under (AC-97, 98, 99)', () => {
    it('saves under its starting SHA when the known head moved, and shows as stale (AC-97)', async () => {
      const { id } = await makePr();
      const app = await start();
      const gate = app.llm.hold();
      const pending = app.post(id);
      await gate.reached.promise;
      await syncHead(id, 'sha-b');
      gate.release.resolve();
      const res = await pending;

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ stale: true, stale_reasons: ['head_changed'] });
      expect((await stored(id))!.meta.snapshot_sha).toBe('sha-a');
    });

    it('never replaces a brief that started later, on a newer revision (AC-98)', async () => {
      const { id } = await makePr();
      const app = await start();
      const gate = app.llm.hold();
      const late = app.post(id);
      await gate.reached.promise;
      await syncHead(id, 'sha-b');
      // The newer request refreshes and starts its own generation.
      expect((await app.post(id)).json().brief.summary).toBe('Answer 2.');
      expect(app.llm.requests).toHaveLength(2);
      gate.release.resolve();
      const res = await late;

      expect(res.statusCode).toBe(200);
      expect(res.json().brief.summary).toBe('Answer 2.');
      expect((await stored(id))!.meta.snapshot_sha).toBe('sha-b');
    });

    it('never replaces a brief that started later, within one revision (AC-98)', async () => {
      const { id } = await makePr();
      const app = await start();
      const gate = app.llm.hold();
      const late = app.post(id);
      await gate.reached.promise;
      // Another title is another fingerprint, so this request does not join.
      await patchPr(id, { title: 'Renamed' });
      expect((await app.post(id)).json().brief.summary).toBe('Answer 2.');
      gate.release.resolve();

      expect((await late).json().brief.summary).toBe('Answer 2.');
      expect((await stored(id))!.summary).toBe('Answer 2.');
    });

    it('keeps the current snapshot\u2019s brief when an older generation holds the later stamp (AC-98)', async () => {
      const { id } = await makePr();
      const app = await start();
      const gate = app.llm.hold();
      const late = app.post(id);
      await gate.reached.promise;
      await syncHead(id, 'sha-b');
      expect((await app.post(id)).json().brief.summary).toBe('Answer 2.');
      // As if the older one had read its snapshot first and taken its stamp last.
      const brief = (await stored(id))!;
      await pg.handle.db
        .update(t.prBrief)
        .set({ json: { ...brief, meta: { ...brief.meta, started_at: '2000-01-01T00:00:00.000Z' } } })
        .where(eq(t.prBrief.prId, id));
      gate.release.resolve();

      expect((await late).json().brief.summary).toBe('Answer 2.');
      expect((await stored(id))!.meta.snapshot_sha).toBe('sha-b');
    });

    it('stores a late brief over an older one when the newer snapshot has none (AC-97)', async () => {
      const { id } = await makePr();
      const app = await start();
      await app.post(id);
      const gate = app.llm.hold();
      const pending = app.post(id);
      await gate.reached.promise;
      await syncHead(id, 'sha-b');
      await patchPr(id, { filesHeadSha: 'sha-b' });
      gate.release.resolve();

      expect((await pending).json()).toMatchObject({ stale: true, brief: { summary: 'Answer 2.' } });
      expect((await stored(id))!.meta.snapshot_sha).toBe('sha-a');
    });

    it('keeps the stored brief when the PR returns to its snapshot during a generation (AC-97)', async () => {
      const { id } = await makePr();
      // A brief for S1, then the PR moves to S2.
      await (await start()).post(id);
      const before = (await stored(id))!;
      await syncHead(id, 'sha-b');

      const app = await start();
      const gate = app.llm.hold();
      const pending = app.post(id);
      await gate.reached.promise;
      expect((await pull(id)).filesHeadSha).toBe('sha-b');
      // Back to S1, with files that belong to it.
      await syncHead(id, 'sha-a');
      await patchPr(id, { filesHeadSha: 'sha-a' });
      gate.release.resolve();
      const res = await pending;

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ stale: false, stale_reasons: [], brief: before });
      expect(await stored(id)).toEqual(before);
      expect(app.records()).toEqual([expect.objectContaining({ http_requests: 1, outcome: 'superseded' })]);
    });

    it('beats an older brief stamped ahead of this process clock', async () => {
      const { id } = await makePr();
      const app = await start();
      await app.post(id);
      const brief = (await stored(id))!;
      const ahead = new Date(Date.now() + 3_600_000).toISOString();
      await pg.handle.db
        .update(t.prBrief)
        .set({ json: { ...brief, meta: { ...brief.meta, started_at: ahead } } })
        .where(eq(t.prBrief.prId, id));
      expect((await app.post(id)).json().brief.summary).toBe('Answer 2.');
      expect((await stored(id))!.meta.started_at > ahead).toBe(true);

      // A stamp that is no date is ignored, not fed to the process clock.
      await pg.handle.db
        .update(t.prBrief)
        .set({ json: { ...brief, meta: { ...brief.meta, started_at: 'not a date' } } })
        .where(eq(t.prBrief.prId, id));
      expect((await app.post(id)).json().brief.summary).toBe('Answer 3.');
      expect(Number.isFinite(Date.parse((await stored(id))!.meta.started_at))).toBe(true);
    });

    it.each([
      ['gone', null],
      ['of another commit', 'sha-other'],
    ])('keeps the old brief when the snapshot is %s under an unmoved head (AC-99)', async (_label, filesHeadSha) => {
      const { id } = await makePr();
      const app = await start();
      await app.post(id);
      const before = await stored(id);
      const gate = app.llm.hold();
      const pending = app.post(id);
      await gate.reached.promise;
      await patchPr(id, { filesHeadSha });
      gate.release.resolve();
      const res = await pending;

      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatchObject({
        code: 'freshness_not_confirmed',
        details: { snapshot_refreshed: false },
      });
      expect(await stored(id)).toEqual(before);
    });
  });

  it('judges blast, intent and the fingerprint against one captured snapshot', async () => {
    const { id } = await makePr();
    await addFreshIntent(id);
    const asked: string[][] = [];
    const app = await start({
      intel: {
        getBlastRadius: async (_repo: string, paths: string[]) => {
          asked.push(paths);
          return { changedSymbols: [], callers: [], impactedEndpoints: [] };
        },
      } as unknown as RepoIntel,
    });
    // A refresh lands after the capture and before the inputs are gathered.
    const llm = Container.prototype.llm;
    vi.spyOn(Container.prototype, 'llm').mockImplementationOnce(async function (this: Container, providerId) {
      await pg.handle.db.delete(t.prFiles).where(eq(t.prFiles.prId, id));
      await pg.handle.db.insert(t.prFiles).values({ prId: id, ...file('src/new.ts') });
      await patchPr(id, { title: 'Renamed', headSha: 'sha-b', filesHeadSha: 'sha-b', filesCount: 1 });
      return llm.call(this, providerId);
    });
    const res = await app.post(id);

    expect(res.statusCode).toBe(200);
    expect(asked).toEqual([['src/a.ts']]);
    const request = app.llm.requests[0]!.messages.map((m) => m.content).join('\n');
    expect(request).toContain('INTENTPURPOSE');
    expect(request).toContain('src/a.ts');
    expect(request).not.toContain('src/new.ts');
    expect(res.json().brief.meta.inputs.intent.status).toBe('used');
    expect(res.json().stale_reasons).toEqual(['snapshot_changed', 'head_changed', 'context_changed']);
  });

  describe('sharing across refreshes (AC-9, 94)', () => {
    it('makes one provider request for two requests that both refresh to one commit', async () => {
      const { id } = await makePr({ head: 'sha-b' });
      const github = new ScriptedGitHub();
      const replies = deferred();
      github.gate = replies.promise;
      const app = await start({ github });
      const gate = app.llm.hold();
      const before = stamps.count;

      const first = app.post(id);
      const second = app.post(id);
      await vi.waitFor(() => expect(github.detailCalls).toBe(2));
      replies.resolve();
      await gate.reached.promise;
      // Each: a capture, the refresh, a second capture.
      await vi.waitFor(() => expect(stamps.count).toBe(before + 6));
      gate.release.resolve();
      const [a, b] = await Promise.all([first, second]);

      expect(app.llm.requests).toHaveLength(1);
      expect(a.json().snapshot_refreshed).toBe(true);
      expect(b.json().snapshot_refreshed).toBe(true);
    });

    it.each([
      ['success', null, 200],
      ['failure', new Error('no'), 502],
    ])('gives each request its own snapshot_refreshed on %s', async (_label, error, status) => {
      const { id } = await makePr({ head: 'sha-b' });
      const app = await start();
      app.llm.error = error;
      const gate = app.llm.hold();
      const first = app.post(id);
      await gate.reached.promise;
      const before = stamps.count;
      // The snapshot agrees by now: this one only joins.
      const second = app.post(id);
      await vi.waitFor(() => expect(stamps.count).toBe(before + 1));
      gate.release.resolve();
      const [a, b] = await Promise.all([first, second]);

      expect([a.statusCode, b.statusCode]).toEqual([status, status]);
      const flag = (res: typeof a) => res.json().snapshot_refreshed ?? res.json().error.details.snapshot_refreshed;
      expect([flag(a), flag(b)]).toEqual([true, false]);
      expect(app.llm.requests).toHaveLength(1);
    });

    it('lets a joined request give up at its own deadline without stopping the generation', async () => {
      const { id } = await makePr();
      const app = await start();
      const gate = app.llm.hold();
      const first = app.post(id);
      await gate.reached.promise;
      limits.request = 200;
      const second = await app.post(id);

      expect(second.json().error).toMatchObject({ code: 'timeout', details: { snapshot_refreshed: false } });
      expect(app.llm.requests[0]!.signal!.aborted).toBe(false);
      gate.release.resolve();
      expect((await first).statusCode).toBe(200);
      expect(app.llm.requests).toHaveLength(1);
    });
  });
});
