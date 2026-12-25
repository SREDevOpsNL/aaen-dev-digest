import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findTargetRow,
  lineFacts,
  numberRanges,
  parseDiffRows,
  resolveFocusLine,
  usableRanges,
} from '@devdigest/shared';

// The same table runs in client/src/lib/diff-lines.test.ts.

/** New side 10..14: 10 context, 11 and 12 added, 13 and 14 context. Old 11 deleted. */
const MIXED = ['@@ -10,4 +10,5 @@', ' a', '-gone', '+one', '+two', ' b', ' c'].join('\n');
/** Deleted rows show 1, 2, 3; no other row shows them. */
const REMOVED = ['@@ -1,3 +0,0 @@', '-a', '-b', '-c'].join('\n');
/** Old 5 is deleted while a context row also shows 5; one added row at 20. */
const AMBIGUOUS = ['@@ -1,6 +5,1 @@', ' kept', '@@ -5,2 +19,3 @@', '-old five', ' ctx', '+added'].join('\n');
/** Added rows at 3 and 7, so 5 is equally far from both. */
const TIE = ['@@ -1,5 +1,7 @@', ' a', ' b', '+c', ' d', ' e', ' f', '+g'].join('\n');
/** The old file had no final newline. */
const NO_NEWLINE = ['@@ -1,2 +1,3 @@', ' a', '-b', '\\ No newline at end of file', '+b', '+c'].join('\n');

describe('line targets (SPEC-07, Line targets)', () => {
  it.each([
    { name: 'an added row', patch: MIXED, line: 12, expected: { kind: 'kept', line: 12 } },
    { name: 'an added row that a deleted row shows too', patch: MIXED, line: 11, expected: { kind: 'kept', line: 11 } },
    { name: 'a deleted row only (fully deleted file)', patch: REMOVED, line: 2, expected: { kind: 'kept', line: 2 } },
    { name: 'a deleted and a context row', patch: AMBIGUOUS, line: 5, expected: { kind: 'omitted', reason: 'ambiguous_line' } },
    { name: 'a context row moves to the nearest added row', patch: MIXED, line: 14, expected: { kind: 'moved', line: 12 } },
    { name: 'a number outside the patch moves to the nearest added row', patch: MIXED, line: 900, expected: { kind: 'moved', line: 12 } },
    { name: 'zero moves to the nearest added row', patch: MIXED, line: 0, expected: { kind: 'moved', line: 11 } },
    { name: 'a tie goes to the lower number', patch: TIE, line: 5, expected: { kind: 'moved', line: 3 } },
    { name: 'no added row', patch: REMOVED, line: 40, expected: { kind: 'omitted', reason: 'no_usable_line' } },
    { name: 'no patch', patch: null, line: 1, expected: { kind: 'omitted', reason: 'no_usable_line' } },
  ])('$name', ({ patch, line, expected }) => {
    expect(resolveFocusLine(lineFacts(patch), line)).toEqual(expected);
  });

  it('keeps usable lines as ranges and leaves ambiguous numbers out', () => {
    expect(usableRanges(lineFacts(MIXED))).toEqual([{ start: 11, end: 12 }]);
    expect(usableRanges(lineFacts(REMOVED))).toEqual([{ start: 1, end: 3 }]);
    expect(usableRanges(lineFacts(AMBIGUOUS))).toEqual([{ start: 20, end: 20 }]);
    expect(lineFacts(AMBIGUOUS).ambiguous).toEqual([{ start: 5, end: 5 }]);
    expect(usableRanges(lineFacts(null))).toEqual([]);
  });

  it('turns numbers into sorted ranges without repeats', () => {
    expect(numberRanges([9, 3, 4, 3, 5])).toEqual([
      { start: 3, end: 5 },
      { start: 9, end: 9 },
    ]);
  });

  it('gives the "no newline" marker no number and moves no counter', () => {
    expect(parseDiffRows(NO_NEWLINE).map((r) => [r.kind, r.oldNo, r.newNo])).toEqual([
      ['hunk', undefined, undefined],
      ['ctx', 1, 1],
      ['del', 2, undefined],
      ['meta', undefined, undefined],
      ['add', undefined, 2],
      ['add', undefined, 3],
    ]);
  });

  it('does not read a trailing newline as a row', () => {
    expect(parseDiffRows(`${REMOVED}\n`)).toEqual(parseDiffRows(REMOVED));
  });

  it('finds the row of an opened address', () => {
    const rows = parseDiffRows(MIXED);
    const text = (line: number) => {
      const index = findTargetRow(rows, line);
      return index === null ? null : `${rows[index]!.kind} ${rows[index]!.text}`;
    };
    expect(text(11)).toBe('add one'); // over the deleted row with the same number
    expect(text(13)).toBe('ctx b');
    expect(text(99)).toBeNull();
    // A deleted and a context row both show 5: no single target.
    expect(findTargetRow(parseDiffRows(AMBIGUOUS), 5)).toBeNull();
    expect(findTargetRow(parseDiffRows(REMOVED), 2)).toBe(2);
  });

  it('is the same file in both packages', () => {
    const file = 'src/vendor/shared/contracts/diff-lines.ts';
    expect(readFileSync(path.resolve(__dirname, '../../client', file), 'utf8')).toBe(
      readFileSync(path.resolve(__dirname, '..', file), 'utf8'),
    );
  });
});
