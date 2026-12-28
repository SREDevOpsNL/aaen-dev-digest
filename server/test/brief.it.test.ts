/**
 * PR Brief routes (SPEC-07): generating and reading, tenancy, sharing, the
 * model choice, every missing input, the one log record, failures and the
 * deadline. Ordering uses gates and locks held by a second connection, never
 * sleeps.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import postgres from 'postgres';
import {
  InvalidStructuredOutputError,
  PrBrief,
  PrBriefView,
  type GitHubReadOptions,
  type IntentAnalysis,
  type PrBriefAnswer,
  type PrDetail,
  type RepoRef,
  type StructuredRequest,
  type StructuredResult,
} from '@devdigest/shared';
import {
  BriefTooLargeError,
  BRIEF_PROMPT_VERSION,
  INTENT_PROMPT_VERSION,
  ProviderRequestError,
} from '@devdigest/reviewer-core';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import {
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { contextHash, identifyLinkedIssue, issueHash } from '../src/modules/intent/helpers.js';
import type { RepoIntel, BlastResult } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

/** The limits a test may shorten; the real values are asserted below. */
const limits = vi.hoisted(() => ({ request: 60_000, issue: 10_000 }));
vi.mock('../src/modules/brief/constants.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/modules/brief/constants.js')>()),
  get BRIEF_TIMEOUT_MS() {
    return limits.request;
  },
  get BRIEF_ISSUE_TIMEOUT_MS() {
    return limits.issue;
  },
}));

/** Counts start stamps: each capture and refresh takes one, so a test can wait for a join. */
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
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const HEAD = 'head-one';
const PATCH = '@@ -1,2 +1,4 @@ HUNKMARK\n context PATCHMARK\n+first PATCHMARK\n+second\n context';
const ANSWER: PrBriefAnswer = {
  summary: 'Adds a limiter to the public API.',
  risks: [
    { kind: 'security', title: 'Key in config', explanation: 'A key is added.', severity: 'high', file_refs: ['src/a.ts'] },
  ],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'The new entry point' }],
};

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A provider that records requests and can be held, made to fail or given any answer. */
class BriefLLM extends MockLLMProvider {
  requests: StructuredRequest<unknown>[] = [];
  answer: unknown = ANSWER;
  cost: number | null = null;
  error: Error | null = null;
  /** Fail before the request is sent. */
  unsent = false;
  /** Hand the answer back without checking it against the schema. */
  unchecked = false;
  /** Holds every answer until resolved. It ignores the abort signal on purpose. */
  hold: Promise<void> | null = null;
  reached = deferred();

  constructor(id: 'openai' | 'anthropic' = 'openai') {
    super(id, {});
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (req.schemaName === 'Intent') {
      return new MockLLMProvider(this.id, { structured: INTENT_RAW }).completeStructured(req);
    }
    this.requests.push(req as StructuredRequest<unknown>);
    if (this.unsent && this.error) throw this.error;
    req.singleRequest?.onHttpRequest?.();
    this.reached.resolve();
    if (this.hold) await this.hold;
    if (this.error) throw this.error;
    const parsed = this.unchecked
      ? { success: true as const, data: this.answer as T }
      : req.schema.safeParse(this.answer);
    if (!parsed.success) {
      throw new InvalidStructuredOutputError({ tokensIn: 700, tokensOut: 30, providerCostUsd: this.cost });
    }
    return {
      data: parsed.data,
      model: req.model,
      tokensIn: 1_200,
      tokensOut: 90,
      providerCostUsd: this.cost,
      costUsd: 0.5,
      raw: '',
      attempts: 1,
    };
  }

  /** The text of the n-th request. */
  text(n = 0): string {
    return this.requests[n]!.messages.map((m) => m.content).join('\n');
  }
}

const INTENT_RAW = {
  claimed_purpose: 'INTENTPURPOSE',
  supported_points: [{ statement: 'SUPPORTEDPOINT', evidence: [] }],
  discrepancies: [{ kind: 'undeclared_change' as const, statement: 'DISCREPANCY', evidence: [] }],
  in_scope: ['INSCOPE'],
  out_of_scope: ['OUTSCOPE'],
  confidence: 'medium' as const,
};
const ANALYSIS: IntentAnalysis = {
  ...INTENT_RAW,
  unverified_statements: [{ statement: 'UNVERIFIED', origin: 'supported_point', reason: 'no_citation' }],
};

/** A GitHub that records every call; `issue` scripts the linked-issue read. */
class RecordingGitHub extends MockGitHubClient {
  calls: string[] = [];
  issue: (n: number) => Promise<{ title: string; body: string }> = async () => ({
    title: 'ISSUETITLE',
    body: 'ISSUEBODY',
  });
  /** What a refresh reads; null answers with an error. */
  detail: PrDetail | null = null;

  override async getPullRequest(_repo: RepoRef, _n: number): Promise<PrDetail> {
    this.calls.push('getPullRequest');
    if (!this.detail) throw new Error('GitHub is down');
    return this.detail;
  }
  override async getPullHeadSha(_repo: RepoRef, _n: number): Promise<string> {
    this.calls.push('getPullHeadSha');
    return this.detail!.head_sha;
  }
  /** The abort signal each issue read was given. */
  issueSignals: (AbortSignal | undefined)[] = [];

