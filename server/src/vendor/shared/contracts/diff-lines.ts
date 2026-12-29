/**
 * Line rules of a unified-diff patch (SPEC-07, "Line targets"), shared by the
 * server, which picks PR Brief targets, and the diff viewer, which numbers and
 * finds rows. Pure and without imports; the client copy is identical.
 *
 * A row shows one number: the new-side number, or the old-side number for a
 * deleted row. A number alone finds at most one target.
 */

export interface DiffRow {
  /** `meta` is a note such as "\ No newline at end of file": it has no number. */
  kind: 'add' | 'del' | 'ctx' | 'hunk' | 'meta';
  text: string;
  oldNo?: number;
  newNo?: number;
}

/** Line numbers from `start` to `end`, both included. */
export interface LineRange {
  start: number;
  end: number;
}

/** The numbers of one file's patch that decide a target. No patch text. */
export interface LineFacts {
  /** New-side numbers of added rows. */
  added: LineRange[];
  /** Numbers of deleted rows that no other row shows. */
  deleted: LineRange[];
  /** Numbers of deleted rows that a context row (not an added one) shows too. */
  ambiguous: LineRange[];
}

export type FocusLine =
  | { kind: 'kept'; line: number }
  | { kind: 'moved'; line: number }
  | { kind: 'omitted'; reason: 'ambiguous_line' | 'no_usable_line' };

const HUNK_HEADER_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Parse one file's patch into rows with old and new line numbers. */
export function parseDiffRows(patch: string | null | undefined): DiffRow[] {
  if (!patch) return [];
  const raws = patch.split('\n');
  // A trailing newline is not a row: a blank context line is a single space.
  if (raws[raws.length - 1] === '') raws.pop();
  const rows: DiffRow[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (const raw of raws) {
    if (raw.startsWith('@@')) {
      const header = raw.match(HUNK_HEADER_RE);
      if (header) {
        oldNo = Number(header[1]);
        newNo = Number(header[2]);
      }
      rows.push({ kind: 'hunk', text: raw });
    } else if (raw.startsWith('\\')) {
      rows.push({ kind: 'meta', text: raw });
    } else if (raw.startsWith('+')) {
      rows.push({ kind: 'add', text: raw.slice(1), newNo });
      newNo++;
    } else if (raw.startsWith('-')) {
      rows.push({ kind: 'del', text: raw.slice(1), oldNo });
      oldNo++;
    } else {
      rows.push({ kind: 'ctx', text: raw.slice(raw.startsWith(' ') ? 1 : 0), oldNo, newNo });
      oldNo++;
      newNo++;
    }
  }
  return rows;
}

/** The number a row shows, if it shows one. */
function displayedNumber(row: DiffRow): number | undefined {
  return row.newNo ?? row.oldNo;
}

/** Sorted numbers without repeats, as ranges of consecutive numbers. */
export function numberRanges(numbers: Iterable<number>): LineRange[] {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const ranges: LineRange[] = [];
  for (const n of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && n === last.end + 1) last.end = n;
    else ranges.push({ start: n, end: n });
  }
  return ranges;
}

export function lineFacts(patch: string | null | undefined): LineFacts {
  const rows = parseDiffRows(patch);
  const added = new Set<number>();
  const shown = new Map<number, number>();
  for (const row of rows) {
    const n = displayedNumber(row);
    if (n === undefined) continue;
    shown.set(n, (shown.get(n) ?? 0) + 1);
    if (row.kind === 'add' && n >= 1) added.add(n);
  }
  const deleted: number[] = [];
  const ambiguous: number[] = [];
  for (const row of rows) {
    const n = row.oldNo;
    if (row.kind !== 'del' || n === undefined || n < 1 || added.has(n)) continue;
    (shown.get(n) === 1 ? deleted : ambiguous).push(n);
  }
  return { added: numberRanges(added), deleted: numberRanges(deleted), ambiguous: numberRanges(ambiguous) };
}

/** Numbers a Review focus item can point at, as ranges. */
export function usableRanges(facts: LineFacts): LineRange[] {
  const ranges = [...facts.added, ...facts.deleted].sort((a, b) => a.start - b.start);
  const merged: LineRange[] = [];
  for (const { start, end } of ranges) {
    const last = merged[merged.length - 1];
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end);
    else merged.push({ start, end });
  }
  return merged;
}

const inRanges = (ranges: LineRange[], n: number): boolean => ranges.some((r) => n >= r.start && n <= r.end);

/** What the model's line number becomes (SPEC-07 AC-50 to AC-54). */
export function resolveFocusLine(facts: LineFacts, line: number): FocusLine {
  if (inRanges(facts.added, line) || inRanges(facts.deleted, line)) return { kind: 'kept', line };
  if (inRanges(facts.ambiguous, line)) return { kind: 'omitted', reason: 'ambiguous_line' };
  let nearest: number | null = null;
  // Ranges ascend, so on a tie the lower number, found first, stays.
  for (const { start, end } of facts.added) {
    const candidate = line < start ? start : end;
    if (nearest === null || Math.abs(candidate - line) < Math.abs(nearest - line)) nearest = candidate;
  }
  return nearest === null ? { kind: 'omitted', reason: 'no_usable_line' } : { kind: 'moved', line: nearest };
}

/**
 * Index of the row an opened address points at: the added row with that number,
 * else the only row showing it, else null.
 */
export function findTargetRow(rows: DiffRow[], line: number): number | null {
  const showing: number[] = [];
  for (const [index, row] of rows.entries()) {
    if (displayedNumber(row) !== line) continue;
    if (row.kind === 'add') return index;
    showing.push(index);
  }
  return showing.length === 1 ? showing[0]! : null;
}
