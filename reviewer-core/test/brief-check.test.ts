import { describe, expect, it } from 'vitest';
import {
  BriefFocusItem,
  InvalidStructuredOutputError,
  lineFacts,
  type LLMProvider,
  type PrBriefAnswer,
  type Risk,
  type StructuredRequest,
} from '@devdigest/shared';
import { checkBriefAnswer } from '../src/brief/check.js';
import { generateBrief, type GenerateBriefInput } from '../src/brief/generate.js';
import { BriefTooLargeError, BRIEF_BUDGET, type BriefFileFact } from '../src/brief/request.js';

const fact = (path: string, patch: string): BriefFileFact => ({
  path,
  additions: 0,
  deletions: 0,
  lines: lineFacts(patch),
});

const FILES: BriefFileFact[] = [
  // Added 11, 12; deleted 11 (also shown by the added row).
  fact('mixed.ts', '@@ -10,4 +10,5 @@\n a\n-gone\n+one\n+two\n b\n c'),
  fact('removed.ts', '@@ -1,3 +0,0 @@\n-a\n-b\n-c'),
  // Old 5 deleted while a context row shows 5; added 20.
  fact('ambiguous.ts', '@@ -1,6 +5,1 @@\n kept\n@@ -5,2 +19,3 @@\n-old\n ctx\n+added'),
  // Added 3 and 7.
  fact('tie.ts', '@@ -1,5 +1,7 @@\n a\n b\n+c\n d\n e\n f\n+g'),
  fact('nopatch.bin', ''),
  fact('long.ts', `@@ -0,0 +1,30 @@\n${Array.from({ length: 30 }, () => '+x').join('\n')}`),
];
const RISK_FILES = new Set([...FILES.map((f) => f.path), 'caller.ts']);

const risk = (over: Partial<Risk> = {}): Risk => ({
  kind: 'security',
  title: 'title',
  explanation: 'why',
  severity: 'medium',
  file_refs: ['mixed.ts'],
  ...over,
});

const answer = (over: Partial<PrBriefAnswer> = {}): PrBriefAnswer => ({
  summary: 'It adds a limiter.',
  risks: [],
  review_focus: [],
  ...over,
});

const check = (over: Partial<PrBriefAnswer>) =>
  checkBriefAnswer(answer(over), { files: FILES, riskFiles: RISK_FILES });

const focus = (file: string, line: number, reason = 'read this') => ({ file, line, reason });

describe('risks', () => {
  it('keeps only exact paths of PR files and of the blast data sent (AC-47)', () => {
    const result = check({
      risks: [risk({ file_refs: ['mixed.ts', 'caller.ts', './mixed.ts', 'MIXED.ts', 'made-up.ts', 'mixed.ts'] })],
    });
    expect(result.risks[0]!.file_refs).toEqual(['mixed.ts', 'caller.ts']);
    expect(result.omitted).toEqual([
      { target: 'risk_file', reason: 'unknown_file', count: 3 },
      { target: 'risk_file', reason: 'duplicate', count: 1 },
    ]);
  });

  it('removes a risk with no file left or a blank title (AC-48)', () => {
    const result = check({
      risks: [risk({ file_refs: ['made-up.ts'] }), risk({ file_refs: [] }), risk({ title: '  \n ' })],
    });
    expect(result.risks).toEqual([]);
    expect(result.omitted).toEqual([
      { target: 'risk_file', reason: 'unknown_file', count: 1 },
      { target: 'risk', reason: 'no_files', count: 2 },
      { target: 'risk', reason: 'blank_title', count: 1 },
    ]);
  });

  it('holds at most 5, high first, then the model order, and counts the rest (AC-57, AC-59)', () => {
    const severities = ['low', 'high', 'medium', 'high', 'low', 'medium', 'high'] as const;
    const result = check({ risks: severities.map((severity, i) => risk({ severity, title: `r${i}` })) });
    expect(result.risks.map((r) => r.title)).toEqual(['r1', 'r3', 'r6', 'r2', 'r5']);
    expect(result.omitted).toEqual([{ target: 'risk', reason: 'over_limit', count: 2 }]);
  });
});

