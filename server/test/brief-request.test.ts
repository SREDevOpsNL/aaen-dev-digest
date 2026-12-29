/**
 * The brief request as the server builds it (SPEC-07): the real tokenizer
 * through `countDocumentTokens`, line facts from real patches, and the document
 * order of every enabled agent.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  buildBriefRequest,
  BRIEF_BUDGET,
  BRIEF_SCHEMA_NAME,
  toJsonSchema,
  type BriefRequestInput,
} from '@devdigest/reviewer-core';
import { lineFacts, PrBriefAnswer, type IntentAnalysis } from '@devdigest/shared';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import { byNameThenId, mergeCandidates, buildCandidates } from '../src/modules/project-context/candidates.js';
import { countDocumentTokens } from '../src/modules/project-context/tokens.js';
import { finalInputs } from '../src/modules/brief/helpers.js';

/** The real encoder, unless a test makes its load fail. */
const encoder = vi.hoisted(() => ({ fails: false }));
vi.mock('js-tiktoken', async (importOriginal) => {
  const real = await importOriginal<typeof import('js-tiktoken')>();
  return {
    ...real,
    getEncoding: (...args: Parameters<typeof real.getEncoding>) => {
      if (encoder.fails) throw new Error('no ranks');
      return real.getEncoding(...args);
    },
  };
});

const tokenizer = new TiktokenTokenizer();
const count = (text: string) => countDocumentTokens(tokenizer, text);
count('load the encoder');

/** Deterministic pseudo-random letters, so runs do not collapse into repeats. */
function letters(n: number, seed = 1): string {
  let state = seed;
  return Array.from({ length: n }, () => {
    state = (state * 48271) % 2147483647;
    return String.fromCharCode(0x61 + (state % 26));
  }).join('');
}

const SPECIAL = 'a <|endoftext|> b <|im_start|> c <<|fim_prefix|> ';
/** What GitHub allows in a description or an issue body, as hostile as it gets. */
const HUGE = 65_536;

const intent = (text: string): IntentAnalysis => ({
  claimed_purpose: text,
  supported_points: Array.from({ length: 50 }, () => ({ statement: text, evidence: [] })),
  discrepancies: Array.from({ length: 50 }, () => ({ kind: 'undeclared_change', statement: text, evidence: [] })),
  in_scope: Array.from({ length: 50 }, () => text),
  out_of_scope: Array.from({ length: 50 }, () => text),
  confidence: 'low',
  unverified_statements: [],
});

const patch = (marker: string) =>
  `@@ -1,2 +1,3 @@ ${marker}_HEADER\n context ${marker}_CTX\n+added ${marker}_PATCH\n context`;

const fileFact = (path: string, text: string) => ({ path, additions: 1, deletions: 0, lines: lineFacts(text) });

/** Every input far over its maximum. */
function hostile(text: (seed: number) => string): BriefRequestInput {
  const paths = Array.from({ length: 100 }, (_, i) => `src/${letters(180, i + 2)}/file-${i}.ts`);
  return {
    title: text(1).slice(0, 1_000),
    description: text(2),
    issue: { title: text(3).slice(0, 1_000), body: text(4) },
    intent: intent(text(5).slice(0, 4_000)),
    blast: {
      changed_symbols: paths.map((file) => ({ name: letters(300, 7), file, kind: 'function' })),
      downstream: paths.map((file) => ({
        symbol: letters(300, 8),
        file,
        callers: Array.from({ length: 20 }, (_, line) => ({ name: 'c', file, line, is_test: false })),
        callers_total: 20,
        endpoints_affected: [],
        crons_affected: [letters(300, 9)],
      })),
      summary: '',
      endpoints_affected: paths.map((p) => `GET /${p}`),
      endpoints_in_changed_files: [],
      totals: { symbols: 100, callers: 2_000, test_callers: 0, caller_files: 100, endpoints: 100 },
      truncated: false,
      files_not_indexed: paths,
      pr_files_incomplete: true,
      index: null,
      degraded: false,
      reason: null,
      elapsed_ms: 1,
    },
    files: paths.map((path) => fileFact(path, patch('M'))),
    filesTotal: 3_000,
    documents: Array.from({ length: 40 }, (_, i) => ({ path: `docs/d${i}.md`, content: text(100 + i).slice(0, 9_000) })),
  };
}

const prose = (seed: number) => `${letters(5, seed)} the service records every operation in order. `.repeat(2_000).slice(0, HUGE);

