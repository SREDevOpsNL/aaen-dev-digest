import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MockGitClient } from '../src/adapters/mocks.js';
import { effectiveTotalBudget } from '../src/modules/project-context/budget.js';
import { buildCandidates, type ContextCandidate } from '../src/modules/project-context/candidates.js';
import { ContextUnavailableError, loadProjectContext } from '../src/modules/project-context/loader.js';

/** The reusable loading operation (SPEC-06 AC-41, 43, 46, 47, 53, 54). */
const SHA = 'c'.repeat(40);
const REPO = { id: 'repo-1', owner: 'acme', name: 'app' };
/** One token per character, so budgets are exact. */
const tokenizer = { count: (text: string) => text.length };

const chars = (n: number, c = 'x') => c.repeat(n);
const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

const load = (
  tree: Record<string, string | Buffer>,
  paths: string[],
  budget = { totalTokens: 1000, perDocumentTokens: 300 },
) =>
  loadProjectContext(
    { git: new MockGitClient({ tree }), tokenizer },
    {
      repo: REPO,
      commitSha: SHA,
      attachments: paths.map((path): ContextCandidate => ({ path, source: 'agent' })),
      budget,
    },
  );

describe('candidate order (AC-41)', () => {
  it('takes the agent first, then each skill, and the first occurrence sets the source', () => {
    const doc = (path: string, repoId = 'repo-1') => ({ repoId, path });
    const candidates = buildCandidates(
      'repo-1',
      [doc('b.md'), doc('a.md'), doc('other.md', 'repo-2')],
      [
        { skillId: 's1', docs: [doc('a.md'), doc('c.md'), doc('skill-other.md', 'repo-2')] },
        { skillId: 's2', docs: [doc('c.md'), doc('d.md')] },
      ],
    );
    expect(candidates).toEqual([
      { path: 'b.md', source: 'agent' },
      { path: 'a.md', source: 'agent' },
      { path: 'c.md', source: 'skill:s1' },
      { path: 'd.md', source: 'skill:s2' },
    ]);
  });
});

describe('loadProjectContext', () => {
  const tree = {
    'ok.md': chars(200, 'a'),
    'empty.md': '',
    'binary.md': Buffer.from([0x23, 0xff]),
    'large.md': chars(256 * 1024 + 1),
    'over-doc.md': chars(301),
    'b.md': chars(300, 'b'),
    'c.md': chars(300, 'c'),
    'over-total.md': chars(201),
    'small.md': chars(200, 's'),
    'link.txt': 'not a document',
  };
  const paths = [
    'ok.md',
    'gone.md',
    'large.md',
    'binary.md',
    'empty.md',
    'over-doc.md',
    'b.md',
    'c.md',
    'over-total.md',
    'small.md',
    'link.txt',
  ];

  it('evaluates in order against the caller budget and keeps trying smaller documents', async () => {
    const loaded = await load(tree, paths);
    expect(loaded.included.map((d) => [d.path, d.tokens])).toEqual([
      ['ok.md', 200],
      ['b.md', 300],
      ['c.md', 300],
      // 800 + 201 is over 1,000; 800 + 200 is not.
      ['small.md', 200],
    ]);
    expect(loaded.skipped.map((d) => [d.path, d.reason, d.tokens])).toEqual([
      ['gone.md', 'missing', null],
      ['large.md', 'too_large', null],
      ['binary.md', 'not_text', null],
      ['empty.md', 'empty', 0],
      ['over-doc.md', 'over_document_budget', 301],
      ['over-total.md', 'over_total_budget', 201],
      ['link.txt', 'missing', null],
    ]);
  });

  it('includes whole bodies only, with full provenance and no fencing', async () => {
    const loaded = await load(tree, paths);
    const [first] = loaded.included;
    expect(first).toEqual({
      repo_id: 'repo-1',
      path: 'ok.md',
      commit_sha: SHA,
      source: 'agent',
      content_sha256: sha256(tree['ok.md']),
      tokens: 200,
      text: tree['ok.md'],
    });
    for (const doc of loaded.included) {
      expect(doc.text).toBe(tree[doc.path as keyof typeof tree]);
      expect(doc.text).not.toContain('<untrusted');
    }
    for (const doc of loaded.skipped) expect(doc).not.toHaveProperty('text');
  });

  it('is deterministic', async () => {
    expect(await load(tree, paths)).toEqual(await load(tree, paths));
  });

  it('skips everything when nothing fits', async () => {
    const loaded = await load(tree, ['ok.md', 'b.md'], { totalTokens: 0, perDocumentTokens: 300 });
    expect(loaded.included).toEqual([]);
    expect(loaded.skipped.map((d) => d.reason)).toEqual(['over_total_budget', 'over_total_budget']);
  });

  it('reports a clone it cannot read as a typed error', async () => {
    const git = new MockGitClient({ tree });
    git.listFilesAt = async () => {
      throw new Error('fatal: not a git repository');
    };
    await expect(
      loadProjectContext(
        { git, tokenizer },
        { repo: REPO, commitSha: SHA, attachments: [], budget: { totalTokens: 1, perDocumentTokens: 1 } },
      ),
    ).rejects.toBeInstanceOf(ContextUnavailableError);
  });

  it('does not report a failure outside git as an unreadable clone', async () => {
    const failing = {
      count: () => {
        throw new TypeError('counting failed');
      },
    };
    await expect(
      loadProjectContext(
        { git: new MockGitClient({ tree }), tokenizer: failing },
        {
          repo: REPO,
          commitSha: SHA,
          attachments: [{ path: 'ok.md', source: 'agent' }],
          budget: { totalTokens: 1, perDocumentTokens: 1 },
        },
      ),
    ).rejects.toBeInstanceOf(TypeError);
  });

  it('reads at most eight documents at a time', async () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${i}.md`, 'x']));
    const git = new MockGitClient({ tree: many });
    const read = git.readFileAt.bind(git);
    let active = 0;
    let most = 0;
    git.readFileAt = async (...args) => {
      most = Math.max(most, ++active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return read(...args);
    };
    await loadProjectContext(
      { git, tokenizer },
      {
        repo: REPO,
        commitSha: SHA,
        attachments: Object.keys(many).map((path) => ({ path, source: 'agent' as const })),
        budget: { totalTokens: 100, perDocumentTokens: 10 },
      },
    );
    expect(most).toBe(8);
  });
});

describe('effectiveTotalBudget (AC-43)', () => {
  it('is the configured total when the context length is unknown or large', () => {
    expect(effectiveTotalBudget(8000, null, 999_999, 8000, 1000)).toBe(8000);
    expect(effectiveTotalBudget(8000, 128_000, 5000, 8000, 1000)).toBe(8000);
  });

  it('shrinks to the room left, and never below zero', () => {
    expect(effectiveTotalBudget(8000, 16_000, 4000, 8000, 1000)).toBe(3000);
    expect(effectiveTotalBudget(8000, 8000, 4000, 8000, 1000)).toBe(0);
  });
});
