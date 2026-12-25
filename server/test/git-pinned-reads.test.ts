import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GitPathNotFoundError } from '../src/adapters/git/errors.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { documentEntries } from '../src/modules/project-context/discovery.js';
import { loadProjectContext } from '../src/modules/project-context/loader.js';

/**
 * Commit-pinned reads (SPEC-06 AC-1, 2, 19, 40) against a real temporary
 * repository: hermetic, no network.
 */
const REPO = { owner: 'acme', name: 'pinned' };
const FILES: Record<string, string> = {
  'README.md': '# one\n',
  '.devdigest/specs/hidden.md': 'hidden\n',
  '.github/PULL_REQUEST_TEMPLATE.MD': 'template\n',
  'docs/with space.md': 'space\n',
  'docs/юнікод.md': 'unicode\n',
  '-leading-dash.md': 'dash\n',
};
const SUBMODULE_SHA = '1234567890123456789012345678901234567890';

let root: string;
let dir: string;
let first: string;
let second: string;
let client: SimpleGitClient;

function git(...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: dir,
    encoding: 'utf8',
  }).trim();
}

function write(path: string, body: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), body);
}

/** The git subcommands run while `fn` executed, from git's own trace. */
async function traced(fn: () => Promise<unknown>): Promise<string> {
  const file = join(root, `trace-${Math.random().toString(36).slice(2)}`);
  process.env.GIT_TRACE = file;
  try {
    await fn();
  } finally {
    delete process.env.GIT_TRACE;
  }
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'pinned-reads-'));
  dir = join(root, REPO.owner, REPO.name);
  mkdirSync(dir, { recursive: true });
  git('init', '-q');
  for (const [path, body] of Object.entries(FILES)) write(path, body);
  symlinkSync('README.md', join(dir, 'link.md'));
  git('add', '-A');
  git('update-index', '--add', '--cacheinfo', `160000,${SUBMODULE_SHA},sub.md`);
  git('commit', '-q', '-m', 'one');
  first = git('rev-parse', 'HEAD');
  client = new SimpleGitClient(root);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('listFilesAt', () => {
  it('lists hidden folders, any letter case and unusual names with their modes and sizes', async () => {
    const entries = await client.listFilesAt(REPO, first);
    const byPath = new Map(entries.map((e) => [e.path, e]));
    for (const [path, body] of Object.entries(FILES)) {
      expect(byPath.get(path), path).toMatchObject({ mode: '100644', type: 'blob', size: Buffer.byteLength(body) });
    }
    expect(byPath.get('link.md')).toMatchObject({ mode: '120000', type: 'blob' });
    expect(byPath.get('sub.md')).toEqual({
      path: 'sub.md',
      mode: '160000',
      type: 'commit',
      oid: SUBMODULE_SHA,
      size: null,
    });
  });

  it('a file name that is not UTF-8 is left out of the documents instead of failing them all', async () => {
    const other = join(root, 'acme', 'latin1');
    mkdirSync(other, { recursive: true });
    const inOther = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
        cwd: other,
        encoding: 'utf8',
      }).trim();
    inOther('init', '-q');
    // `caf\xE9.md`: a Latin-1 byte, written through a Buffer path.
    writeFileSync(Buffer.concat([Buffer.from(`${other}/caf`), Buffer.from([0xe9]), Buffer.from('.md')]), 'latin1');
    writeFileSync(join(other, 'ok.md'), 'ok');
    inOther('add', '-A');
    inOther('commit', '-q', '-m', 'c');
    const sha = inOther('rev-parse', 'HEAD');
    const repo = { id: 'r', owner: 'acme', name: 'latin1' };

    const entries = await client.listFilesAt(repo, sha);
    expect(entries).toHaveLength(2);
    expect(documentEntries(entries).map((d) => d.path)).toEqual(['ok.md']);
    const loaded = await loadProjectContext(
      { git: client, tokenizer: { count: (s) => s.length } },
      {
        repo,
        commitSha: sha,
        attachments: documentEntries(entries).map((d) => ({ path: d.path, source: 'agent' as const })),
        budget: { totalTokens: 10, perDocumentTokens: 10 },
      },
    );
    expect(loaded.included.map((d) => d.text)).toEqual(['ok']);
  });

  it('accepts only a full commit id', async () => {
    for (const sha of ['HEAD', first.slice(0, 8), '--output=x', `${first}:README.md`]) {
      await expect(client.listFilesAt(REPO, sha)).rejects.toThrow('full commit id');
    }
  });

  it('does not fall back to an enclosing repository when the clone has no .git', async () => {
    mkdirSync(join(dir, 'nested', 'acme', 'partial'), { recursive: true });
    const inner = new SimpleGitClient(join(dir, 'nested'));
    await expect(inner.listFilesAt({ owner: 'acme', name: 'partial' }, first)).rejects.toThrow();
  });
});

describe('readFileAt', () => {
  it('returns the committed bytes of every regular file', async () => {
    for (const [path, body] of Object.entries(FILES)) {
      expect((await client.readFileAt(REPO, first, path)).toString('utf8'), path).toBe(body);
    }
  });

  it.each(['../x.md', '/etc/passwd', 'unlisted.md', 'link.md', 'sub.md', 'docs', './README.md'])(
    'rejects %s without running git show',
    async (path) => {
      const trace = await traced(async () => {
        await expect(client.readFileAt(REPO, first, path)).rejects.toBeInstanceOf(GitPathNotFoundError);
      });
      expect(trace).not.toMatch(/git show/);
    },
  );

  it('the trace does record git show for a listed file (the check above can fail)', async () => {
    expect(await traced(() => client.readFileAt(REPO, first, 'README.md'))).toMatch(/git show/);
  });

  it('keeps returning the pinned text after the clone moves on', async () => {
    write('README.md', '# two\n');
    git('add', 'README.md');
    git('commit', '-q', '-m', 'two');
    second = git('rev-parse', 'HEAD');
    git('reset', '--hard', '-q', second);

    expect((await client.readFileAt(REPO, first, 'README.md')).toString('utf8')).toBe('# one\n');
    expect((await client.readFileAt(REPO, second, 'README.md')).toString('utf8')).toBe('# two\n');
  });

  it('never reads the working tree', async () => {
    write('README.md', 'uncommitted\n');
    expect((await client.readFileAt(REPO, second, 'README.md')).toString('utf8')).toBe('# two\n');
  });
});
