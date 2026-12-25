import { describe, expect, it, vi } from 'vitest';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import { LONG_PIECE_BYTES, MAX_DOCUMENT_BYTES } from '../src/modules/project-context/constants.js';
import { countDocumentTokens } from '../src/modules/project-context/tokens.js';

/**
 * Counting untrusted bodies must stay fast and close to the real count: the
 * tokenizer is quadratic in the length of an unbroken run.
 */
const tokenizer = new TiktokenTokenizer();
tokenizer.count('load the encoder');

/** Deterministic pseudo-random characters of one block, so runs do not collapse into repeats. */
function chars(n: number, first: number, span: number): string {
  let state = 1;
  return Array.from({ length: n }, () => {
    state = (state * 48271) % 2147483647;
    return String.fromCharCode(first + (state % span));
  }).join('');
}

const letters = (n: number) => chars(n, 0x61, 26);
/** CJK ideographs: 3 UTF-8 bytes each, and no spaces between them. */
const cjk = (n: number) => chars(n, 0x4e00, 3000);

/** Runs of `length` letters separated by spaces, `MAX_DOCUMENT_BYTES` in all. */
function runs(length: number): string {
  const pool = letters(MAX_DOCUMENT_BYTES);
  const out: string[] = [];
  for (let i = 0; i < pool.length; i += length) out.push(pool.slice(i, i + length));
  return out.join(' ').slice(0, MAX_DOCUMENT_BYTES);
}

function timed(label: string, text: string): { tokens: number; ms: number } {
  const start = performance.now();
  const tokens = countDocumentTokens(tokenizer, text);
  const ms = Math.round(performance.now() - start);
  console.info(`[project-context] count ${label} (${Buffer.byteLength(text)} bytes): ${ms} ms, ${tokens} tokens`);
  return { tokens, ms };
}

describe('countDocumentTokens', () => {
  it('is exact, in one call, for text without long runs', () => {
    const prose = '## Rules\n\nThe system shall record the result of `every` operation, in order.\n'.repeat(400);
    const count = vi.spyOn(tokenizer, 'count');
    const { tokens } = timed('prose', prose);
    expect(count).toHaveBeenCalledTimes(1);
    count.mockRestore();
    expect(tokens).toBe(tokenizer.count(prose));
  });

  it('never gives the tokenizer a long run in one piece', () => {
    const count = vi.spyOn(tokenizer, 'count');
    countDocumentTokens(tokenizer, `Intro: ${letters(100)} and ${cjk(100)}.`);
    const longest = count.mock.calls.flatMap(([s]) => s.match(/\p{L}+/gu) ?? []).map((s) => Buffer.byteLength(s));
    count.mockRestore();
    expect(Math.max(...longest)).toBeLessThanOrEqual(LONG_PIECE_BYTES);
  });

  it.each([
    ['one 256 KiB letter run', letters(MAX_DOCUMENT_BYTES)],
    ['256 KiB of runs just under the slice size', runs(LONG_PIECE_BYTES)],
    ['256 KiB of runs just over the slice size', runs(LONG_PIECE_BYTES + 1)],
    ['256 KiB of CJK', cjk(Math.floor(MAX_DOCUMENT_BYTES / 3))],
  ])('counts %s quickly and deterministically', (label, text) => {
    const { tokens, ms } = timed(label, text);
    // Generous next to the measured worst case, so a slow CI host does not fail it.
    expect(ms).toBeLessThan(3000);
    expect(countDocumentTokens(tokenizer, text)).toBe(tokens);
  });

  it.each([
    ['CJK', cjk(1365)],
    ['a long run then CJK', `${letters(1200)}\n${cjk(900)}`],
  ])('stays within 5 percent of the exact count for %s', (label, text) => {
    const ratio = countDocumentTokens(tokenizer, text) / tokenizer.count(text);
    console.info(`[project-context] sliced/exact for ${label}: ${ratio.toFixed(3)}`);
    expect(ratio).toBeGreaterThanOrEqual(0.95);
    expect(ratio).toBeLessThanOrEqual(1.05);
  });

  it('counts special-token text without degrading the shared tokenizer', () => {
    const shared = new TiktokenTokenizer();
    const prose = 'The system shall record the result of every operation. '.repeat(20);
    const exact = new TiktokenTokenizer().count(prose);

    expect(countDocumentTokens(shared, 'a <|endoftext|> b <|im_start|> c <<|fim_prefix|>')).toBeGreaterThan(0);

    expect(shared.count(prose)).toBe(exact);
  });
});
