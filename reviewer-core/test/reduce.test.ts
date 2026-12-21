import { describe, it, expect } from 'vitest';
import type { Finding, Review, UnifiedDiff } from '@devdigest/shared';
import { reduceReviews, sliceDiff } from '../src/review/reduce.js';

const finding = (id: string, file = 'src/a.ts'): Finding =>
  ({
    id,
    severity: 'WARNING',
    category: 'bug',
    title: id,
    file,
    start_line: 1,
    end_line: 1,
    rationale: 'r',
    confidence: 0.9,
    kind: 'finding',
  }) as Finding;

const review = (over: Partial<Review>): Review => ({
  verdict: 'approve',
  score: 100,
  summary: '',
  findings: [],
  ...over,
});

describe('reduceReviews', () => {
  it('returns a single partial unchanged', () => {
    const only = review({ verdict: 'comment', score: 41, summary: 's', findings: [finding('f1')] });
    expect(reduceReviews([only])).toBe(only);
  });

  it('concats findings in order, takes the worst verdict, rounded mean score, joined summaries', () => {
    const merged = reduceReviews([
      review({ verdict: 'approve', score: 90, summary: 'first', findings: [finding('f1')] }),
      review({ verdict: 'request_changes', score: 45, summary: '', findings: [finding('f2'), finding('f3')] }),
      review({ verdict: 'comment', score: 60, summary: 'third', findings: [] }),
    ]);

    expect(merged.findings.map((f) => f.id)).toEqual(['f1', 'f2', 'f3']);
    expect(merged.verdict).toBe('request_changes');
    expect(merged.score).toBe(65); // (90 + 45 + 60) / 3 = 65
    expect(merged.summary).toBe('first third'); // empty summary dropped

    // rounding, and comment beats approve
    const rounded = reduceReviews([
      review({ verdict: 'approve', score: 10 }),
      review({ verdict: 'comment', score: 11 }),
    ]);
    expect(rounded.verdict).toBe('comment');
    expect(rounded.score).toBe(11); // 10.5 rounds up
  });
});

describe('sliceDiff', () => {
  const raw = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1 +1 @@',
    '+alpha',
    'diff --git a/src/b.ts b/src/b.ts',
    '--- a/src/b.ts',
    '+++ b/src/b.ts',
    '@@ -1 +1 @@',
    '+beta',
  ].join('\n');
  const file = (path: string) => ({ path, additions: 1, deletions: 0, hunks: [] });
  const diff: UnifiedDiff = { raw, files: [file('src/a.ts'), file('src/b.ts'), file('src/c.ts')] };

  it('returns only the named file section', () => {
    const slice = sliceDiff(diff, 'src/b.ts');
    expect(slice).toContain('+beta');
    expect(slice).not.toContain('+alpha');
    expect(slice.startsWith('diff --git a/src/b.ts b/src/b.ts')).toBe(true);
  });

  it('synthesizes a header when the file is listed but absent from the raw text', () => {
    expect(sliceDiff(diff, 'src/c.ts')).toBe(
      'diff --git a/src/c.ts b/src/c.ts\n--- a/src/c.ts\n+++ b/src/c.ts',
    );
  });

  it('returns the whole raw diff for an unknown path', () => {
    expect(sliceDiff(diff, 'nope.ts')).toBe(raw);
  });
});
