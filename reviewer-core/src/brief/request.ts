/**
 * Build the PR Brief request within its token budget (SPEC-07, Budget). Pure:
 * every input arrives resolved and the token counter is passed in.
 *
 * Files are paths, counts and line ranges only. No field can carry patch text,
 * so no diff code can reach the prompt. Review findings have no field either.
 *
 * Every input is untrusted and goes inside a fence with a constant label. The
 * same inputs give the same request: no clock, no randomness, and every sort
 * compares code units, never a locale.
 */
import {
  PrBriefAnswer,
  usableRanges,
  type BlastRadiusResponse,
  type BriefCut,
  type ChatMessage,
  type IntentAnalysis,
  type LineFacts,
  type LineRange,
} from '@devdigest/shared';
import { wrapUntrusted } from '../prompt.js';
import { toJsonSchema } from '../llm/structured.js';
import { BRIEF_SCHEMA_NAME, BRIEF_SYSTEM_PROMPT } from './prompt.js';

/** Maximum tokens per part, each including its heading and fence (SPEC-07, Budget). */
export interface BriefBudget {
  /** The whole request: instructions, response schema and every input. */
  total: number;
  /** Instructions and response schema: fixed text, kept within this by a test. */
  instructions: number;
  title: number;
  description: number;
  issue: number;
  issueTitle: number;
  intent: number;
  blast: number;
  files: number;
  documents: number;
}

export const BRIEF_BUDGET: BriefBudget = {
  total: 8_000,
  instructions: 1_500,
  title: 200,
  description: 1_500,
  issue: 1_000,
  issueTitle: 200,
  intent: 800,
  blast: 800,
  files: 2_000,
  documents: 3_000,
};

export const BRIEF_MAX_SYMBOLS = 10;
export const BRIEF_MAX_CALLERS = 5;
export const BRIEF_MAX_RANGES = 10;

/** A changed file of the PR: facts computed from its patch, never its text. */
export interface BriefFileFact {
  path: string;
  additions: number;
  deletions: number;
  lines: LineFacts;
}

export interface BriefRequestInput {
  title: string;
  description?: string | null;
  issue?: { title: string; body?: string | null } | null;
  /** A fresh intent; its unverified statements are never sent. */
  intent?: IntentAnalysis | null;
  /** Usable blast data only; pass null when there is none. */
  blast?: BlastRadiusResponse | null;
  /** The files DevDigest holds for the PR. */
  files: BriefFileFact[];
  /** How many files the PR has, when it can be more than were loaded. */
  filesTotal: number;
  /** Project documents, in the order they are tried. */
  documents?: { path: string; content: string }[];
}

export type CountTokens = (text: string) => number;

export interface BriefRequest {
  messages: ChatMessage[];
  cuts: BriefCut[];
  /** Files a risk may name: every PR file and the files of the blast data sent. */
  riskFiles: Set<string>;
  /** Paths of the documents sent, in order. */
  documents: string[];
  /** Tokens of the messages and the response schema. */
  tokens: number;
}

/** The request does not fit the budget even after every allowed cut (AC-43). */
export class BriefTooLargeError extends Error {
  constructor() {
    super('The PR brief request does not fit its token budget');
    this.name = 'BriefTooLargeError';
  }
}

/**
 * Code points looked at per token of a maximum, before counting. It bounds the
 * work on a huge input; ordinary text is about 4 characters a token.
 */
const CODE_POINTS_PER_TOKEN = 8;
const SHORTENED = ' (shortened: the end was removed)';

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const uniqueSorted = (values: string[]): string[] => [...new Set(values)].sort(byCodeUnit);

/** The first `max` code points of `text`, without reading the rest. */
function firstCodePoints(text: string, max: number): string {
  let end = 0;
  let count = 0;
  for (const char of text) {
    if (count++ === max) break;
    end += char.length;
  }
  return text.slice(0, end);
}

/**
 * Counting the same long text again after every small change is what made a
 * hostile request block the process for seconds. So a text is counted in
 * segments of up to `SEGMENT_CHARS`, each distinct one once. A segment ends
 * after a newline that is followed by a visible character, where the tokenizer
 * starts a new token anyway; a line longer than a segment is cut inside.
 *
 * The sum of the segments is only an estimate of the whole count, off by at most
 * a margin: `LINE_MARGIN` tokens for each segment that starts a line (a counter
 * may round each one) and `CUT_MARGIN` for each cut inside a line (a token, or a
 * long run, cut in two). The estimate decides only outside that margin. Inside
 * it, and before accepting a text with a cut line, the whole text is counted.
 */
