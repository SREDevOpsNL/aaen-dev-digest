import { describe, expect, it } from 'vitest';
import type { GitTreeEntry } from '@devdigest/shared';
import { PutContextBody } from '@devdigest/shared';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import { MAX_ATTACHMENTS, MAX_DOCUMENT_BYTES } from '../src/modules/project-context/constants.js';
import { decodeDocument, documentEntries, listDocuments } from '../src/modules/project-context/discovery.js';
import { githubBlobUrl } from '../src/modules/project-context/github-url.js';
import { loadProjectContext } from '../src/modules/project-context/loader.js';
import { MockGitClient } from '../src/adapters/mocks.js';

/** Which files are documents (SPEC-06 AC-1, 2, 7, 8, 15, 22). */
const blob = (path: string, over: Partial<GitTreeEntry> = {}): GitTreeEntry => ({
  path,
  mode: '100644',
  type: 'blob',
  oid: path,
  size: 10,
  ...over,
});

describe('document discovery', () => {
  it('keeps every regular .md file, hidden folders and any letter case included', () => {
    const paths = ['README.md', '.devdigest/specs/a.MD', '.github/b.Md', 'docs/run.md', 'docs/dist'];
    const entries = [
      ...paths.map((p) => blob(p)),
      blob('bin/tool.md', { mode: '100755' }),
      blob('notes.mdx'),
      blob('notes.txt'),
    ];
    expect(documentEntries(entries).map((d) => d.path)).toEqual([
      '.devdigest/specs/a.MD',
      '.github/b.Md',
      'README.md',
      'bin/tool.md',
      'docs/run.md',
    ]);
  });

  it('excludes symlinks, submodules and the excluded directories at any depth', () => {
    const excluded = [
      blob('link.md', { mode: '120000' }),
      blob('sub.md', { mode: '160000', type: 'commit', size: null }),
      blob('node_modules/x/README.md'),
      blob('web/node_modules/y.md'),
      blob('vendor/z.md'),
      blob('a/dist/z.md'),
      blob('.next/z.md'),
      blob('.claude/worktrees/w/README.md'),
    ];
    const kept = [blob('.claude/skills/s.md'), blob('vendors/a.md'), blob('dist.md')];
    expect(documentEntries([...excluded, ...kept]).map((d) => d.path)).toEqual([
      '.claude/skills/s.md',
      'dist.md',
      'vendors/a.md',
    ]);
  });

  it('sorts by the bytes of the path', () => {
    const paths = ['b.md', 'B.md', '\u{1F600}.md', '\uFF21.md', 'a/a.md', 'a-.md'];
    expect(documentEntries(paths.map((p) => blob(p))).map((d) => d.path)).toEqual([
      'B.md',
      'a-.md',
      'a/a.md',
      'b.md',
      '\uFF21.md',
      '\u{1F600}.md',
    ]);
  });

  it('lists the first 500 in path order and counts the rest', () => {
    const entries = Array.from({ length: 501 }, (_, i) => blob(`d/${String(500 - i).padStart(3, '0')}.md`));
    const { listed, notListedCount } = listDocuments(entries);
    expect(listed).toHaveLength(500);
    expect(notListedCount).toBe(1);
    expect(listed[0]!.path).toBe('d/000.md');
    expect(listed.at(-1)!.path).toBe('d/499.md');
  });

  it('marks a file over 256 KiB as too large, and never reads it', async () => {
    expect(documentEntries([blob('max.md', { size: MAX_DOCUMENT_BYTES })])[0]!.tooLarge).toBe(false);
    expect(documentEntries([blob('big.md', { size: MAX_DOCUMENT_BYTES + 1 })])[0]!.tooLarge).toBe(true);

    const git = new MockGitClient({ tree: { 'big.md': 'x'.repeat(MAX_DOCUMENT_BYTES + 1) } });
    let reads = 0;
    const readFileAt = git.readFileAt.bind(git);
    git.readFileAt = async (...args) => {
      reads += 1;
      return readFileAt(...args);
    };
    const loaded = await loadProjectContext(
      { git, tokenizer: new TiktokenTokenizer() },
      {
        repo: { id: 'r', owner: 'acme', name: 'a' },
        commitSha: 'a'.repeat(40),
        attachments: [{ path: 'big.md', source: 'agent' }],
        budget: { totalTokens: 10, perDocumentTokens: 10 },
      },
    );
    expect(loaded.skipped[0]).toMatchObject({ reason: 'too_large', tokens: null, content_sha256: null });
    expect(reads).toBe(0);
  });

  it('treats invalid UTF-8 and NUL bytes as not text, and keeps a byte-order mark', () => {
    expect(decodeDocument(Buffer.from([0x23, 0xff, 0xfe]))).toBeNull();
    expect(decodeDocument(Buffer.from('a\0b'))).toBeNull();
    expect(decodeDocument(Buffer.from('юнікод'))).toBe('юнікод');
    expect(decodeDocument(Buffer.from('﻿# title'))).toBe('﻿# title');
  });

  it('counts tokens from the full body, not the name', async () => {
    const tokenizer = new TiktokenTokenizer();
    const tree = { 'a/README.md': 'one two three', 'b/README.md': 'one two three four five six seven' };
    const loaded = await loadProjectContext(
      { git: new MockGitClient({ tree }), tokenizer },
      {
        repo: { id: 'r', owner: 'acme', name: 'a' },
        commitSha: 'a'.repeat(40),
        attachments: Object.keys(tree).map((path) => ({ path, source: 'agent' as const })),
        budget: { totalTokens: 100, perDocumentTokens: 100 },
      },
    );
    const counts = loaded.included.map((d) => d.tokens);
    expect(counts).toEqual(Object.values(tree).map((body) => tokenizer.count(body)));
    expect(counts[0]).not.toBe(counts[1]);
  });

  it('URL-encodes spaces, unicode and reserved characters in the GitHub link', () => {
    expect(githubBlobUrl('acme', 'app', 'abc', '-docs/my spec#1?ü.md')).toBe(
      'https://github.com/acme/app/blob/abc/-docs/my%20spec%231%3F%C3%BC.md',
    );
  });

  it('the save body allows 20 attachments and no duplicates', () => {
    const repo_id = '0b0e0000-0000-4000-8000-00000000000a';
    const docs = (n: number) => Array.from({ length: n }, (_, i) => ({ repo_id, path: `${i}.md` }));
    expect(PutContextBody.safeParse({ docs: docs(MAX_ATTACHMENTS) }).success).toBe(true);
    expect(PutContextBody.safeParse({ docs: docs(MAX_ATTACHMENTS + 1) }).success).toBe(false);
    const twice = [{ repo_id, path: 'a.md' }, { repo_id: repo_id.toUpperCase(), path: 'a.md' }];
    expect(PutContextBody.safeParse({ docs: twice }).success).toBe(false);
  });
});
