/**
 * The PR snapshot (SPEC-07 AC-80 to AC-88): one commit's files, description and
 * head SHA, replaced as one change. Concurrency is ordered with gates and with
 * locks held by a second database connection, never with sleeps.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import type { PrDetail, PrMeta, RepoRef } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import { nextStartStamp } from '../src/modules/_shared/start-stamp.js';
import { backfillStats, readSnapshot, saveSyncedPull } from '../src/modules/pulls/repository.js';
import {
  refreshSnapshot,
  snapshotAgrees,
  type RefreshDeadline,
} from '../src/modules/pulls/snapshot.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const PR_NUMBER = 7;
/** Advisory lock the insert trigger below waits for. */
const INSERT_GATE = 4242;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

const fileOf = (sha: string) => ({
  path: `${sha}.ts`,
  additions: sha.length,
  deletions: sha.length + 1,
  patch: `@@ -1 +1 @@\n-old\n+${sha}`,
});

/** What GitHub reports for one commit: everything is named after its SHA. */
function detailOf(sha: string): PrDetail {
  return {
    number: PR_NUMBER,
    title: `title ${sha}`,
    author: 'dev',
    branch: 'feat/x',
    base: 'main',
    head_sha: sha,
    additions: sha.length,
    deletions: sha.length * 2,
    files_count: sha.length * 10,
    status: 'open',
    body: `body ${sha}`,
    files: [fileOf(sha)],
    commits: [
      { sha, message: `commit ${sha}`, author: 'dev', committed_at: '2026-06-01T00:00:00.000Z' },
    ],
  };
}

/** A GitHub whose head, list and reply timing the test controls. */
class ScriptedGitHub extends MockGitHubClient {
  head: string;
  detailCalls = 0;
  headCalls = 0;
  /** Holds the detail reply, after it has read the head, until released. */
  gate: ReturnType<typeof deferred> | null = null;
  /** Runs after a detail reply was built: a push between the two reads. */
  afterDetail: ((call: number) => void) | null = null;
  list: PrMeta[] = [];

  constructor(head: string) {
    super();
    this.head = head;
  }

  override async getPullRequest(_repo: RepoRef, _n: number): Promise<PrDetail> {
    const call = ++this.detailCalls;
    const reply = detailOf(this.head);
    this.afterDetail?.(call);
    if (this.gate) await this.gate.promise;
    return reply;
  }

  override async getPullHeadSha(_repo: RepoRef, _n: number): Promise<string> {
    this.headCalls += 1;
    return this.head;
  }

  override async listPullRequests(_repo: RepoRef): Promise<PrMeta[]> {
    return this.list;
  }

  lists(sha: string): this {
    const { body: _body, files: _files, commits: _commits, ...meta } = detailOf(sha);
    this.list = [{ ...meta, additions: 0, deletions: 0, files_count: 0 }];
    return this;
  }
}

let seq = 0;