const SEGMENT_CHARS = 1_024;
const LINE_MARGIN = 1;
const CUT_MARGIN = 32;

interface Segment {
  text: string;
  margin: number;
}

/** Where the last line that ends in `(from, to]` ends; `from` when none does. */
function lastLineEnd(text: string, from: number, to: number): number {
  let newline = text.lastIndexOf('\n', to - 1);
  while (newline >= from && /\s/.test(text.charAt(newline + 1))) {
    newline = newline > 0 ? text.lastIndexOf('\n', newline - 1) : -1;
  }
  return newline >= from ? newline + 1 : from;
}

/** Lazily, so that a text far over its maximum is not read to its end. */
function* segmentsOf(text: string): Generator<Segment> {
  let from = 0;
  let margin = LINE_MARGIN;
  while (text.length - from > SEGMENT_CHARS) {
    let to = lastLineEnd(text, from, from + SEGMENT_CHARS);
    let next = LINE_MARGIN;
    if (to === from) {
      // Never between the two halves of a code point.
      const code = text.charCodeAt(from + SEGMENT_CHARS - 1);
      to = from + SEGMENT_CHARS - (code >= 0xd800 && code <= 0xdbff ? 1 : 0);
      next = CUT_MARGIN;
    }
    yield { text: text.slice(from, to), margin };
    from = to;
    margin = next;
  }
  if (from < text.length) yield { text: text.slice(from), margin };
}

/** Whether `count(text) <= max`. */
type Fits = (text: string, max: number) => boolean;

interface Segmented {
  segments: Map<string, { times: number; margin: number }>;
  /** The real count of the whole text. */
  tokens: number;
}

function createMeter(countTokens: CountTokens) {
  const known = new Map<string, number>();
  /** The counter, asked once per distinct text. */
  const count = (text: string): number => {
    let tokens = known.get(text);
    if (tokens === undefined) known.set(text, (tokens = countTokens(text)));
    return tokens;
  };

  /**
   * A `Fits` for one series of similar texts. It remembers the last text it had
   * to count whole, so that the next one is estimated from that real count and
   * the few segments that differ, with a margin for those alone.
   */
  const fitter = (): Fits => {
    let last: Segmented | null = null;
    return (text, max) => {
      const segments: Segmented['segments'] = new Map();
      let sum = 0;
      let margin = 0;
      let cut = false;
      for (const segment of segmentsOf(text)) {
        sum += count(segment.text);
        margin += segment.margin;
        cut ||= segment.margin === CUT_MARGIN;
        // Too long whatever follows: leave the rest unread.
        if (sum - margin > max) return false;
        const seen = segments.get(segment.text);
        if (seen) seen.times += 1;
        else segments.set(segment.text, { times: 1, margin: segment.margin });
      }
      if (!cut && sum + margin <= max) return true;

      if (last) {
        let estimate = last.tokens;
        let changed = 0;
        for (const key of new Set([...segments.keys(), ...last.segments.keys()])) {
          const now = segments.get(key);
          const before = last.segments.get(key);
          const difference = (now?.times ?? 0) - (before?.times ?? 0);
          if (difference === 0) continue;
          estimate += difference * count(key);
          changed += Math.abs(difference) * (now ?? before)!.margin;
        }
        // One more for the boundary the change leaves behind.
        if (estimate - changed - LINE_MARGIN > max) return false;
        if (!cut && estimate + changed + LINE_MARGIN <= max) return true;
      }
      last = { segments, tokens: count(text) };
      return last.tokens <= max;
    };
  };

  return { count, fitter };
}

/**
 * The longest prefix of `text`, cut on code points, whose rendering fits `max`
 * tokens. Null when not even one code point fits.
 */
