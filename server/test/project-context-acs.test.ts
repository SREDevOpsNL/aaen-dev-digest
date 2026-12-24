/**
 * SPEC-06 acceptance criteria that the other hermetic Project Context suites do
 * not assert: AC-2 (working tree), AC-45 (startup warning), AC-53/54
 * (provenance of skipped and skill-sourced documents).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { buildApp } from '../src/app.js';
import { documentEntries } from '../src/modules/project-context/discovery.js';
import { loadProjectContext } from '../src/modules/project-context/loader.js';
import { loadConfig } from '../src/platform/config.js';

describe('discovery reads the commit only (AC-2)', () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('ignores untracked, staged and modified working-tree files', async () => {
    root = mkdtempSync(join(tmpdir(), 'acs-worktree-'));
    const dir = join(root, 'acme', 'app');
    mkdirSync(dir, { recursive: true });
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
        cwd: dir,
        encoding: 'utf8',
      }).trim();
    git('init', '-q');
    writeFileSync(join(dir, 'a.md'), 'committed');
    git('add', 'a.md');
    git('commit', '-q', '-m', 'c');
    const sha = git('rev-parse', 'HEAD');

    writeFileSync(join(dir, 'a.md'), 'edited in the working tree, much longer');
    writeFileSync(join(dir, 'staged.md'), 'staged');
    git('add', 'staged.md');
    writeFileSync(join(dir, 'untracked.md'), 'untracked');

    const client = new SimpleGitClient(root);
    const repo = { owner: 'acme', name: 'app' };

    const listed = documentEntries(await client.listFilesAt(repo, sha));
    expect(listed.map((d) => [d.path, d.size])).toEqual([['a.md', 'committed'.length]]);
    expect((await client.readFileAt(repo, sha, 'a.md')).toString()).toBe('committed');
    await expect(client.readFileAt(repo, sha, 'untracked.md')).rejects.toThrow();
  });
});

describe('invalid budget overrides are logged once at startup (AC-45)', () => {
  /** Start the app (no database is reached) and return its log lines. */
  async function startupLog(env: Record<string, string>): Promise<string[]> {
    const lines: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    try {
      const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'warn', ...env } as NodeJS.ProcessEnv);
      const app = await buildApp({ config });
      await app.ready();
      await app.close();
    } finally {
      write.mockRestore();
    }
    return lines.filter((line) => line.includes('DEVDIGEST_CONTEXT_'));
  }

  it('writes one warning for invalid values, and none for valid ones', async () => {
    const bad = await startupLog({ DEVDIGEST_CONTEXT_TOTAL_TOKENS: 'abc', DEVDIGEST_CONTEXT_DOC_TOKENS: '-1' });
    expect(bad).toHaveLength(1);
    expect(JSON.parse(bad[0]!)).toMatchObject({ level: 40 });

    expect(await startupLog({ DEVDIGEST_CONTEXT_TOTAL_TOKENS: '100', DEVDIGEST_CONTEXT_DOC_TOKENS: '50' })).toEqual([]);
  });
});

describe('loading operation provenance (AC-53, 54)', () => {
  it('keeps repository, commit, source, hash and tokens on included and skipped documents', async () => {
    const commitSha = 'd'.repeat(40);
    const tree = { 'in.md': 'a\r\nb\n', 'big.md': 'x'.repeat(11) };
    const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

    const loaded = await loadProjectContext(
      { git: new MockGitClient({ tree }), tokenizer: { count: (s) => s.length } },
      {
        repo: { id: 'repo-9', owner: 'acme', name: 'app' },
        commitSha,
        attachments: [
          { path: 'big.md', source: 'skill:s1' },
          { path: 'in.md', source: 'skill:s2' },
          { path: 'gone.md', source: 'agent' },
        ],
        budget: { totalTokens: 10, perDocumentTokens: 10 },
      },
    );

    const at = { repo_id: 'repo-9', commit_sha: commitSha };
    expect(loaded.included).toEqual([
      { ...at, path: 'in.md', source: 'skill:s2', content_sha256: sha256(tree['in.md']), tokens: 5, text: tree['in.md'] },
    ]);
    expect(loaded.skipped).toEqual([
      {
        ...at,
        path: 'big.md',
        source: 'skill:s1',
        content_sha256: sha256(tree['big.md']),
        tokens: 11,
        reason: 'over_document_budget',
      },
      { ...at, path: 'gone.md', source: 'agent', content_sha256: null, tokens: null, reason: 'missing' },
    ]);
  });
});