d('PR snapshot (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  /** A separate connection pool: holds locks and watches who waits for them. */
  let side: postgres.Sql;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    side = postgres(pg.url, { max: 3 });
  });
  afterAll(async () => {
    await side?.end({ timeout: 5 });
    await pg?.stop();
  });

  const releases: (() => Promise<void>)[] = [];
  let triggerCreated = false;

  async function onFileInsert(body: string) {
    await side.unsafe(`
      create or replace function test_insert() returns trigger language plpgsql as $$
      begin ${body} return new; end $$;
      create trigger test_insert before insert on pr_files
        for each row execute function test_insert();`);
    triggerCreated = true;
  }
  const apps: { close: () => Promise<unknown> }[] = [];
  // A failed test must not leave a lock held for the next one.
  afterEach(async () => {
    for (const release of releases.splice(0)) await release();
    for (const app of apps.splice(0)) await app.close();
    if (triggerCreated) await side.unsafe('drop trigger test_insert on pr_files');
    triggerCreated = false;
  });

  /** An open transaction on its own connection, until `commit`. */
  async function holdTransaction() {
    const conn = await side.reserve();
    await conn`begin`;
    let open = true;
    const commit = async () => {
      if (!open) return;
      open = false;
      await conn`commit`;
      conn.release();
    };
    releases.push(commit);
    return { conn, commit };
  }

  async function holdRowLock(prId: string) {
    const held = await holdTransaction();
    await held.conn`select id from pull_requests where id = ${prId} for update`;
    return held;
  }

  async function waitForBlocked(count: number) {
    await vi.waitFor(
      async () => {
        const [row] = await side`
          select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`;
        expect(row!.n).toBe(count);
      },
      { timeout: 10_000, interval: 10 },
    );
  }

  /** Make the next snapshot write block inside its file insert. */
  async function holdFileInsert() {
    await onFileInsert(`perform pg_advisory_xact_lock(${INSERT_GATE});`);
    const held = await holdTransaction();
    await held.conn`select pg_advisory_xact_lock(${INSERT_GATE})`;
    return held;
  }

  /** A PR with a stored snapshot of `sha-a`, or with files of unknown origin. */
  async function makePr(opts: { snapshot?: string | null; stats?: boolean } = {}) {
    const name = `snapshot-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const old = detailOf('sha-a');
    const stats = opts.stats ?? true;
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: PR_NUMBER,
        title: 'stored title',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: 'sha-a',
        filesHeadSha: opts.snapshot === undefined ? 'sha-a' : opts.snapshot,
        body: old.body,
        additions: stats ? old.additions : 0,
        deletions: stats ? old.deletions : 0,
        filesCount: stats ? old.files_count : 0,
        status: 'open',
      })
      .returning();
    await pg.handle.db
      .insert(t.prFiles)
      .values(old.files.map((f) => ({ ...f, patch: f.patch ?? null, prId: pr!.id })));
    await pg.handle.db.insert(t.prCommits).values(
      old.commits.map((c) => ({
        prId: pr!.id,
        sha: c.sha,
        message: c.message,
        author: c.author,
        committedAt: new Date(c.committed_at!),
      })),
    );
    return { pr: pr!, repo: repo!, ref: { owner: repo!.owner, name: repo!.name } };
  }

  /** The stored state of a PR. */
  async function stored(prId: string) {
    const snapshot = (await readSnapshot(pg.handle.db, prId))!;
    return {
      head: snapshot.pr.headSha,
      snapshot: snapshot.pr.filesHeadSha,
      body: snapshot.pr.body,
      additions: snapshot.pr.additions,
      deletions: snapshot.pr.deletions,
      filesCount: snapshot.pr.filesCount,
      files: snapshot.files.map(({ path, additions, deletions, patch }) => ({
        path,
        additions,
        deletions,
        patch,
      })),
      commits: snapshot.commits.map((c) => c.sha),
      headSyncedAt: snapshot.pr.headSyncedAt,
      snapshotStartedAt: snapshot.pr.snapshotStartedAt,
    };
  }

  const snapshotOf = (sha: string, head = sha) => ({
    head,
    snapshot: sha,
    body: `body ${sha}`,
    additions: sha.length,
    deletions: sha.length * 2,
    filesCount: sha.length * 10,
    files: [fileOf(sha)],
    commits: [sha],
  });

  /** A detail answer that is wholly the commit `sha`. */
  const answerOf = (sha: string) => ({
    head_sha: sha,
    body: `body ${sha}`,
    additions: sha.length,
    deletions: sha.length * 2,
    files_count: sha.length * 10,
    files: [fileOf(sha)],
    commits: [{ sha }],
  });

  async function makeApp(github?: MockGitHubClient) {
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      // Without `github`, there is no token.
      overrides: { secrets: new MockSecretsProvider({}), ...(github ? { github } : {}) },
    });
    apps.push(app);
    return app;
  }

  function refresh(
    target: { pr: { id: string }; ref: RepoRef },
    github: MockGitHubClient,
    extra: { deadline?: RefreshDeadline; onError?: (err: unknown) => void } = {},
  ) {
    return refreshSnapshot({
      db: pg.handle.db,
      github: async () => github,
      repo: target.ref,
      prId: target.pr.id,
      number: PR_NUMBER,
      ...extra,
    });
  }

  const farDeadline = () => {
    const controller = new AbortController();
    return { controller, deadline: { signal: controller.signal, at: performance.now() + 60_000 } };
  };

  const detailRequest = (app: Awaited<ReturnType<typeof makeApp>>, prId: string) =>
    app.inject({ method: 'GET', url: `/pulls/${prId}` });

  // ---- one change (AC-80, AC-86) ---------------------------------------

  it('stores every part of a snapshot and the head as one change', async () => {
    const { pr } = await makePr();
    const app = await makeApp(new ScriptedGitHub('sha-bb'));

    const res = await detailRequest(app, pr.id);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ...answerOf('sha-bb'), title: 'title sha-bb' });
    expect(res.json().linked_issue).toBeUndefined();
    expect(await stored(pr.id)).toMatchObject(snapshotOf('sha-bb'));
  });

  it('shows a concurrent reader the old snapshot while a refresh is writing, then the new one', async () => {
    const { pr } = await makePr();
    const app = await makeApp(new ScriptedGitHub('sha-bb'));
    const insert = await holdFileInsert();

    const writing = detailRequest(app, pr.id).then((res) => res.json());
    await waitForBlocked(1); // old rows are deleted, the new file is being inserted
    expect(await stored(pr.id)).toMatchObject(snapshotOf('sha-a'));
    await insert.commit();

    expect(await writing).toMatchObject(answerOf('sha-bb'));
    expect(await stored(pr.id)).toMatchObject(snapshotOf('sha-bb'));
  });

  it('never mixes two snapshots in one answer when a write lands between its reads', async () => {
    const { pr } = await makePr();
    const app = await makeApp(); // no token: the answer comes from storage only
    const write = await holdTransaction();
    await write.conn`lock table pr_files in access exclusive mode`;

    const reading = detailRequest(app, pr.id).then((res) => res.json());
    await waitForBlocked(1); // the PR row is read, the files are not yet
    await write.conn`update pull_requests
      set head_sha = 'sha-bb', files_head_sha = 'sha-bb', body = 'body sha-bb' where id = ${pr.id}`;
    await write.conn`update pr_files set path = 'sha-bb.ts' where pr_id = ${pr.id}`;
    await write.conn`update pr_commits set sha = 'sha-bb' where pr_id = ${pr.id}`;
    await write.commit();

    expect(await reading).toMatchObject(answerOf('sha-a'));
  });

  it('leaves the old snapshot whole when the write fails half way', async () => {
    const { pr } = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    const broken = detailOf('sha-bb');
    broken.files.push({ path: 'boom.ts', additions: 1, deletions: 0 });
    github.getPullRequest = async () => broken;
    const app = await makeApp(github);
    // The old rows are deleted and one new file is in when this raises.
    await onFileInsert(`if new.path = 'boom.ts' then raise exception 'boom'; end if;`);

    const res = await detailRequest(app, pr.id);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject(answerOf('sha-a'));
    expect(await stored(pr.id)).toMatchObject(snapshotOf('sha-a'));
  });

  it('stores a detail with NUL characters, its patch lines in the same places', async () => {
    const target = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    const detail = detailOf('sha-bb');
    detail.body = 'bo\u0000dy';
    detail.files = [
      { path: 'a\u0000.ts', additions: 2, deletions: 0, patch: '@@ -0,0 +1,2 @@\n+x\u0000\u0000y\n+z' },
    ];
    detail.commits = [{ sha: 'sha-bb', message: 'mes\u0000sage', author: 'de\u0000v' }];
    github.getPullRequest = async () => detail;

    await expect(refresh(target, github)).resolves.toMatchObject({ status: 'stored' });

    const snapshot = (await readSnapshot(pg.handle.db, target.pr.id))!;
    expect(snapshot.pr).toMatchObject({ filesHeadSha: 'sha-bb', body: 'bo\uFFFDdy' });
    expect(snapshot.files[0]!.path).toBe('a\uFFFD.ts');
    expect(snapshot.files[0]!.patch!.split('\n')).toEqual([
      '@@ -0,0 +1,2 @@',
      '+x\uFFFD\uFFFDy',
      '+z',
    ]);
    expect(snapshot.commits[0]).toMatchObject({ message: 'mes\uFFFDsage', author: 'de\uFFFDv' });
  });

  // ---- the head must not move during the reads (AC-81, AC-82) -----------

  it('starts over once when a push lands between the two head reads', async () => {
    const target = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    github.afterDetail = (call) => {
      if (call === 1) github.head = 'sha-ccc';
    };

    await expect(refresh(target, github)).resolves.toMatchObject({ status: 'stored' });

    expect([github.detailCalls, github.headCalls]).toEqual([2, 2]);
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-ccc'));
  });

  it('stores nothing after two pushes, and answers from the previous snapshot', async () => {
    const { pr } = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    github.afterDetail = (call) => (github.head = `sha-push-${call}`);
    const app = await makeApp(github);

    const res = await detailRequest(app, pr.id);

    expect(github.detailCalls).toBe(2);
    // The live reply was of another commit: none of its files, body or SHA is used.
    expect(res.json()).toMatchObject({ ...answerOf('sha-a'), title: 'title sha-push-1' });
    expect(await stored(pr.id)).toMatchObject({ ...snapshotOf('sha-a'), snapshotStartedAt: null });
  });

  // ---- what a sync writes (AC-83) --------------------------------------

  const syncBy = {
    'list sync': (app: Awaited<ReturnType<typeof makeApp>>, repoId: string) =>
      app.inject({ method: 'GET', url: `/repos/${repoId}/pulls` }),
    polling: (app: Awaited<ReturnType<typeof makeApp>>, repoId: string) =>
      app.inject({ method: 'POST', url: `/repos/${repoId}/poll` }),
  };

  describe.each(['list sync', 'polling'] as const)('%s', (writer) => {
    it('updates the known head and leaves the snapshot, so they disagree', async () => {
      const { pr, repo } = await makePr();
      const github = new ScriptedGitHub('sha-bb').lists('sha-bb');
      const app = await makeApp(github);

      expect((await syncBy[writer](app, repo.id)).statusCode).toBe(200);

      const after = await stored(pr.id);
      expect(after).toMatchObject(snapshotOf('sha-a', 'sha-bb'));
      expect(after.headSyncedAt).not.toBeNull();
      expect(snapshotAgrees({ headSha: after.head, filesHeadSha: after.snapshot })).toBe(false);

      // The same head again is not a new head.
      await syncBy[writer](app, repo.id);
      expect((await stored(pr.id)).headSyncedAt).toEqual(after.headSyncedAt);
      expect(github.detailCalls).toBe(0); // a stored snapshot is never backfilled
    });

    // ---- stamps are taken under the row lock (AC-85) -------------------

    it('stamps its head and a refresh its start only once they hold the row lock', async () => {
      const target = await makePr();
      const app = await makeApp(new ScriptedGitHub('sha-bb').lists('sha-bb'));
      const lock = await holdRowLock(target.pr.id);

      const sync = syncBy[writer](app, target.repo.id);
      await waitForBlocked(1);
      const refreshing = refresh(target, new ScriptedGitHub('sha-ccc'));
      await waitForBlocked(2);
      const whileHeld = nextStartStamp();
      await lock.commit();

      expect((await sync).statusCode).toBe(200);
      await expect(refreshing).resolves.toMatchObject({ status: 'stored' });
      const after = await stored(target.pr.id);
      expect(after.headSyncedAt!.getTime()).toBeGreaterThan(whileHeld.getTime());
      expect(after.snapshotStartedAt!.getTime()).toBeGreaterThan(after.headSyncedAt!.getTime());
      // The sync was wholly before the refresh, so the refresh may set the head.
      expect(after).toMatchObject(snapshotOf('sha-ccc'));
    });

    // ---- a head stored while a refresh runs (AC-85) --------------------

    it('keeps the head it stored while a refresh was reading', async () => {
      const target = await makePr();
      const github = new ScriptedGitHub('sha-bb');
      github.gate = deferred();
      const app = await makeApp(new ScriptedGitHub('sha-ccc').lists('sha-ccc'));

      const refreshing = refresh(target, github);
      await vi.waitFor(() => expect(github.detailCalls).toBe(1));
      await syncBy[writer](app, target.repo.id);
      github.gate.resolve();

      await expect(refreshing).resolves.toMatchObject({ status: 'stored' });
      expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-bb', 'sha-ccc'));
    });
  });

  it.each(['list sync', 'polling'] as const)(
    'stores a title with a NUL and goes on with the rest of the %s',
    async (writer) => {
      const { pr, repo } = await makePr();
      const github = new ScriptedGitHub('sha-bb').lists('sha-bb');
      const bad = 'x\u0000';
      github.list = [
        { ...github.list[0]!, number: 8, title: bad, author: bad, branch: bad, base: bad },
        github.list[0]!,
      ];
      const app = await makeApp(github);

      expect((await syncBy[writer](app, repo.id)).statusCode).toBe(200);

      const rows = await pg.handle.db
        .select()
        .from(t.pullRequests)
        .where(eq(t.pullRequests.repoId, repo.id));
      const good = 'x\uFFFD';
      expect(rows.find((r) => r.number === 8)).toMatchObject({
        title: good,
        author: good,
        branch: good,
        base: good,
      });
      expect((await stored(pr.id)).head).toBe('sha-bb'); // the PR listed after it
    },
  );

  // ---- stored stamps ahead of the clock (AC-84, AC-85) -----------------

  // Each later than any stamp a test before it left in the process.
  let futures = 0;
  const future = () => new Date(Date.now() + ++futures * 86_400_000);

  const storeStamps = (prId: string, stamps: { snapshotStartedAt?: Date; headSyncedAt?: Date }) =>
    pg.handle.db.update(t.pullRequests).set(stamps).where(eq(t.pullRequests.id, prId));

  it('is not superseded by a stored refresh stamp ahead of the clock', async () => {
    const target = await makePr();
    const stamp = future();
    await storeStamps(target.pr.id, { snapshotStartedAt: stamp });

    await expect(refresh(target, new ScriptedGitHub('sha-bb'))).resolves.toMatchObject({
      status: 'stored',
    });
    const after = await stored(target.pr.id);
    expect(after).toMatchObject(snapshotOf('sha-bb'));
    expect(after.snapshotStartedAt!.getTime()).toBeGreaterThan(stamp.getTime());
  });

  it('sets the head despite a stored sync stamp ahead of the clock', async () => {
    const target = await makePr();
    await storeStamps(target.pr.id, { headSyncedAt: future() });

    await refresh(target, new ScriptedGitHub('sha-bb'));

    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-bb'));
  });

  it.each(['snapshotStartedAt', 'headSyncedAt'] as const)(
    'stamps a synced head later than a stored %s ahead of the clock',
    async (column) => {
      const target = await makePr();
      const stamp = future();
      await storeStamps(target.pr.id, { [column]: stamp });

      await saveSyncedPull(pg.handle.db, { ...target.pr, headSha: 'sha-bb' });

      const after = await stored(target.pr.id);
      expect(after.head).toBe('sha-bb');
      expect(after.headSyncedAt!.getTime()).toBeGreaterThan(stamp.getTime());
    },
  );

  it('inserts a new PR without a sync stamp; only the list sync sets opened_at', async () => {
    for (const writer of ['list sync', 'polling'] as const) {
      const { repo } = await makePr();
      const github = new ScriptedGitHub('sha-new').lists('sha-new');
      github.list = [{ ...github.list[0]!, number: 8, opened_at: '2026-06-01T00:00:00.000Z' }];
      const app = await makeApp(github);

      await syncBy[writer](app, repo.id);

      const rows = await pg.handle.db
        .select()
        .from(t.pullRequests)
        .where(eq(t.pullRequests.repoId, repo.id));
      const added = rows.find((r) => r.number === 8)!;
      expect(added).toMatchObject({ headSha: 'sha-new', filesHeadSha: null, headSyncedAt: null });
      expect(added.openedAt === null).toBe(writer === 'polling');
    }
  });

  it('updates the row when another writer inserted the same new PR first', async () => {
    const { repo } = await makePr();
    const other = await holdTransaction();
    await other.conn`insert into pull_requests
      (workspace_id, repo_id, number, title, author, branch, base, head_sha)
      values (${workspaceId}, ${repo.id}, 9, 'first', 'dev', 'b', 'main', 'sha-first')`;

    const write = saveSyncedPull(pg.handle.db, {
      workspaceId,
      repoId: repo.id,
      number: 9,
      title: 'second',
      author: 'dev',
      branch: 'b',
      base: 'main',
      headSha: 'sha-second',
      status: 'open',
    });
    await waitForBlocked(1); // on the unique index
    await other.commit();
    await write;

    const rows = await pg.handle.db
      .select()
      .from(t.pullRequests)
      .where(eq(t.pullRequests.repoId, repo.id));
    const added = rows.filter((r) => r.number === 9);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ headSha: 'sha-second', title: 'second' });
    expect(added[0]!.headSyncedAt).not.toBeNull();
  });

  // ---- two refreshes (AC-80, AC-84) ------------------------------------

  it('never replaces the snapshot of a refresh that started later', async () => {
    const target = await makePr();
    const slow = new ScriptedGitHub('sha-bb');
    slow.gate = deferred();

    const earlier = refresh(target, slow);
    await vi.waitFor(() => expect(slow.detailCalls).toBe(1));
    await expect(refresh(target, new ScriptedGitHub('sha-ccc'))).resolves.toMatchObject({
      status: 'stored',
    });
    slow.gate.resolve();

    await expect(earlier).resolves.toMatchObject({ status: 'superseded' });
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-ccc'));
  });

  it('sets the head when only an earlier refresh stored the current one', async () => {
    const target = await makePr();
    const first = new ScriptedGitHub('sha-bb');
    const second = new ScriptedGitHub('sha-ccc');
    first.gate = deferred();
    second.gate = deferred();

    const earlier = refresh(target, first);
    await vi.waitFor(() => expect(first.detailCalls).toBe(1));
    const later = refresh(target, second);
    await vi.waitFor(() => expect(second.detailCalls).toBe(1));
    first.gate.resolve();
    await expect(earlier).resolves.toMatchObject({ status: 'stored' });
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-bb'));
    second.gate.resolve();

    await expect(later).resolves.toMatchObject({ status: 'stored' });
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-ccc'));
  });

  // ---- a caller's deadline (the reads of AC-31, AC-73 and AC-94) --------

  it('passes the signal to both GitHub reads', async () => {
    const target = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    const detail = vi.spyOn(github, 'getPullRequest');
    const head = vi.spyOn(github, 'getPullHeadSha');
    const { deadline } = farDeadline();

    await refresh(target, github, { deadline });

    expect(detail).toHaveBeenCalledWith(target.ref, PR_NUMBER, { signal: deadline.signal });
    expect(head).toHaveBeenCalledWith(target.ref, PR_NUMBER, { signal: deadline.signal });
  });

  it('reads nothing when the signal has already fired', async () => {
    const target = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    const { controller, deadline } = farDeadline();
    controller.abort();

    await expect(refresh(target, github, { deadline })).resolves.toEqual({
      status: 'unavailable',
      live: null,
    });
    expect(github.detailCalls).toBe(0);
  });

  it('stops awaiting a GitHub read when the signal fires, and stores nothing when it is released', async () => {
    const target = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    github.gate = deferred();
    const { controller, deadline } = farDeadline();

    const refreshing = refresh(target, github, { deadline });
    await vi.waitFor(() => expect(github.detailCalls).toBe(1));
    controller.abort();
    await expect(refreshing).resolves.toMatchObject({ status: 'unavailable' });
    github.gate.resolve();
    await new Promise((r) => setImmediate(r));

    expect(github.headCalls).toBe(0);
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-a'));
  });

  it('stops awaiting the start stamp lock when the signal fires', async () => {
    const target = await makePr();
    await holdRowLock(target.pr.id);
    const github = new ScriptedGitHub('sha-bb');
    const onError = vi.fn();
    // Far off: without the abort, the wait would end in a lock timeout instead.
    const controller = new AbortController();
    const deadline = { signal: controller.signal, at: performance.now() + 20_000 };

    const refreshing = refresh(target, github, { deadline, onError });
    await waitForBlocked(1);
    const reason = new Error('cancelled');
    controller.abort(reason);

    // Resolves while the lock is still held (it is released after the test).
    await expect(refreshing).resolves.toEqual({ status: 'unavailable', live: null });
    expect(onError.mock.calls[0]![0]).toBe(reason);
    expect(github.detailCalls).toBe(0);
  });

  /** A refresh whose commit is waiting for the row lock. */
  async function refreshWaitingToCommit(deadline: RefreshDeadline, onError?: (err: unknown) => void) {
    const target = await makePr();
    const github = new ScriptedGitHub('sha-bb');
    github.gate = deferred();
    const refreshing = refresh(target, github, { deadline, ...(onError ? { onError } : {}) });
    await vi.waitFor(() => expect(github.detailCalls).toBe(1));
    const lock = await holdRowLock(target.pr.id);
    github.gate.resolve();
    return { target, lock, refreshing };
  }

  it('stores nothing when the signal fires while the commit waits for the row lock', async () => {
    const { controller, deadline } = farDeadline();
    const { target, lock, refreshing } = await refreshWaitingToCommit(deadline);
    await waitForBlocked(1);
    controller.abort();
    await lock.commit();

    await expect(refreshing).resolves.toMatchObject({ status: 'unavailable' });
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-a'));
  });

  it('gives up the row lock wait at the deadline', async () => {
    const onError = vi.fn();
    const deadline = { signal: new AbortController().signal, at: performance.now() + 3_000 };
    const { target, refreshing } = await refreshWaitingToCommit(deadline, onError);

    // Resolves while the lock is still held (it is released after the test).
    await expect(refreshing).resolves.toMatchObject({ status: 'unavailable' });
    expect(onError.mock.calls[0]![0]).toMatchObject({ code: '55P03' });
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-a'));
  });

  it('never turns a passed deadline into an unlimited lock wait', async () => {
    const target = await makePr();
    await holdRowLock(target.pr.id);
    const onError = vi.fn();
    const deadline = { signal: new AbortController().signal, at: performance.now() - 5_000 };

    await expect(
      refresh(target, new ScriptedGitHub('sha-bb'), { deadline, onError }),
    ).resolves.toMatchObject({ status: 'unavailable' });
    expect(onError.mock.calls[0]![0]).toMatchObject({ code: '55P03' });
  });

  it('awaits a commit that is already writing when the signal fires', async () => {
    const target = await makePr();
    const insert = await holdFileInsert();
    const { controller, deadline } = farDeadline();

    const refreshing = refresh(target, new ScriptedGitHub('sha-bb'), { deadline });
    await waitForBlocked(1);
    controller.abort();
    await insert.commit();

    await expect(refreshing).resolves.toMatchObject({ status: 'stored' });
    expect(await stored(target.pr.id)).toMatchObject(snapshotOf('sha-bb'));
  });

  // ---- unknown origin, statistics, offline (AC-87, AC-88) --------------

  it('treats files of unknown origin as not agreeing until a refresh replaces them', async () => {
    const target = await makePr({ snapshot: null });
    const agrees = async () => {
      const s = await stored(target.pr.id);
      return snapshotAgrees({ headSha: s.head, filesHeadSha: s.snapshot });
    };
    const offline = await makeApp();

    expect((await detailRequest(offline, target.pr.id)).json()).toMatchObject(answerOf('sha-a'));
    // A sync that reports the same head proves nothing about the stored files.
    const sync = await makeApp(new ScriptedGitHub('sha-a').lists('sha-a'));
    await syncBy.polling(sync, target.repo.id);
    expect(await agrees()).toBe(false);

    await refresh(target, new ScriptedGitHub('sha-a'));
    expect(await agrees()).toBe(true);
  });

  it('backfills list statistics only for a PR without a stored snapshot', async () => {
    const unknown = await makePr({ snapshot: null, stats: false });
    const github = new ScriptedGitHub('sha-bb').lists('sha-a');
    const app = await makeApp(github);
    const res = await syncBy['list sync'](app, unknown.repo.id);
    expect(res.json()[0]).toMatchObject({
      additions: 'sha-bb'.length,
      deletions: 'sha-bb'.length * 2,
      files_count: 'sha-bb'.length * 10,
    });

    // The write itself checks too: a snapshot stored meanwhile wins.
    const known = await makePr({ stats: false });
    await expect(
      backfillStats(pg.handle.db, known.pr.id, { additions: 9, deletions: 9, filesCount: 9 }),
    ).resolves.toBe(false);
    expect((await stored(known.pr.id)).additions).toBe(0);
  });

  it('opens the PR from the stored snapshot without a token', async () => {
    const { pr } = await makePr();
    const app = await makeApp();

    const res = await detailRequest(app, pr.id);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ...answerOf('sha-a'), title: 'stored title' });
  });

  it.each(['getPullRequest', 'getPullHeadSha'] as const)(
    'opens the PR from the stored snapshot when %s cannot reach GitHub',
    async (read) => {
      const { pr } = await makePr();
      const github = new ScriptedGitHub('sha-bb');
      github[read] = async () => {
        throw new Error('getaddrinfo ENOTFOUND api.github.com');
      };
      const app = await makeApp(github);

      const res = await detailRequest(app, pr.id);

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject(answerOf('sha-a'));
      expect(await stored(pr.id)).toMatchObject(snapshotOf('sha-a'));
    },
  );

  it('seeds #482 with the snapshot of its head', async () => {
    const [pr] = await pg.handle.db
      .select()
      .from(t.pullRequests)
      .where(eq(t.pullRequests.number, 482));
    expect(pr!.filesHeadSha).toBe(pr!.headSha);
  });
});
