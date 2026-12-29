import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GitClient } from '@devdigest/shared';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { loadDiff, type LoadDiffOptions } from '../src/modules/reviews/diff-loader.js';

/**
 * `loadDiff` against real temporary repositories (hermetic, no network): a
 * depth-1 clone as the repos module makes it, and a `pull/<n>/head` ref as
 * GitHub exposes it.
 */

/** The text files PR 7 changes; `old.txt` is deleted by it. */
const PR_FILES = ['old.txt', 'pr1.txt', 'pr2 юнікод.txt'];

const STORED = [
  { path: 'stored.ts', patch: '@@ -1 +1 @@\n-a\n+b' },
  { path: 'huge.lock', patch: null },
];

let root: string;
let upstream: string;
let cloneCount = 0;
/** PR 7: forked long before the tip of main, and merged a later main into itself. */
let head: string;

/** Background maintenance stays off; a failure carries everything git said. */
function git(dir: string, ...args: string[]): string {
  const config = ['user.name=t', 'user.email=t@t', 'commit.gpgsign=false', 'maintenance.auto=false', 'gc.auto=0'];
  return run(dir, [...config.flatMap((c) => ['-c', c]), ...args]);
}

function run(dir: string, args: string[], input?: string): string {
  const { status, signal, stdout, stderr, error } = spawnSync('git', args, { cwd: dir, input, encoding: 'utf8' });
  if (status !== 0) {
    throw new Error(
      `git ${args.join(' ')}: status ${status}, signal ${signal}, ${error?.message ?? ''}\nstdout: ${stdout}\nstderr: ${stderr}`,
    );
  }
  return stdout.trim();
}

/**
 * `count` empty commits on `branch` from one `fast-import` process. They change
 * no file, so a checked-out `branch` stays clean.
 */
function emptyCommits(branch: string, count: number): void {
  const now = Math.floor(Date.now() / 1000);
  const stream = Array.from({ length: count }, (_, i) => {
    const from = i === 0 ? `from refs/heads/${branch}^0\n` : '';
    return `commit refs/heads/${branch}\ncommitter t <t@t> ${now} +0000\ndata 6\nfiller\n${from}\n`;
  }).join('');
  run(upstream, ['fast-import', '--quiet'], stream);
}

function commit(file: string): string {
  writeFileSync(join(upstream, file), `${file}\n`);
  git(upstream, 'add', '-A');
  git(upstream, 'commit', '-qm', file);
  return git(upstream, 'rev-parse', 'HEAD');
}

/** A depth-1 clone (or a full one) of `upstream` under its own clone directory. */
async function cloned(depth: number | null = 1) {
  const client = new SimpleGitClient(join(root, `clones-${++cloneCount}`));
  const ref = { owner: 'acme', name: 'app' };
  await client.clone(ref, pathToFileURL(upstream).href, depth === null ? {} : { depth });
  return { client, ref, path: client.clonePathFor(ref) };
}

async function load(
  client: GitClient,
  pull: Partial<{ number: number; base: string; headSha: string; filesCount: number; filesHeadSha: string }> = {},
  options: LoadDiffOptions = {},
) {
  const log: string[] = [];
  const diff = await loadDiff(
    { git: client } as never,
    { getPrFiles: async () => STORED } as never,
    'ws',
    { id: 'pr', number: 7, base: 'main', headSha: head, filesCount: 2, filesHeadSha: null, ...pull } as never,
    { owner: 'acme', name: 'app' } as never,
    { log: (m) => log.push(m), ...options },
  );
  return { paths: diff.files.map((f) => f.path).sort(), log: log.join('\n') };
}