function fitText(
  text: string,
  max: number,
  render: (prefix: string, shortened: boolean) => string,
  fits: Fits,
): { block: string; shortened: boolean } | null {
  if (max <= 0) return null;
  const candidate = firstCodePoints(text, max * CODE_POINTS_PER_TOKEN);
  if (candidate.length === text.length) {
    const block = render(text, false);
    if (fits(block, max)) return { block, shortened: false };
  }
  const points = Array.from(candidate);
  let low = 1;
  let high = points.length;
  let best: string | null = null;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const block = render(points.slice(0, middle).join(''), true);
    if (fits(block, max)) {
      best = block;
      low = middle + 1;
    } else high = middle - 1;
  }
  return best === null ? null : { block: best, shortened: true };
}

/**
 * The fewest items to drop, out of `total`, for the rendering to fit, found by
 * bisection so that a long list is not rendered once per item. `total` when
 * even dropping everything does not fit.
 */
function fewestToDrop(total: number, fits: (dropped: number) => boolean): number {
  if (fits(0)) return 0;
  let low = 1;
  let high = total;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (fits(middle)) high = middle;
    else low = middle + 1;
  }
  return Math.min(low, total);
}

const section = (heading: string, label: string, content: string): string =>
  `${heading}\n${wrapUntrusted(label, content)}`;

const shortenedCut = (part: BriefCut['part'], item: string | null = null): BriefCut => ({
  part,
  action: 'shortened',
  item,
  count: null,
});

function countedCut(part: BriefCut['part'], action: 'omitted' | 'skipped', item: string, count: number): BriefCut[] {
  return count > 0 ? [{ part, action, item, count }] : [];
}

interface Part {
  block: string | null;
  cuts: BriefCut[];
}

const EMPTY_PART: Part = { block: null, cuts: [] };

/** Title or description: the end is removed. */
function textPart(
  part: 'title' | 'description',
  heading: string,
  label: string,
  text: string,
  max: number,
  fits: Fits,
): Part {
  if (!text.trim()) return EMPTY_PART;
  const fitted = fitText(
    text,
    max,
    (prefix, shortened) => section(`${heading}${shortened ? SHORTENED : ''}`, label, prefix),
    fits,
  );
  if (!fitted) return { block: null, cuts: [{ part, action: 'omitted', item: null, count: null }] };
  return { block: fitted.block, cuts: fitted.shortened ? [shortenedCut(part)] : [] };
}

/** The linked issue: the title is kept, the end of the text is removed. */
function issuePart(input: BriefRequestInput, max: number, titleMax: number, fits: Fits): Part {
  if (!input.issue) return EMPTY_PART;
  const title = fitText(input.issue.title, titleMax, (prefix) => prefix, fits);
  const body = input.issue.body ?? '';
  const titleCut = title?.shortened ? [shortenedCut('issue', 'title')] : [];
  const render = (text: string, shortened: boolean) =>
    section(
      `## Linked issue${shortened ? SHORTENED : ''}`,
      'linked-issue',
      `Title: ${title?.block ?? ''}${text ? `\n\n${text}` : ''}`,
    );
  const fitted = body ? fitText(body, max, render, fits) : null;
  if (fitted) return { block: fitted.block, cuts: [...titleCut, ...(fitted.shortened ? [shortenedCut('issue', 'text')] : [])] };
  const alone = render('', body !== '');
  if (fits(alone, max)) {
    return { block: alone, cuts: [...titleCut, ...(body ? [shortenedCut('issue', 'text')] : [])] };
  }
  return { block: null, cuts: [{ part: 'issue', action: 'omitted', item: null, count: null }] };
}

/** Intent lists, in the order their statements are dropped to fit. */
const INTENT_LISTS = [
  { item: 'out_of_scope', heading: 'Out of scope' },
  { item: 'in_scope', heading: 'In scope' },
  { item: 'supported_points', heading: 'Supported by the changes' },
  { item: 'discrepancies', heading: 'Discrepancies' },
] as const;

const INTENT_SHOWN = ['supported_points', 'in_scope', 'out_of_scope', 'discrepancies'] as const;