describe('Review focus', () => {
  it.each([
    { rule: 'AC-50 an added row, a deleted one showing the same number', item: focus('mixed.ts', 11), line: 11 },
    { rule: 'AC-51 a deleted row only (fully deleted file)', item: focus('removed.ts', 2), line: 2 },
    { rule: 'AC-53 a context row moves to the nearest added row', item: focus('mixed.ts', 14), line: 12 },
    { rule: 'AC-53 an out-of-range number moves to the nearest added row', item: focus('mixed.ts', 4_000), line: 12 },
    { rule: 'AC-53 a tie goes to the lower number', item: focus('tie.ts', 5), line: 3 },
  ])('$rule', ({ item, line }) => {
    const result = check({ review_focus: [item] });
    expect(result.review_focus).toEqual([{ ...item, line }]);
    expect(result.omitted).toEqual([]);
  });

  it.each([
    { rule: 'AC-49 not a PR file', item: focus('caller.ts', 1), reason: 'unknown_file' },
    { rule: 'AC-49 a blank reason', item: focus('mixed.ts', 11, ' '), reason: 'blank_reason' },
    // Never moved to the unrelated added row 20.
    { rule: 'AC-52 a deleted and a context row', item: focus('ambiguous.ts', 5), reason: 'ambiguous_line' },
    { rule: 'AC-54 deletions only', item: focus('removed.ts', 40), reason: 'no_usable_line' },
    { rule: 'AC-54 no patch', item: focus('nopatch.bin', 1), reason: 'no_usable_line' },
  ])('$rule is omitted', ({ item, reason }) => {
    const result = check({ review_focus: [item] });
    expect(result.review_focus).toEqual([]);
    expect(result.omitted).toEqual([{ target: 'focus', reason, count: 1 }]);
  });

  it('keeps the first of two items that end on one file and line (AC-55)', () => {
    const result = check({
      review_focus: [focus('mixed.ts', 14, 'moved there'), focus('mixed.ts', 12, 'second'), focus('tie.ts', 7)],
    });
    expect(result.review_focus).toEqual([focus('mixed.ts', 12, 'moved there'), focus('tie.ts', 7)]);
    expect(result.omitted).toEqual([{ target: 'focus', reason: 'duplicate', count: 1 }]);
  });

  it('holds at most 8, in the model order, each with a file, line and reason (AC-56, AC-58, AC-59)', () => {
    const result = check({ review_focus: Array.from({ length: 11 }, (_, i) => focus('long.ts', 20 - i)) });
    expect(result.review_focus.map((f) => f.line)).toEqual([20, 19, 18, 17, 16, 15, 14, 13]);
    for (const item of result.review_focus) expect(BriefFocusItem.safeParse(item).success).toBe(true);
    expect(result.omitted).toEqual([{ target: 'focus', reason: 'over_limit', count: 3 }]);
  });
});

describe('stored text', () => {
  it('is cut to its limit on code points', () => {
    const long = '😀'.repeat(900);
    const result = check({
      summary: `  ${long}  `,
      risks: [risk({ title: long, explanation: long, kind: long })],
      review_focus: [focus('mixed.ts', 11, long)],
    });
    const points = (text: string) => Array.from(text).length;
    expect(points(result.summary)).toBe(600);
    expect(points(result.risks[0]!.title)).toBe(120);
    expect(points(result.risks[0]!.kind)).toBe(120);
    expect(points(result.risks[0]!.explanation)).toBe(600);
    expect(points(result.review_focus[0]!.reason)).toBe(300);
    expect(result.summary.isWellFormed()).toBe(true);
  });
});

describe('generateBrief', () => {
  function stub(data: PrBriefAnswer) {
    const calls: StructuredRequest<unknown>[] = [];
    const llm = {
      id: 'openrouter',
      completeStructured: async (req: StructuredRequest<unknown>) => {
        calls.push(req);
        req.singleRequest?.onHttpRequest?.();
        return { data, model: 'served', tokensIn: 10, tokensOut: 5, providerCostUsd: 0.001, costUsd: 0.001, raw: '', attempts: 1 };
      },
    } as unknown as LLMProvider;
    return { llm, calls };
  }
  const input = (llm: LLMProvider, over: Partial<GenerateBriefInput> = {}): GenerateBriefInput => ({
    llm,
    model: 'vendor/model',
    countTokens: (text) => Math.ceil(text.length / 4),
    title: 'Add rate limiting',
    files: FILES,
    filesTotal: FILES.length,
    ...over,
  });

  it('asks once, as a single request with low reasoning, and returns the checked answer', async () => {
    const { llm, calls } = stub(
      answer({ risks: [risk(), risk({ file_refs: ['made-up.ts'] })], review_focus: [focus('mixed.ts', 14)] }),
    );
    let sent = 0;
    const controller = new AbortController();
    const outcome = await generateBrief(
      input(llm, { signal: controller.signal, onHttpRequest: () => (sent += 1) }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      model: 'vendor/model',
      schemaName: 'PrBrief',
      maxTokens: 4_000,
      reasoning: { effort: 'low' },
      signal: controller.signal,
    });
    expect(calls[0]!.singleRequest).toBeDefined();
    expect(sent).toBe(1);
    expect(outcome).toMatchObject({
      summary: 'It adds a limiter.',
      risks: [risk()],
      review_focus: [focus('mixed.ts', 12)],
      promptVersion: 1,
      model: 'served',
      tokensIn: 10,
      tokensOut: 5,
      providerCostUsd: 0.001,
      documents: [],
    });
  });

  it('fails on a blank summary, keeping the usage (AC-46)', async () => {
    const { llm, calls } = stub(answer({ summary: ' \n ' }));
    const error = await generateBrief(input(llm)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidStructuredOutputError);
    expect((error as InvalidStructuredOutputError).usage).toEqual({ tokensIn: 10, tokensOut: 5, providerCostUsd: 0.001 });
    expect(calls).toHaveLength(1);
  });

  it('makes no model call when the request cannot fit (AC-43)', async () => {
    const { llm, calls } = stub(answer());
    await expect(generateBrief(input(llm, { budget: { ...BRIEF_BUDGET, total: 100 } }))).rejects.toThrow(
      BriefTooLargeError,
    );
    expect(calls).toHaveLength(0);
  });
});