/** The fallback result: stored patches, the reason, and the file that has none. */
function expectFallback(result: { paths: string[]; log: string }, reason: RegExp) {
  expect(result.paths).toEqual(['stored.ts']);
  expect(result.log).toContain('Diff source: stored GitHub patches');
  expect(result.log).toMatch(reason);
  expect(result.log).toContain('Left out of the review (no patch stored): huge.lock');
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'diff-loader-'));
  upstream = join(root, 'upstream');
  mkdirSync(upstream);
  git(upstream, 'init', '-q', '-b', 'main');
  commit('old.txt');
  commit('base.txt');
  git(upstream, 'checkout', '-qb', 'feat');
  commit('pr1.txt');
  git(upstream, 'checkout', '-q', 'main');
  commit('main-early.txt');
  git(upstream, 'checkout', '-q', 'feat');
  git(upstream, 'merge', '-q', '--no-edit', 'main');
  rmSync(join(upstream, 'old.txt'));
  writeFileSync(join(upstream, 'image.bin'), Buffer.from([0, 1, 2, 0]));
  head = commit('pr2 юнікод.txt');
  git(upstream, 'update-ref', 'refs/pull/7/head', head);
  git(upstream, 'checkout', '-q', 'main');
  // More than the first fetch depth, so the merge base is out of its reach.
  emptyCommits('main', 60);
}, 60_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('loadDiff with a real clone', () => {
  it('diffs an open PR from its merge base in a shallow clone, leaving HEAD and the worktree alone', async () => {
    const { client, path } = await cloned();
    const before = git(path, 'rev-parse', 'HEAD');

    const result = await load(client);

    // The same files as `main...feat` upstream: nothing that only main changed.
    expect(result.paths).toEqual(PR_FILES);
    expect(result.log).toContain(`Diff source: local git (main...${head.slice(0, 7)})`);
    expect(result.log).toContain('Left out of the review (no text patch): image.bin');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(path, 'status', '--porcelain')).toBe('');
  });

  it('works beside a resync of the same clone', async () => {
    const { client, ref, path } = await cloned();

    const [result] = await Promise.all([load(client), client.sync(ref, 'main'), load(client)]);

    expect(result.paths).toEqual(PR_FILES);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(git(upstream, 'rev-parse', 'main'));
  });

  it('does not truncate a full clone', async () => {
    // A PR on the tip of main: a `--depth` fetch would stop as soon as it had the
    // merge base and leave the clone shallow.
    git(upstream, 'checkout', '-qb', 'recent', 'main');
    const recent = commit('recent.txt');
    git(upstream, 'checkout', '-q', 'main');
    git(upstream, 'update-ref', 'refs/pull/11/head', recent);
    const { client, path } = await cloned(null);
    expect(git(path, 'rev-parse', '--is-shallow-repository')).toBe('false');

    expect((await load(client, { number: 11, headSha: recent })).paths).toEqual(['recent.txt']);
    expect(git(path, 'rev-parse', '--is-shallow-repository')).toBe('false');
  });

  it('follows a force-pushed PR', async () => {
    const { client } = await cloned();
    git(upstream, 'update-ref', 'refs/pull/9/head', head);
    await load(client, { number: 9 });
    git(upstream, 'checkout', '-qb', 'rewritten', 'main');
    const rewritten = commit('rewritten.txt');
    git(upstream, 'checkout', '-q', 'main');
    git(upstream, 'update-ref', 'refs/pull/9/head', rewritten);

    expect((await load(client, { number: 9, headSha: rewritten })).paths).toEqual(['rewritten.txt']);
  });

  it('cancels a hanging fetch and skips a queued one, and the next fetch works', async () => {
    const { client, ref, path } = await cloned();
    const origin = git(path, 'remote', 'get-url', 'origin');
    git(path, 'config', 'protocol.ext.allow', 'always');
    git(path, 'remote', 'set-url', 'origin', 'ext::sleep 5');
    const target = { baseBranch: 'main', headSha: head };
    const running = new AbortController();
    const queued = new AbortController();
    const first = expect(client.fetchPullHead(ref, 7, { ...target, signal: running.signal })).rejects.toThrow(/abort/i);
    const second = expect(client.fetchPullHead(ref, 7, { ...target, signal: queued.signal })).rejects.toThrow('gave up');

    queued.abort(new Error('gave up'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    running.abort();
    await first;
    await second;
    expect(git(path, 'for-each-ref', 'refs/devdigest')).toBe('');

    git(path, 'remote', 'set-url', 'origin', origin);
    expect((await load(client)).paths).toEqual(PR_FILES);
  }, 20_000);

  it('falls back when there is no clone, without fetching into a parent repository', async () => {
    const outer = join(root, 'outer');
    execFileSync('git', ['clone', '-q', upstream, outer]);
    mkdirSync(join(outer, 'clones', 'acme', 'app'), { recursive: true });

    expectFallback(await load(new SimpleGitClient(join(outer, 'clones'))), /No local clone/);
    expect(git(outer, 'for-each-ref', 'refs/devdigest')).toBe('');
  });

  it('falls back when the PR ref does not exist', async () => {
    const { client } = await cloned();
    expectFallback(await load(client, { number: 404 }), /pull\/404\/head/);
  });

  it('falls back when the stored head is no longer part of the PR', async () => {
    const { client } = await cloned();
    expectFallback(await load(client, { headSha: 'f'.repeat(40) }), /force-pushed/);
  });

  it('falls back for a seeded PR whose head is not a commit id', async () => {
    const { client } = await cloned();
    expectFallback(await load(client, { headSha: 'a1b2c3d' }), /full commit id/);
  });

  it('falls back when the diff is empty', async () => {
    const { client } = await cloned();
    const tip = git(upstream, 'rev-parse', 'main');
    git(upstream, 'update-ref', 'refs/pull/8/head', tip);
    expectFallback(await load(client, { number: 8, headSha: tip }), /diff is empty/);
  });

  it('deepens past a shallow merge base that is older than the real one', async () => {
    // main: fork → 1 change → 60 more, then a merge of a short branch from the
    // fork. The PR merged the change. At the first depth the only common commit
    // git can see is the fork, which would put the main change into the diff.
    git(upstream, 'checkout', '-qb', 'base2', 'main');
    const fork = git(upstream, 'rev-parse', 'HEAD');
    const merged = commit('main-change.txt');
    emptyCommits('base2', 60);
    git(upstream, 'checkout', '-qb', 'side', fork);
    commit('side.txt');
    git(upstream, 'checkout', '-q', 'base2');
    git(upstream, 'merge', '-q', '--no-edit', 'side');
    git(upstream, 'checkout', '-qb', 'feat2', fork);
    commit('pr3.txt');
    git(upstream, 'merge', '-q', '--no-edit', merged);
    const head2 = git(upstream, 'rev-parse', 'HEAD');
    git(upstream, 'update-ref', 'refs/pull/10/head', head2);
    git(upstream, 'checkout', '-q', 'main');

    const { client } = await cloned();

    expect((await load(client, { number: 10, base: 'base2', headSha: head2 })).paths).toEqual(['pr3.txt']);
  }, 30_000);
});

describe('loadDiff with a failing or unused git client', () => {
  it('falls back when the fetch fails, and keeps credentials out of the log', async () => {
    const client = new MockGitClient();
    vi.spyOn(client, 'fetchPullHead').mockRejectedValue(
      new Error(
        "remote: denied ghp_abcDEF123\nfatal: unable to access 'https://x-access-token:s3cret@github.com/acme/app/': offline",
      ),
    );

    const result = await load(client);

    expectFallback(result, /unable to access 'https:\/\/\*\*\*@github\.com/);
    expect(result.log).not.toMatch(/s3cret|ghp_/);
  });

  it('falls back when the diff itself fails', async () => {
    const client = new MockGitClient();
    vi.spyOn(client, 'diff').mockRejectedValue(new Error('fatal: bad object'));
    expectFallback(await load(client), /fatal: bad object/);
  });

  it('stops waiting for git at the limit, and a later failure of it goes unnoticed', async () => {
    const client = new MockGitClient();
    let fail!: (err: Error) => void;
    vi.spyOn(client, 'fetchPullHead').mockReturnValue(new Promise((_, reject) => (fail = reject)));

    expectFallback(await load(client, {}, { gitTimeoutMs: 20 }), /timed out after 20ms/);
    expect(vi.mocked(client.fetchPullHead).mock.calls[0]![2].signal?.aborted).toBe(true);
    // An unhandled rejection would fail the test run.
    fail(new Error('killed'));
    await new Promise((resolve) => setImmediate(resolve));
  });

  it('reports files that are not stored and patches from an older head', async () => {
    const client = new MockGitClient({ diff: '' });
    const onOlderPatches = vi.fn();
    const { log } = await load(client, { filesCount: 5, filesHeadSha: 'e'.repeat(40) }, { onOlderPatches });
    expect(onOlderPatches).toHaveBeenCalledTimes(1);
    await load(client, { filesHeadSha: head }, { onOlderPatches });
    await load(client, { filesHeadSha: null as never }, { onOlderPatches });
    expect(onOlderPatches).toHaveBeenCalledTimes(1);
    expect(log).toContain('3 of 5 PR files are not stored');
    expect(log).toContain('older PR head');
  });

  it('uses only the stored patches for an experiment run, with no git call', async () => {
    const client = new MockGitClient();
    const diff = vi.spyOn(client, 'diff');

    const result = await load(client, {}, { experiment: true });

    expectFallback(result, /experiment run/);
    expect(client.pullFetches).toEqual([]);
    expect(diff).not.toHaveBeenCalled();
  });
});