function intentPart(intent: IntentAnalysis, max: number, fits: Fits): Part {
  const clip = (text: string) => firstCodePoints(text, max * CODE_POINTS_PER_TOKEN);
  const statement = (text: string, prefix = '') => {
    const sent = clip(text);
    return { text: `${prefix}${sent}`, clipped: sent.length < text.length };
  };
  const all: Record<(typeof INTENT_LISTS)[number]['item'], ReturnType<typeof statement>[]> = {
    out_of_scope: intent.out_of_scope.map((text) => statement(text)),
    in_scope: intent.in_scope.map((text) => statement(text)),
    supported_points: intent.supported_points.map((point) => statement(point.statement)),
    discrepancies: intent.discrepancies.map((d) => statement(d.statement, `${d.kind}: `)),
  };
  const lists = {
    out_of_scope: all.out_of_scope.map((s) => s.text),
    in_scope: all.in_scope.map((s) => s.text),
    supported_points: all.supported_points.map((s) => s.text),
    discrepancies: all.discrepancies.map((s) => s.text),
  };
  const total = INTENT_LISTS.reduce((sum, { item }) => sum + lists[item].length, 0);
  /** Items of each list that stay after dropping `dropped` statements. */
  const kept = (dropped: number) => {
    let left = dropped;
    return INTENT_LISTS.map(({ item, heading }) => {
      const removed = Math.min(left, lists[item].length);
      left -= removed;
      return { item, heading, items: lists[item].slice(0, lists[item].length - removed), removed };
    });
  };
  const render = (dropped: number, purpose: string, shortened: boolean) => {
    const remaining = kept(dropped);
    // Shown in reading order (AC-24), which is not the drop order.
    const statements = INTENT_SHOWN.map((shown) => remaining.find((list) => list.item === shown)!)
      .flatMap(({ heading, items }) => (items.length ? [`${heading}:`, ...items.map((s) => `- ${s}`)] : []));
    return section(
      `## Intent (derived earlier by a model, unverified)${shortened ? ' (purpose shortened)' : ''}`,
      'intent',
      [`Purpose: ${purpose}`, `Confidence: ${intent.confidence}`, ...statements].join('\n'),
    );
  };
  const purpose = clip(intent.claimed_purpose);
  const clipped = purpose.length < intent.claimed_purpose.length;
  const dropped = fewestToDrop(total, (n) => fits(render(n, purpose, clipped), max));
  const cuts = kept(dropped).flatMap(({ item, items, removed }) => [
    ...countedCut('intent', 'omitted', item, removed),
    // Only a statement that is sent: a dropped one is already counted.
    ...(all[item].slice(0, items.length).some((s) => s.clipped) ? [shortenedCut('intent', item)] : []),
  ]);
  const block = render(dropped, purpose, clipped);
  if (fits(block, max)) {
    return { block, cuts: clipped ? [...cuts, shortenedCut('intent', 'purpose')] : cuts };
  }
  const fitted = fitText(purpose, max, (prefix, shortened) => render(dropped, prefix, shortened), fits);
  return fitted
    ? { block: fitted.block, cuts: [...cuts, shortenedCut('intent', 'purpose')] }
    : { block: null, cuts: [{ part: 'intent', action: 'omitted', item: null, count: null }] };
}

/** Blast lists, in the order their entries are dropped to fit. */
const BLAST_DROP_ORDER = ['unindexed_files', 'cron_jobs', 'endpoints', 'callers', 'symbols'] as const;

interface BlastPart extends Part {
  /** Files named by the entries that were sent. */
  files: string[];
}