  override async getIssue(_repo: RepoRef, n: number, options?: GitHubReadOptions) {
    this.calls.push(`getIssue:${n}`);
    this.issueSignals.push(options?.signal);
    const issue = await this.issue(n);
    return { number: n, state: 'open', ...issue };
  }
  override async listPullRequests(_repo: RepoRef) {
    this.calls.push('listPullRequests');
    return [];
  }
}

const EMPTY_BLAST: BlastResult = { changedSymbols: [], callers: [], impactedEndpoints: [] };
const repoIntel = (result: () => BlastResult | Promise<BlastResult>) =>
  ({ getBlastRadius: async () => result() }) as unknown as RepoIntel;
const INDEXED: BlastResult = {
  changedSymbols: [{ file: 'src/a.ts', name: 'limiter', kind: 'function', callersTotal: 1, endpoints: [], crons: [] }],
  callers: [{ file: 'src/caller.ts', symbol: 'handler', line: 41, viaSymbol: 'limiter', declFile: 'src/a.ts' }],
  impactedEndpoints: ['GET /ENDPOINT'],
  totals: { symbols: 1, callers: 1, testCallers: 0, callerFiles: 1, endpoints: 1 },
  index: { status: 'full', sha: 'idx', updatedAt: new Date('2026-10-01T00:00:00Z') },
} as unknown as BlastResult;

let seq = 0;