describe('the whole request with the real tokenizer (AC-39, AC-45)', () => {
  it.each([
    ['ordinary text', prose],
    ['special-token text', () => SPECIAL.repeat(HUGE / SPECIAL.length)],
    ['one unbroken letter run', (seed: number) => letters(HUGE, seed)],
  ])('stays within 8,000 tokens with every input far over its maximum: %s', (label, text) => {
    const input = hostile(text);
    const started = performance.now();
    const request = buildBriefRequest(input, count);
    // Reported, never asserted: one synchronous request building.
    console.info(`[brief] built ${label}: ${Math.round(performance.now() - started)} ms, ${request.tokens} tokens`);

    expect(request.tokens).toBeLessThanOrEqual(BRIEF_BUDGET.total);
    // The count is of the final text, not a sum of estimates.
    const final = request.messages.map((m) => count(m.content)).reduce((a, b) => a + b, 0);
    expect(final).toBeLessThanOrEqual(request.tokens);
  }, 120_000);

  it('gives the same bytes and counts before and after another caller counts special-token text', () => {
    const input = hostile((seed) => `${SPECIAL}${prose(seed)}`);
    const before = buildBriefRequest(input, count);
    const exact = tokenizer.count(prose(1));
    // Directly on the shared tokenizer, as the run trace and the repo map do.
    expect(tokenizer.count(SPECIAL)).toBeGreaterThan(Math.ceil(SPECIAL.length / 4));
    const after = buildBriefRequest(input, count);

    expect(after.messages).toEqual(before.messages);
    expect(after.tokens).toBe(before.tokens);
    expect(after.cuts).toEqual(before.cuts);
    expect(tokenizer.count(prose(1))).toBe(exact);
  }, 60_000);

  it('hands the tokenizer a bounded amount of text for a hostile request', () => {
    let characters = 0;
    buildBriefRequest(
      hostile((seed) => letters(HUGE, seed)),
      (text) => {
        characters += text.length;
        return count(text);
      },
    );
    // Counting every candidate whole took about 2.7 million, seconds of blocked process.
    expect(characters).toBeLessThan(800_000);
  }, 60_000);

  // What lets the engine add up separate counts of a text instead of counting it again.
  it('counts a text cut after a newline before a visible character as the sum of its pieces', () => {
    const lines = [
      '## Heading',
      '- src/a.ts (+1 -0), usable lines: 2-4',
      `${'-'.repeat(60)}   `,
      '',
      '',
      `<untrusted source="x">${letters(90, 3)}`,
      `${SPECIAL} é 漢字 🙂 ...!!!`,
      `${' '.repeat(40)}indented`,
      `ends with a long run ${'='.repeat(50)}`,
      '</untrusted>',
    ];
    const text = [...lines, ...lines.reverse()].join('\n');
    const pieces = text.split(/(?<=\n)(?=\S)/);
    expect(pieces.length).toBeGreaterThan(10);
    expect(pieces.reduce((sum, piece) => sum + count(piece), 0)).toBe(count(text));
  });

  it('counts special-token text as ordinary text, without an error', () => {
    // Several tokens, not one special one.
    expect(new TiktokenTokenizer().count('<|endoftext|>')).toBeGreaterThan(1);
  });

  it('uses the estimate only when the encoder cannot load, and then does not try again', () => {
    const text = 'hello world, hello again';
    const estimate = Math.ceil(text.length / 4);
    const exact = new TiktokenTokenizer().count(text);
    expect(exact).not.toBe(estimate);

    encoder.fails = true;
    const broken = new TiktokenTokenizer();
    try {
      expect(broken.count(text)).toBe(estimate);
    } finally {
      encoder.fails = false;
    }
    expect(broken.count(text)).toBe(estimate);
  });
});