function blastPart(blast: BlastRadiusResponse, max: number, fits: Fits): BlastPart {
  const name = (text: string) => firstCodePoints(text, 200);
  const downstream = new Map(blast.downstream.map((d) => [`${d.file}\0${d.symbol}`, d]));
  // Changed symbols nobody calls count as symbols with no callers.
  const all = [
    ...downstream.values(),
    ...blast.changed_symbols
      .filter((s) => !downstream.has(`${s.file}\0${s.name}`))
      .map((s) => ({ symbol: s.name, file: s.file, callers: [], callers_total: 0, crons_affected: [] })),
  ].sort((a, b) => b.callers_total - a.callers_total || byCodeUnit(a.file, b.file) || byCodeUnit(a.symbol, b.symbol));
  const symbols = all.slice(0, BRIEF_MAX_SYMBOLS).map((d) => ({
    name: d.symbol,
    file: d.file,
    total: d.callers_total,
    callers: d.callers.slice(0, BRIEF_MAX_CALLERS),
  }));
  const lists = {
    unindexed_files: uniqueSorted(blast.files_not_indexed),
    cron_jobs: uniqueSorted(blast.downstream.flatMap((d) => d.crons_affected)),
    endpoints: uniqueSorted(blast.endpoints_affected),
  };
  const sizes: Record<(typeof BLAST_DROP_ORDER)[number], number> = {
    unindexed_files: lists.unindexed_files.length,
    cron_jobs: lists.cron_jobs.length,
    endpoints: lists.endpoints.length,
    callers: symbols.reduce((sum, s) => sum + s.callers.length, 0),
    symbols: symbols.length,
  };
  const removedBy = (dropped: number) => {
    let left = dropped;
    const removed = { ...sizes };
    for (const key of BLAST_DROP_ORDER) {
      removed[key] = Math.min(left, sizes[key]);
      left -= removed[key];
    }
    return removed;
  };

  const callersTotal = Math.max(blast.totals.callers, all.reduce((sum, d) => sum + d.callers_total, 0));
  const symbolsTotal = Math.max(blast.totals.symbols, all.length);
  const partial = blast.reason === 'index_partial' || blast.index?.status === 'partial';
  const heading = [
    '## Blast radius (from the repository index)',
    ...(partial ? ['The index is partial: this data is incomplete and can miss callers.'] : []),
    `Totals: ${symbolsTotal} changed symbols, ${blast.totals.callers} callers ` +
      `(${blast.totals.test_callers} in tests) in ${blast.totals.caller_files} files, ` +
      `${blast.totals.endpoints} endpoints.`,
  ].join('\n');

  const shown = (dropped: number) => {
    const removed = removedBy(dropped);
    let callersLeft = sizes.callers - removed.callers;
    const keptSymbols = symbols.slice(0, symbols.length - removed.symbols).map((s) => {
      const callers = s.callers.slice(0, Math.max(callersLeft, 0));
      callersLeft -= callers.length;
      return { ...s, callers };
    });
    const list = (key: 'unindexed_files' | 'cron_jobs' | 'endpoints') =>
      lists[key].slice(0, lists[key].length - removed[key]);
    return {
      removed,
      symbols: keptSymbols,
      endpoints: list('endpoints'),
      cron_jobs: list('cron_jobs'),
      unindexed_files: list('unindexed_files'),
    };
  };
  const render = (dropped: number) => {
    const view = shown(dropped);
    const more = (n: number) => (n > 0 ? [`(${n} more not shown)`] : []);
    const listed = (title: string, items: string[], removed: number) =>
      items.length || removed ? [`${title}:`, ...items.map((item) => `- ${item}`), ...more(removed)] : [];
    const lines = [
      ...listed(
        'Symbols with the most callers',
        view.symbols.map((s) => {
          const at = s.callers.map((c) => `${c.file}:${c.line}`).join(', ');
          const hidden = s.total - s.callers.length;
          return `${name(s.name)} (${s.file}), ${s.total} callers${at ? `: ${at}` : ''}${hidden > 0 ? ` (${hidden} not shown)` : ''}`;
        }),
        symbolsTotal - view.symbols.length,
      ),
      ...listed('Affected endpoints', view.endpoints.map(name), view.removed.endpoints),
      ...listed('Cron jobs', view.cron_jobs.map(name), view.removed.cron_jobs),
      ...listed('Changed files that are not indexed', view.unindexed_files, view.removed.unindexed_files),
    ];
    return lines.length ? section(heading, 'blast-radius', lines.join('\n')) : heading;
  };

  const total = BLAST_DROP_ORDER.reduce((sum, key) => sum + sizes[key], 0);
  // The totals stay whatever the maximum is.
  const dropped = fewestToDrop(total, (n) => fits(render(n), max));
  const view = shown(dropped);
  const sentCallers = view.symbols.reduce((sum, s) => sum + s.callers.length, 0);
  const omitted = {
    unindexed_files: view.removed.unindexed_files,
    cron_jobs: view.removed.cron_jobs,
    endpoints: view.removed.endpoints,
    callers: callersTotal - sentCallers,
    symbols: symbolsTotal - view.symbols.length,
  };
  // Only a name that is sent: a dropped one is already counted.
  const shortened = [...view.symbols.map((s) => s.name), ...view.endpoints, ...view.cron_jobs].some(
    (text) => name(text) !== text,
  );
  return {
    block: render(dropped),
    cuts: [
      ...BLAST_DROP_ORDER.flatMap((key) => countedCut('blast', 'omitted', key, omitted[key])),
      ...(shortened ? [shortenedCut('blast', 'names')] : []),
    ],
    files: [
      ...view.symbols.flatMap((s) => [s.file, ...s.callers.map((c) => c.file)]),
      ...view.unindexed_files,
    ],
  };
}