d('PR Brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let side: postgres.Sql;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;
    side = postgres(pg.url, { max: 3 });
  });
  afterAll(async () => {
    await side?.end({ timeout: 5 });
    await pg?.stop();
  });

  const cleanups: (() => Promise<unknown> | void)[] = [];
  afterEach(async () => {
    vi.useRealTimers();
    limits.request = 60_000;
    limits.issue = 10_000;
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    vi.restoreAllMocks();
  });

  interface Setup {
    llm?: BriefLLM;
    anthropic?: BriefLLM;
    github?: RecordingGitHub | null;
    git?: MockGitClient;
    intel?: RepoIntel;
    noKey?: boolean;
    tokenizer?: { count(text: string): number };
  }

  /** An app whose request and app logs are captured, line by line. */
  async function start(opts: Setup = {}) {
    const llm = opts.llm ?? new BriefLLM();
    const github = opts.github === undefined ? new RecordingGitHub() : opts.github;
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        secrets: new MockSecretsProvider({}),
        git: opts.git ?? new MockGitClient(),
        ...(opts.tokenizer ? { tokenizer: opts.tokenizer } : {}),
        ...(github ? { github } : {}),
        llm: {
          ...(opts.noKey ? {} : { openai: llm }),
          ...(opts.anthropic ? { anthropic: opts.anthropic } : {}),
        },
        repoIntel: opts.intel ?? repoIntel(() => ({ ...EMPTY_BLAST, degraded: true, reason: 'no_data' })),
      },
    });
    cleanups.push(() => app.close());

    const lines: unknown[][] = [];
    const push = (...args: unknown[]) => void lines.push(args);
    const recorder = { info: push, warn: push, error: push, debug: push, trace: push, fatal: push, level: 'info', silent: push, child: () => recorder };
    app.addHook('onRequest', async (req) => {
      req.log = recorder as never;
    });
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(app.log, level).mockImplementation(push as never);
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(push);

    const records = (event = 'pr_brief_generation') =>
      lines.map((l) => l[0] as Record<string, unknown>).filter((r) => r?.event === event);
    const get = (prId: string) => app.inject({ url: `/pulls/${prId}/brief` });
    const post = (prId: string) => app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    /** Everything logged, errors included with their messages. */
    const logged = () =>
      JSON.stringify(lines, (_k, v) => (v instanceof Error ? { ...v, message: v.message, stack: v.stack } : v));
    return { app, llm, github: github!, records, get, post, logged };
  }

  interface PrOptions {
    body?: string | null;
    title?: string;
    files?: { path: string; additions: number; deletions: number; patch: string | null }[];
    filesCount?: number;
    snapshot?: string | null;
    workspace?: string;
  }

  async function makePr(opts: PrOptions = {}) {
    const name = `brief-${seq++}`;
    const ws = opts.workspace ?? workspaceId;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const files = opts.files ?? [{ path: 'src/a.ts', additions: 2, deletions: 0, patch: PATCH }];
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 7,
        title: opts.title ?? 'Add a limiter',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: HEAD,
        filesHeadSha: opts.snapshot === undefined ? HEAD : opts.snapshot,
        filesCount: opts.filesCount ?? files.length,
        body: opts.body === undefined ? 'Limits requests.' : opts.body,
      })
      .returning();
    if (files.length) await pg.handle.db.insert(t.prFiles).values(files.map((f) => ({ prId: pr!.id, ...f })));
    return { id: pr!.id, repoId: repo!.id, repo: repo!, pr: pr! };
  }

  async function addIntent(prId: string, over: Partial<typeof t.prIntent.$inferInsert> = {}) {
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
    const [repo] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.id, pr!.repoId));
    const linked = identifyLinkedIssue(pr!.body, { owner: repo!.owner, name: repo!.name });
    await pg.handle.db.insert(t.prIntent).values({
      prId,
      intent: 'i',
      status: 'ready',
      analysis: ANALYSIS,
      headSha: pr!.headSha,
      contextHash: contextHash({
        title: pr!.title,
        body: pr!.body,
        files,
        linkedIssueNumber: linked.status === 'identified' ? linked.number : null,
      }),
      issueHash: issueHash(null),
      promptVersion: INTENT_PROMPT_VERSION,
      ...over,
    });
  }

  const storedBrief = async (prId: string) =>
    (await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId)))[0]?.json as PrBrief | undefined;

  /** A PR with a stored brief, to show that a later failure leaves it alone. */
  async function withStoredBrief(opts: PrOptions = {}) {
    const made = await makePr(opts);
    const first = await start();
    expect((await first.post(made.id)).statusCode).toBe(200);
    return { ...made, stored: (await storedBrief(made.id))! };
  }

  const failure = (res: { statusCode: number; json: () => any }) => ({
    status: res.statusCode,
    code: res.json().error.code as string,
    details: res.json().error.details as Record<string, unknown>,
  });

  it('keeps the real limits of 60 and 10 seconds', async () => {
    const real = await vi.importActual<typeof import('../src/modules/brief/constants.js')>(
      '../src/modules/brief/constants.js',
    );
    expect(real.BRIEF_TIMEOUT_MS).toBe(60_000);
    expect(real.BRIEF_ISSUE_TIMEOUT_MS).toBe(10_000);
  });

  it('generates, stores and reads back a brief with one request and one record (AC-2, 3, 5, 12, 89)', async () => {
    const { id } = await makePr();
    const app = await start();

    const missing = PrBriefView.parse((await app.get(id)).json());
    expect(missing).toEqual({
      state: 'missing',
      brief: null,
      stale: false,
      stale_reasons: [],
      intent_available: false,
      snapshot_sha: HEAD,
      snapshot_refreshed: false,
    });

    const res = await app.post(id);
    expect(res.statusCode).toBe(200);
    const view = PrBriefView.parse(res.json());
    expect(view).toMatchObject({ state: 'ready', stale: false, stale_reasons: [], snapshot_refreshed: false });
    expect(view.brief).toMatchObject({
      summary: ANSWER.summary,
      risks: ANSWER.risks,
      review_focus: ANSWER.review_focus,
      meta: {
        snapshot_sha: HEAD,
        prompt_version: BRIEF_PROMPT_VERSION,
        provider: 'openai',
        model: 'gpt-4.1',
        tokens_in: 1_200,
        tokens_out: 90,
        cost_usd: null,
        demo: false,
        omitted: [],
      },
    });
    expect(view.brief!.meta.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(app.llm.requests).toHaveLength(1);
    expect(app.llm.requests[0]!.singleRequest).toBeDefined();
    expect(app.llm.requests[0]!.model).toBe('gpt-4.1');
    // The agreeing snapshot is never checked against GitHub.
    expect(app.github.calls).toEqual([]);

    expect((await app.get(id)).json()).toEqual(res.json());
    expect(app.llm.requests).toHaveLength(1);

    expect(app.records()).toEqual([
      {
        event: 'pr_brief_generation',
        pr_id: id,
        provider: 'openai',
        model: 'gpt-4.1',
        http_requests: 1,
        tokens_in: 1_200,
        tokens_out: 90,
        cost_usd: null,
        duration_ms: expect.any(Number),
        outcome: 'ok',
      },
    ]);
  });

  it('reads without a model request, a GitHub request or a write (AC-4)', async () => {
    // A stale brief without intent on a disagreeing snapshot: every branch of the read.
    const { id } = await withStoredBrief();
    await addIntent(id);
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'moved' }).where(eq(t.pullRequests.id, id));
    const app = await start();
    await pg.handle.db.execute(
      `create or replace function test_no_write() returns trigger language plpgsql as $$ begin raise exception 'write'; end $$`,
    );
    const tables = ['pull_requests', 'pr_files', 'pr_commits', 'pr_brief', 'pr_intent'];
    for (const table of tables) {
      await side.unsafe(
        `create trigger test_no_write before insert or update or delete on ${table} for each statement execute function test_no_write()`,
      );
    }
    const drop = async () => {
      for (const table of tables) await side.unsafe(`drop trigger if exists test_no_write on ${table}`);
    };
    cleanups.push(drop);

    const view = PrBriefView.parse((await app.get(id)).json());
    expect(view).toMatchObject({ state: 'ready', stale: true, stale_reasons: ['head_changed'] });
    expect(app.llm.requests).toEqual([]);
    expect(app.github.calls).toEqual([]);

    // Positive control: the same doubles and triggers do see a generation.
    app.github.detail = await new MockGitHubClient({ detail: { head_sha: 'moved' } }).getPullRequest(
      { owner: 'a', name: 'b' },
      7,
    );
    expect((await app.post(id)).statusCode).toBe(409);
    expect(app.github.calls).toContain('getPullRequest');
    await drop();
    expect((await app.post(id)).statusCode).toBe(200);
    expect(app.llm.requests).toHaveLength(1);
  });

  it('reads an unreadable stored brief as missing (AC-5)', async () => {
    const { id } = await makePr();
    await pg.handle.db.insert(t.prBrief).values({ prId: id, json: { summary: 'old shape' } });
    const app = await start();
    const res = await app.get(id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ state: 'missing', brief: null });
    expect((await app.post(id)).json()).toMatchObject({ state: 'ready' });
  });

  it('shares one generation between two requests for the same inputs (AC-9)', async () => {
    const { id } = await makePr();
    const app = await start();
    const gate = deferred();
    app.llm.hold = gate.promise;
    const before = stamps.count;

    const first = app.post(id).then((r) => r);
    const second = app.post(id).then((r) => r);
    // Both have captured their snapshot, so both have looked the generation up.
    await vi.waitFor(() => expect(stamps.count).toBe(before + 2));
    await app.llm.reached.promise;
    gate.resolve();
    const [a, b] = await Promise.all([first, second]);

    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(b.json()).toEqual(a.json());
    expect(app.llm.requests).toHaveLength(1);
    expect(app.records()).toHaveLength(1);
    // A later request starts its own.
    expect((await app.post(id)).statusCode).toBe(200);
    expect(app.llm.requests).toHaveLength(2);
  });

  it('answers not-found for a PR of another workspace and does nothing else (AC-10)', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${seq++}` }).returning();
    const { id } = await makePr({ workspace: other!.id, snapshot: null });
    await pg.handle.db.insert(t.prBrief).values({ prId: id, json: { secret: true } });
    const app = await start();

    expect(failure(await app.get(id))).toMatchObject({ status: 404, code: 'not_found' });
    expect(failure(await app.post(id))).toMatchObject({ status: 404, code: 'not_found' });
    expect(app.llm.requests).toEqual([]);
    expect(app.github.calls).toEqual([]);
    expect(app.records()).toEqual([]);
    expect(await storedBrief(id)).toEqual({ secret: true });
  });

  it('uses the provider and model chosen for risk_brief (AC-12)', async () => {
    const { id } = await makePr();
    await pg.handle.db.insert(t.settings).values({
      workspaceId,
      userId: (await pg.handle.db.select().from(t.users))[0]!.id,
      key: 'feature_models',
      value: { risk_brief: { provider: 'anthropic', model: 'claude-test' } },
    });
    cleanups.push(() => pg.handle.db.delete(t.settings).where(eq(t.settings.key, 'feature_models')));
    const anthropic = new BriefLLM('anthropic');
    const app = await start({ anthropic });

    const view = (await app.post(id)).json();
    expect(view.brief.meta).toMatchObject({ provider: 'anthropic', model: 'claude-test' });
    expect(anthropic.requests).toHaveLength(1);
    expect(app.llm.requests).toEqual([]);
  });

  it('names the provider without a key and sends nothing (AC-13, 74)', async () => {
    const { id } = await makePr();
    const app = await start({ noKey: true });
    const res = await app.post(id);
    expect(failure(res)).toEqual({
      status: 422,
      code: 'no_api_key',
      details: { snapshot_refreshed: false, provider: 'openai' },
    });
    expect(res.json().error.message).toBe('No API key is configured for openai');
    expect(app.records()).toEqual([
      expect.objectContaining({ provider: 'openai', model: 'gpt-4.1', http_requests: 0, outcome: 'no_api_key' }),
    ]);
  });

  it('fails without a model request when the snapshot holds no files (AC-14)', async () => {
    const { id } = await makePr({ files: [] });
    const app = await start();
    expect(failure(await app.post(id))).toMatchObject({ status: 409, code: 'files_not_loaded' });
    expect(app.llm.requests).toEqual([]);
    expect(app.records()).toEqual([expect.objectContaining({ http_requests: 0, outcome: 'files_not_loaded' })]);
  });

  it('stores only a provider-reported cost and keeps it out of the PR list (AC-17, 18)', async () => {
    const { id, repoId } = await makePr();
    const llm = new BriefLLM();
    const app = await start({ llm });
    // The mock also reports an estimate of 0.5, which must not be stored.
    expect((await app.post(id)).json().brief.meta.cost_usd).toBeNull();
    llm.cost = 0.0123;
    expect((await app.post(id)).json().brief.meta.cost_usd).toBe(0.0123);

    const [row] = (await app.app.inject({ url: `/repos/${repoId}/pulls` })).json();
    expect(row).toMatchObject({ number: 7, cost_usd: null });
  });

  describe('intent', () => {
    it('sends a fresh intent without its unverified statements (AC-24)', async () => {
      const { id } = await makePr();
      await addIntent(id);
      const app = await start();
      const view = (await app.post(id)).json();

      expect(view.brief.meta.inputs.intent).toEqual({ status: 'used', reason: null });
      for (const part of ['INTENTPURPOSE', 'SUPPORTEDPOINT', 'DISCREPANCY', 'INSCOPE', 'OUTSCOPE', 'medium']) {
        expect(app.llm.text()).toContain(part);
      }
      expect(app.llm.text()).not.toContain('UNVERIFIED');
    });

    it.each([
      ['not_generated', null],
      ['failed', { status: 'failed', analysis: null }],
      ['no_api_key', { status: 'skipped_no_key', analysis: null }],
      ['stale', { headSha: 'an-older-head' }],
    ])('goes on without it and says %s (AC-25)', async (reason, row) => {
      const { id } = await makePr();
      if (row) await addIntent(id, row);
      const app = await start();
      const res = await app.post(id);

      expect(res.statusCode).toBe(200);
      expect(res.json().brief.meta.inputs.intent).toEqual({ status: 'missing', reason });
      expect(app.llm.text()).not.toContain('INTENTPURPOSE');
    });

    it('never derives one; the first-open derivation is logged apart (AC-26, 75)', async () => {
      const { id } = await makePr();
      const app = await start();
      const intentCalls = vi.spyOn(MockLLMProvider.prototype, 'completeStructured');

      expect((await app.post(id)).statusCode).toBe(200);
      expect((await app.get(id)).statusCode).toBe(200);
      expect(intentCalls).not.toHaveBeenCalled();
      expect(await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, id))).toEqual([]);
      expect(app.records('intent_generation')).toEqual([]);

      // Positive control: the same provider does see the first-open request.
      expect((await app.app.inject({ method: 'POST', url: `/pulls/${id}/intent` })).json().state).toBe('ready');
      expect(intentCalls).toHaveBeenCalledTimes(1);
      expect(app.records('intent_generation')).toEqual([
        expect.objectContaining({ pr_id: id, provider: 'openai', outcome: 'ok', tokens_in: 100 }),
      ]);
      // A second open derives nothing and logs nothing; the brief's record is untouched.
      await app.app.inject({ method: 'POST', url: `/pulls/${id}/intent` });
      expect(app.records('intent_generation')).toHaveLength(1);
      expect(app.records()).toEqual([expect.objectContaining({ http_requests: 1, tokens_in: 1_200 })]);
    });
  });

  describe('blast radius', () => {
    it('is sent with callers, endpoints and no repeated cron (AC-27)', async () => {
      const { id } = await makePr();
      const app = await start({ intel: repoIntel(() => INDEXED) });
      const view = (await app.post(id)).json();
      expect(view.brief.meta.inputs.blast).toEqual({ status: 'used', reason: null });
      expect(app.llm.text()).toContain('src/caller.ts:41');
      expect(app.llm.text()).toContain('GET /ENDPOINT');
    });

    it('is marked partial in the request and the brief (AC-28)', async () => {
      const { id } = await makePr();
      const app = await start({
        intel: repoIntel(() => ({ ...INDEXED, degraded: true, reason: 'index_partial' })),
      });
      const view = (await app.post(id)).json();
      expect(view.brief.meta.inputs.blast).toEqual({ status: 'partial', reason: 'index_partial' });
      expect(app.llm.text()).toContain('The index is partial');
      expect(app.llm.text()).toContain('src/caller.ts:41');
    });

    it.each([
      ['flag_off', () => ({ ...EMPTY_BLAST, degraded: true, reason: 'flag_off' as const })],
      ['no_data', () => ({ ...EMPTY_BLAST, degraded: true, reason: 'no_data' as const })],
      ['index_failed', () => ({ ...EMPTY_BLAST, degraded: true, reason: 'index_failed' as const })],
      [
        'error',
        () => {
          throw new Error('index exploded');
        },
      ],
    ])('is missing with the reason %s when unusable (AC-29)', async (reason, result) => {
      const { id } = await makePr();
      const app = await start({ intel: repoIntel(result) });
      const res = await app.post(id);
      expect(res.statusCode).toBe(200);
      expect(res.json().brief.meta.inputs.blast).toEqual({ status: 'missing', reason });
      expect(app.llm.text()).not.toContain('## Blast radius');
    });
  });

  describe('linked issue', () => {
    it('reads the one closed issue once and includes it, storing no issue text (AC-30, 76)', async () => {
      const { id } = await makePr({ body: 'Closes #12' });
      const app = await start();
      const view = (await app.post(id)).json();
      expect(view.brief.meta.inputs.issue).toEqual({ status: 'used', reason: null });
      expect(app.github.calls).toEqual(['getIssue:12']);
      expect(app.llm.text()).toContain('ISSUETITLE');
      expect(app.llm.text()).toContain('ISSUEBODY');
      expect(JSON.stringify(await storedBrief(id))).not.toMatch(/ISSUE(TITLE|BODY)/);
    });

    it('says none when the description closes no issue (AC-32)', async () => {
      const { id } = await makePr({ body: 'See #12' });
      const app = await start();
      expect((await app.post(id)).json().brief.meta.inputs.issue).toEqual({ status: 'none', reason: null });
      expect(app.github.calls).toEqual([]);
    });

    it('goes on and says why when it cannot be used (AC-31)', async () => {
      const several = await start();
      const a = await makePr({ body: 'Closes #1, fixes #2' });
      expect((await several.post(a.id)).json().brief.meta.inputs.issue).toEqual({
        status: 'missing',
        reason: 'several_issues',
      });
      expect(several.github.calls).toEqual([]);

      const github = new RecordingGitHub();
      github.issue = async () => {
        throw new Error('ISSUEERROR');
      };
      const b = await makePr({ body: 'Closes #12' });
      const unreadable = await start({ github });
      expect((await unreadable.post(b.id)).json().brief.meta.inputs.issue).toEqual({
        status: 'missing',
        reason: 'unreadable',
      });

      // No token at all: the container refuses to build a client.
      const offline = await start({ github: null });
      expect((await offline.post(b.id)).json().brief.meta.inputs.issue).toEqual({
        status: 'missing',
        reason: 'no_token',
      });
    });

    it('stops waiting at the issue limit even when the read ignores its signal (AC-31)', async () => {
      limits.issue = 50;
      const github = new RecordingGitHub();
      github.issue = () => new Promise(() => {});
      const { id } = await makePr({ body: 'Closes #12' });
      const app = await start({ github });
      const res = await app.post(id);
      expect(res.statusCode).toBe(200);
      expect(res.json().brief.meta.inputs.issue).toEqual({ status: 'missing', reason: 'timeout' });
    });

    it('aborts the issue read itself at 10 seconds (AC-31, fake clock)', async () => {
      const github = new RecordingGitHub();
      const reached = deferred();
      github.issue = () => {
        reached.resolve();
        return new Promise(() => {});
      };
      const { id } = await makePr({ body: 'Closes #12' });
      const app = await start({ github });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

      const pending = app.post(id).then((r) => r);
      await reached.promise;
      await vi.advanceTimersByTimeAsync(9_999);
      expect(github.issueSignals[0]!.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(github.issueSignals[0]!.aborted).toBe(true);
      const res = await pending;
      vi.useRealTimers();

      expect(res.statusCode).toBe(200);
      expect(res.json().brief.meta.inputs.issue).toEqual({ status: 'missing', reason: 'timeout' });
    });

    it('aborts the issue read at the request deadline, before its own limit (AC-31, 73)', async () => {
      const github = new RecordingGitHub();
      github.issue = () => new Promise(() => {});
      const { id } = await makePr({ body: 'Closes #12' });
      limits.request = 200;
      const app = await start({ github });

      expect(failure(await app.post(id))).toMatchObject({ status: 504, code: 'timeout' });
      expect(github.issueSignals[0]!.aborted).toBe(true);
    });
  });

  describe('documents', () => {
    async function attach(repoId: string) {
      const agent = async (name: string, enabled = true) => {
        const [row] = await pg.handle.db
          .insert(t.agents)
          .values({ workspaceId, name, provider: 'openai', model: 'm', systemPrompt: 'p', enabled })
          .returning();
        cleanups.push(() => pg.handle.db.delete(t.agents).where(eq(t.agents.id, row!.id)));
        return row!.id;
      };
      const zed = await agent('zz-brief');
      const first = await agent('aa-brief');
      const off = await agent('ab-brief', false);
      const [skill] = await pg.handle.db
        .insert(t.skills)
        .values({ workspaceId, name: `skill-${seq++}`, description: 'd', type: 'rubric', source: 'manual', body: 'b' })
        .returning();
      cleanups.push(() => pg.handle.db.delete(t.skills).where(eq(t.skills.id, skill!.id)));
      await pg.handle.db.insert(t.agentSkills).values({ agentId: first, skillId: skill!.id, order: 0 });
      // A linked skill that is switched off: its document is not one to consider (AC-33).
      const [disabled] = await pg.handle.db
        .insert(t.skills)
        .values({ workspaceId, name: `skill-${seq++}`, description: 'd', type: 'rubric', source: 'manual', body: 'b', enabled: false })
        .returning();
      cleanups.push(() => pg.handle.db.delete(t.skills).where(eq(t.skills.id, disabled!.id)));
      await pg.handle.db.insert(t.agentSkills).values({ agentId: first, skillId: disabled!.id, order: 1 });
      await pg.handle.db
        .insert(t.skillContextDocs)
        .values({ workspaceId, repoId, skillId: disabled!.id, path: 'skill-off.md', position: 0 });
      const doc = (agentId: string, path: string, position: number) => ({ workspaceId, repoId, agentId, path, position });
      await pg.handle.db
        .insert(t.agentContextDocs)
        .values([doc(zed, 'z.md', 0), doc(zed, 'shared.md', 1), doc(first, 'shared.md', 0), doc(first, 'gone.md', 1), doc(off, 'off.md', 0)]);
      await pg.handle.db
        .insert(t.skillContextDocs)
        .values({ workspaceId, repoId, skillId: skill!.id, path: 'skill.md', position: 0 });
    }
    const tree = {
      'z.md': 'Z-DOC',
      'shared.md': 'SHARED-DOC',
      'skill.md': 'SKILL-DOC',
      'off.md': 'OFF-DOC',
      'skill-off.md': 'DISABLED-SKILL-DOC',
    };

    it('sends the documents of every enabled agent in order and lists them (AC-33, 105)', async () => {
      const { id, repoId } = await makePr();
      await attach(repoId);
      const app = await start({ git: new MockGitClient({ tree }) });
      const view = (await app.post(id)).json();

      expect(view.brief.meta.inputs.documents).toEqual({
        status: 'partial',
        reason: 'skipped',
        sent: ['shared.md', 'skill.md', 'z.md'],
      });
      expect(view.brief.meta.cuts).toContainEqual({ part: 'documents', action: 'skipped', item: 'documents', count: 1 });
      expect(app.llm.text()).toContain('SHARED-DOC');
      expect(app.llm.text()).not.toContain('OFF-DOC');
      expect(app.llm.text()).not.toContain('DISABLED-SKILL-DOC');
    });

    it('goes on without them when the clone cannot be read (AC-34)', async () => {
      const { id, repoId } = await makePr();
      await attach(repoId);
      const git = new MockGitClient({ tree });
      git.currentHead = async () => {
        throw new Error('no clone');
      };
      const app = await start({ git });
      const res = await app.post(id);
      expect(res.statusCode).toBe(200);
      expect(res.json().brief.meta.inputs.documents).toEqual({
        status: 'missing',
        reason: 'clone_unavailable',
        sent: [],
      });
    });
  });

  it('sends counts and ranges only: no patch text, no finding, and the loaded file count (AC-36, 37, 38)', async () => {
    const { id } = await makePr({ filesCount: 9 });
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId: id, kind: 'review', summary: 'REVIEWSUMMARY' })
      .returning();
    await pg.handle.db.insert(t.findings).values({
      reviewId: review!.id, file: 'src/a.ts', startLine: 2, endLine: 2, severity: 'CRITICAL',
      category: 'security', title: 'FINDINGTITLE', rationale: 'FINDINGWHY', confidence: 1,
    });
    const app = await start();
    const view = (await app.post(id)).json();

    expect(app.llm.text()).toContain('usable lines: 2-3');
    expect(app.llm.text()).toContain('DevDigest loaded 1 of 9 files');
    expect(app.llm.text()).not.toMatch(/PATCHMARK|HUNKMARK|FINDING|REVIEWSUMMARY/);
    expect(view.brief.meta.inputs.files).toEqual({ loaded: 1, total: 9 });
  });

  it('stores an answer holding characters jsonb refuses', async () => {
    const { id } = await makePr();
    const llm = new BriefLLM();
    llm.answer = { ...ANSWER, summary: 'A\u0000B\uD800C' };
    const app = await start({ llm });
    const res = await app.post(id);
    expect(res.statusCode).toBe(200);
    expect(res.json().brief.summary).toBe('A\uFFFDB\uFFFDC');
  });

  describe('failures keep the stored brief (AC-77, 79)', () => {
    it.each([
      ['an answer outside the schema', { answer: { nope: 1 } }, 502, 'invalid_answer'],
      ['a blank summary', { answer: { ...ANSWER, summary: '  ' } }, 502, 'invalid_answer'],
      ['a provider failure', { error: new ProviderRequestError('OpenAI', 500) }, 502, 'provider_error'],
      ['any other model-call error', { error: new Error('PROVIDERTEXT') }, 502, 'provider_error'],
      // What an adapter's own request timer throws.
      ['a provider timeout', { error: new DOMException('PROVIDERTEXT', 'TimeoutError') }, 504, 'timeout'],
      ['a request over the budget', { error: new BriefTooLargeError() }, 422, 'request_too_large'],
    ])('%s (AC-46)', async (_label, script, status, code) => {
      const { id, stored } = await withStoredBrief();
      const llm = Object.assign(new BriefLLM(), script);
      const app = await start({ llm });
      const res = await app.post(id);

      expect(failure(res)).toEqual({ status, code, details: { snapshot_refreshed: false } });
      expect(res.body).not.toContain('PROVIDERTEXT');
      expect(await storedBrief(id)).toEqual(stored);
      expect(app.records()).toEqual([expect.objectContaining({ http_requests: 1, outcome: code })]);
      if (code === 'invalid_answer') {
        expect(app.records()[0]).toMatchObject({ tokens_in: expect.any(Number), tokens_out: expect.any(Number) });
      }
      // Nothing of the failure is stored: a reload shows the old brief only.
      expect((await app.get(id)).json()).toMatchObject({ state: 'ready', brief: stored });
    });

    const broken = () => {
      throw new Error('OURTEXT');
    };
    it.each([
      ['building the request', { tokenizer: { count: broken } }, {}, 0],
      ['the model call before anything is sent', {}, { unsent: true, error: new Error('OURTEXT') }, 0],
      ['the checks of the answer', {}, { unchecked: true, answer: { summary: 's', risks: null, review_focus: [] } }, 1],
    ])('an error of our own in %s is internal_error, not the provider\u2019s', async (_label, setup, script, sent) => {
      const { id, stored } = await withStoredBrief();
      const app = await start({ ...setup, llm: Object.assign(new BriefLLM(), script) });
      const res = await app.post(id);

      expect(failure(res)).toEqual({ status: 500, code: 'internal_error', details: { snapshot_refreshed: false } });
      expect(res.body + app.logged()).not.toContain('OURTEXT');
      expect(app.records()).toEqual([expect.objectContaining({ http_requests: sent, outcome: 'internal_error' })]);
      expect(await storedBrief(id)).toEqual(stored);
    });

    it('a failing write, without its message in the answer or the log', async () => {
      const { id, stored } = await withStoredBrief();
      await pg.handle.db.execute(
        `create or replace function test_fail_brief() returns trigger language plpgsql as $$ begin raise exception 'DBTEXT'; end $$`,
      );
      await side.unsafe(
        'create trigger test_fail_brief before insert or update on pr_brief for each row execute function test_fail_brief()',
      );
      cleanups.push(() => side.unsafe('drop trigger test_fail_brief on pr_brief'));
      const app = await start();
      const res = await app.post(id);

      expect(failure(res)).toEqual({ status: 500, code: 'internal_error', details: { snapshot_refreshed: false } });
      expect(res.body + app.logged()).not.toContain('DBTEXT');
      expect(await storedBrief(id)).toEqual(stored);
    });
  });

  it('logs and answers with codes and numbers only (AC-76)', async () => {
    const { id, repoId } = await makePr({ title: 'TITLEMARK', body: 'BODYMARK Closes #12' });
    const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, 'General Reviewer'));
    await pg.handle.db
      .insert(t.agentContextDocs)
      .values({ workspaceId, repoId, agentId: agent!.id, path: 'doc.md', position: 0 });
    await addIntent(id);
    const llm = new BriefLLM();
    llm.answer = { ...ANSWER, summary: 'ANSWERMARK' };
    const app = await start({ llm, git: new MockGitClient({ tree: { 'doc.md': 'DOCMARK' } }) });
    expect((await app.post(id)).statusCode).toBe(200);
    for (const mark of ['TITLEMARK', 'BODYMARK', 'ISSUEBODY', 'DOCMARK', 'INTENTPURPOSE']) {
      expect(llm.text()).toContain(mark);
    }
    llm.error = new Error('PROVIDERMARK');
    const failed = await app.post(id);
    expect(failed.statusCode).toBe(502);

    expect(app.records()).toHaveLength(2);
    const marks = /TITLEMARK|BODYMARK|ISSUE(TITLE|BODY)|DOCMARK|INTENTPURPOSE|ANSWERMARK|PROVIDERMARK|PATCHMARK/;
    expect(app.logged()).not.toMatch(marks);
    expect(failed.body).not.toMatch(marks);
  });

  describe('the 60 second deadline', () => {
    it('aborts the open model request and fails the generation (AC-73, fake clock)', async () => {
      const { id, stored } = await withStoredBrief();
      const llm = new BriefLLM();
      llm.hold = new Promise(() => {});
      const app = await start({ llm });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

      let done = false;
      const pending = app.post(id).then((r) => {
        done = true;
        return r;
      });
      await llm.reached.promise;
      await vi.advanceTimersByTimeAsync(59_999);
      expect(llm.requests[0]!.signal!.aborted).toBe(false);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const res = await pending;
      vi.useRealTimers();

      expect(failure(res)).toEqual({ status: 504, code: 'timeout', details: { snapshot_refreshed: false } });
      expect(llm.requests[0]!.signal!.aborted).toBe(true);
      expect(await storedBrief(id)).toEqual(stored);
      expect(app.records()).toEqual([expect.objectContaining({ http_requests: 1, outcome: 'timeout' })]);
    });

    it.each([
      ['the issue read', (s: Setup) => {
        const github = new RecordingGitHub();
        github.issue = () => new Promise(() => {});
        s.github = github;
      }],
      ['the blast read', (s: Setup) => {
        s.intel = repoIntel(() => new Promise<BlastResult>(() => {}));
      }],
      ['the documents', (s: Setup) => {
        const git = new MockGitClient();
        git.currentHead = () => new Promise(() => {});
        s.git = git;
      }],
    ])('covers input gathering: %s hangs', async (label, arrange) => {
      const { id, repoId } = await makePr({ body: 'Closes #12' });
      if (label === 'the documents') {
        const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, 'General Reviewer'));
        await pg.handle.db
          .insert(t.agentContextDocs)
          .values({ workspaceId, repoId, agentId: agent!.id, path: 'doc.md', position: 0 });
      }
      limits.request = 200;
      const setup: Setup = {};
      arrange(setup);
      const app = await start(setup);

      expect(failure(await app.post(id))).toMatchObject({ status: 504, code: 'timeout' });
      expect(app.llm.requests).toEqual([]);
      expect(app.records()).toEqual([expect.objectContaining({ http_requests: 0, outcome: 'timeout' })]);
    });

    it('writes nothing when the row lock is held past it, also after the release', async () => {
      const { id, stored } = await withStoredBrief();
      const conn = await side.reserve();
      await conn`begin`;
      await conn`select id from pull_requests where id = ${id} for update`;
      let open = true;
      const release = async () => {
        if (!open) return;
        open = false;
        await conn`commit`;
        conn.release();
      };
      cleanups.push(release);
      limits.request = 500;
      const app = await start();

      expect(failure(await app.post(id))).toMatchObject({ status: 504, code: 'timeout' });
      expect(app.llm.requests).toHaveLength(1);
      await release();
      // Give a write that was wrongly left running the lock: a new one must find the old brief.
      await pg.handle.db.transaction(async (tx) => {
        await tx.select().from(t.pullRequests).where(eq(t.pullRequests.id, id)).for('update');
      });
      expect(await storedBrief(id)).toEqual(stored);
      expect(app.records()).toEqual([
        expect.objectContaining({ outcome: 'timeout', tokens_in: 1_200, http_requests: 1 }),
      ]);
    });

    it('does not abandon the save once it writes', async () => {
      const { id } = await makePr();
      // The write itself outlasts the deadline.
      await pg.handle.db.execute(
        `create or replace function test_slow_brief() returns trigger language plpgsql as $$ begin perform pg_sleep(4); return new; end $$`,
      );
      await side.unsafe(
        'create trigger test_slow_brief before insert on pr_brief for each row execute function test_slow_brief()',
      );
      cleanups.push(() => side.unsafe('drop trigger test_slow_brief on pr_brief'));
      limits.request = 3_000; // room to reach the write on a slow host
      const app = await start();

      const res = await app.post(id);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ state: 'ready', brief: { summary: ANSWER.summary } });
      expect(await storedBrief(id)).toBeDefined();
      expect(app.records()).toEqual([expect.objectContaining({ outcome: 'ok' })]);
    });
  });
});