describe('each part with the real tokenizer, every input far over its limit (AC-40)', () => {
  /** The user message split at its own headings. */
  const parts = (user: string) => user.split(/\n\n(?=## )/);
  const partOf = (user: string, heading: string) => parts(user).find((p) => p.startsWith(`## ${heading}`)) ?? '';

  it.each([
    ['ordinary text', prose],
    ['special-token text', () => SPECIAL.repeat(HUGE / SPECIAL.length)],
    ['one unbroken letter run', (seed: number) => letters(HUGE, seed)],
  ])('keeps every part and the fixed text within its maximum: %s', (_label, text) => {
    const input = hostile(text);
    // `hostile` cuts the titles to 1,000 characters; here they are far over too.
    const request = buildBriefRequest(
      { ...input, title: text(1), issue: { title: text(3), body: text(4) } },
      count,
    );
    const [system, user] = request.messages.map((m) => m.content) as [string, string];

    // The spec's Budget table, written out so that a raised limit fails here.
    for (const [heading, max] of [
      ['PR title', 200],
      ['PR description', 1_500],
      ['Linked issue', 1_000],
      ['Intent', 800],
      ['Blast radius', 800],
      ['Changed files', 2_000],
    ] as const) {
      const part = partOf(user, heading);
      expect.soft(part, `${heading} is sent`).not.toBe('');
      expect.soft(count(part), heading).toBeLessThanOrEqual(max);
    }
    const issueTitle = /Title: (.*)/.exec(partOf(user, 'Linked issue'))![1]!;
    expect.soft(count(issueTitle), 'issue title').toBeLessThanOrEqual(200);

    const schema = JSON.stringify(toJsonSchema(PrBriefAnswer, BRIEF_SCHEMA_NAME).schema);
    expect.soft(count(system) + count(schema), 'instructions and schema').toBeLessThanOrEqual(1_500);
  }, 120_000);

  it('keeps the documents within 3,000 tokens when nothing else takes the room', () => {
    const documents = Array.from({ length: 40 }, (_, i) => ({ path: `docs/d${i}.md`, content: prose(i + 1).slice(0, 3_000) }));
    const request = buildBriefRequest({ title: 't', files: [], filesTotal: 0, documents }, count);
    const sent = partOf(request.messages[1]!.content, 'Project documents');

    expect(request.documents.length).toBeGreaterThan(1);
    expect(request.documents.length).toBeLessThan(documents.length);
    expect(count(sent)).toBeLessThanOrEqual(3_000);
  }, 60_000);
});

describe('what the request holds', () => {
  const base: BriefRequestInput = { title: 'T', files: [], filesTotal: 0 };

  it('has no patch line and no text after @@, though the same marker in the description is there (AC-36)', () => {
    const files = [fileFact('src/a.ts', patch('UNIQUEMARK'))];
    const text = (input: BriefRequestInput) => buildBriefRequest(input, count).messages.map((m) => m.content).join('\n');

    const without = text({ ...base, files, filesTotal: 1 });
    expect(without).toContain('src/a.ts (+1 -0), usable lines: 2');
    expect(without).not.toContain('UNIQUEMARK');
    expect(text({ ...base, files, filesTotal: 1, description: 'UNIQUEMARK_PATCH' })).toContain('UNIQUEMARK_PATCH');
  });
});

describe('documents of every enabled agent (AC-33)', () => {
  const doc = (path: string, repoId = 'r') => ({ repoId, path });

  it('takes agents by name then ID, review order inside each, and drops a repeated path', () => {
    const agents = [
      { id: '2', name: 'b', own: [doc('z.md')], skills: [] },
      { id: '9', name: 'a', own: [doc('shared.md'), doc('a-own.md'), doc('other.md', 'x')], skills: [{ skillId: 's', docs: [doc('a-skill.md')] }] },
      { id: '1', name: 'b', own: [doc('first-b.md'), doc('shared.md')], skills: [{ skillId: 's', docs: [doc('a-skill.md')] }] },
      // Code units, not a locale: upper case sorts first.
      { id: '3', name: 'Z', own: [doc('upper.md')], skills: [] },
    ];
    const merged = mergeCandidates(agents.sort(byNameThenId).map((a) => buildCandidates('r', a.own, a.skills)));

    expect(merged.map((c) => c.path)).toEqual([
      'upper.md',
      'shared.md',
      'a-own.md',
      'a-skill.md',
      'first-b.md',
      'z.md',
    ]);
  });

  it('never asks a locale for the order', () => {
    const compare = vi.spyOn(String.prototype, 'localeCompare');
    byNameThenId({ id: '1', name: 'a' }, { id: '2', name: 'b' });
    expect(compare).not.toHaveBeenCalled();
    compare.mockRestore();
  });
});

describe('the stored inputs after a shortened name (AC-44)', () => {
  it('marks the blast data as used in part, for the size limit, and keeps the cut', () => {
    const used = { status: 'used' as const, reason: null };
    const cut = { part: 'blast' as const, action: 'shortened' as const, item: 'names', count: null };
    const { inputs, cuts } = finalInputs(
      { files: { loaded: 1, total: 1 }, intent: used, blast: used, issue: used, documents: used },
      { cuts: [cut], documents: [] },
      0,
    );
    expect(inputs.blast).toEqual({ status: 'partial', reason: 'over_budget' });
    expect(cuts).toEqual([cut]);
  });
});