const rangeText = ({ start, end }: LineRange) => (start === end ? `${start}` : `${start}-${end}`);

interface FileLine {
  text: string;
  /** Ranges beyond the limit, left out of the line. */
  hiddenRanges: number;
}

/** Files with a usable line first, then most changed lines, then path. */
function fileLines(files: BriefFileFact[]): FileLine[] {
  return files
    .map((file) => ({ file, ranges: usableRanges(file.lines) }))
    .sort(
      (a, b) =>
        Number(b.ranges.length > 0) - Number(a.ranges.length > 0) ||
        b.file.additions + b.file.deletions - (a.file.additions + a.file.deletions) ||
        byCodeUnit(a.file.path, b.file.path),
    )
    .map(({ file, ranges }) => {
      const hiddenRanges = Math.max(ranges.length - BRIEF_MAX_RANGES, 0);
      const usable = ranges.length
        ? `usable lines: ${ranges.slice(0, BRIEF_MAX_RANGES).map(rangeText).join(', ')}` +
          (hiddenRanges ? ` (and ${hiddenRanges} more ranges)` : '')
        : 'no usable line: do not choose it for Review focus';
      return { text: `- ${file.path} (+${file.additions} -${file.deletions}), ${usable}`, hiddenRanges };
    });
}

function renderFiles(lines: FileLine[], loaded: number, total: number): string {
  const heading = [
    '## Changed files',
    ...(total > loaded ? [`DevDigest loaded ${loaded} of ${total} files of this PR.`] : []),
    'Each line: path, added and deleted line counts, usable line numbers.',
  ].join('\n');
  return lines.length ? section(heading, 'changed-files', lines.map((l) => l.text).join('\n')) : heading;
}

/** A file that does not fit is skipped; later ones are still tried. */
function fitFiles(input: BriefRequestInput, max: number, fits: Fits): FileLine[] {
  const kept: FileLine[] = [];
  for (const line of fileLines(input.files)) {
    if (fits(renderFiles([...kept, line], input.files.length, input.filesTotal), max)) kept.push(line);
  }
  return kept;
}

function fileCuts(input: BriefRequestInput, sent: FileLine[]): BriefCut[] {
  const ranges = sent.reduce((sum, line) => sum + line.hiddenRanges, 0);
  return [
    ...countedCut('files', 'omitted', 'ranges', ranges),
    ...countedCut('files', 'skipped', 'files', input.files.length - sent.length),
  ];
}

const documentBlock = (document: { path: string; content: string }): string =>
  wrapUntrusted('project-document', `Path: ${document.path}\n\n${document.content}`);

const documentsSection = (blocks: string[]): string => `## Project documents\n${blocks.join('\n\n')}`;

/** A new `Fits` per series of similar texts. */
type Fitter = () => Fits;

/**
 * Assemble the request. Title, intent and blast are fitted to their maximum;
 * then, while the total is too large, the issue text, the description and the
 * files from the end of their list are cut; documents come last, whole or not
 * at all, in the room that is left. `withinLimits` says whether the real counts
 * of the parts and of the whole agree with what `fitter` decided. Null when an
 * estimate rejects a total whose real count leaves nothing to shrink.
 */
function assemble(
  input: BriefRequestInput,
  budget: BriefBudget,
  count: CountTokens,
  fitter: Fitter,
): { request: BriefRequest; withinLimits: () => boolean } | null {
  const schema = JSON.stringify(toJsonSchema(PrBriefAnswer, BRIEF_SCHEMA_NAME).schema);
  const fixed = count(BRIEF_SYSTEM_PROMPT) + count(schema);

  const title = textPart('title', '## PR title', 'pr-title', input.title, budget.title, fitter());
  const fitsDescription = fitter();
  const describe = (max: number) =>
    textPart('description', '## PR description', 'pr-description', input.description ?? '', max, fitsDescription);
  let description = describe(budget.description);
  const fitsIssue = fitter();
  const linkIssue = (max: number) => issuePart(input, max, budget.issueTitle, fitsIssue);
  let issue = linkIssue(budget.issue);
  const intent = input.intent ? intentPart(input.intent, budget.intent, fitter()) : EMPTY_PART;
  const blast = input.blast ? blastPart(input.blast, budget.blast, fitter()) : { ...EMPTY_PART, files: [] };
  let files = fitFiles(input, budget.files, fitter());

  const user = (documents: string[]) =>
    [
      title.block,
      description.block,
      issue.block,
      intent.block,
      blast.block,
      renderFiles(files, input.files.length, input.filesTotal),
      documents.length ? documentsSection(documents) : null,
    ]
      .filter((block): block is string => block !== null)
      .join('\n\n');
  /** The real count of the whole request. */
  const size = (documents: string[]) => fixed + count(user(documents));
  const fitsTotal = fitter();
  const fitsAll = (documents: string[]) => fitsTotal(user(documents), budget.total - fixed);

  // AC-42: the issue text, then the description, each shrunk until it fits or is
  // gone. Each step must lower the maximum, or the loop would not end.
  for (let max = budget.issue; issue.block !== null && !fitsAll([]); ) {
    const next = count(issue.block) - (size([]) - budget.total);
    if (next >= max) return null;
    issue = linkIssue((max = next));
  }
  for (let max = budget.description; description.block !== null && !fitsAll([]); ) {
    const next = count(description.block) - (size([]) - budget.total);
    if (next >= max) return null;
    description = describe((max = next));
  }
  while (files.length && !fitsAll([])) files = files.slice(0, -1);
  if (!fitsAll([])) throw new BriefTooLargeError();

  const blocks: string[] = [];
  const sent: string[] = [];
  const room = budget.total - size([]);
  const fitsBlock = fitter();
  const fitsSection = fitter();
  let skipped = 0;
  for (const document of input.documents ?? []) {
    const block = documentBlock(document);
    // The block alone first, so that the whole request is not rebuilt for a document that cannot fit.
    const fits =
      fitsBlock(block, Math.min(room, budget.documents)) &&
      fitsSection(documentsSection([...blocks, block]), budget.documents) &&
      fitsAll([...blocks, block]);
    if (fits) {
      blocks.push(block);
      sent.push(document.path);
    } else skipped += 1;
  }

  // AC-39: the final text is counted for real.
  const tokens = size(blocks);
  const parts: [string | null, number][] = [
    [title.block, budget.title],
    [description.block, budget.description],
    [issue.block, budget.issue],
    [intent.block, budget.intent],
    [blast.block, budget.blast],
    [renderFiles(files, input.files.length, input.filesTotal), budget.files],
    [blocks.length ? documentsSection(blocks) : null, budget.documents],
  ];

  return {
    withinLimits: () =>
      tokens <= budget.total && parts.every(([block, max]) => block === null || count(block) <= max),
    request: {
      messages: [
        { role: 'system', content: BRIEF_SYSTEM_PROMPT },
        { role: 'user', content: user(blocks) },
      ],
      cuts: [
        ...title.cuts,
        ...description.cuts,
        ...issue.cuts,
        ...intent.cuts,
        ...blast.cuts,
        ...fileCuts(input, files),
        ...countedCut('documents', 'skipped', 'documents', skipped),
      ],
      riskFiles: new Set([...input.files.map((f) => f.path), ...blast.files]),
      documents: sent,
      tokens,
    },
  };
}

/**
 * Build the request, deciding from estimates. Should a real count ever disagree,
 * which a counter that adds up like a tokenizer does not cause, it is built once
 * more counting every text whole.
 */
export function buildBriefRequest(
  input: BriefRequestInput,
  countTokens: CountTokens,
  budget: BriefBudget = BRIEF_BUDGET,
): BriefRequest {
  const meter = createMeter(countTokens);
  const estimated = assemble(input, budget, meter.count, meter.fitter);
  if (estimated?.withinLimits()) return estimated.request;
  const exact: Fitter = () => (text, max) => meter.count(text) <= max;
  // Never null: with whole counts a rejected total is over, so each step shrinks.
  return assemble(input, budget, meter.count, exact)!.request;
}
