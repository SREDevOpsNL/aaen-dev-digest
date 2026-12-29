/**
 * tokenizer adapter — token counter for the repo-map budget search (T3), the
 * Skills block of the run trace, Project Context and the PR Brief budget.
 *
 * The repo-map renderer (pipeline/repo-map.ts) binary-searches the largest set
 * of symbols that fits a token budget; that loop calls `count()` ≤ ~13 times.
 *
 * Default impl: js-tiktoken `cl100k_base` (pure-JS, no natives). The encoder is
 * lazy-initialised (loading the BPE ranks is the heavy part). Only a failed
 * load falls back to the `ceil(chars / 4)` heuristic, for the rest of the
 * process — the renderer must never throw.
 *
 * Special-token text (`<|endoftext|>`) is counted as ordinary text, so the same
 * text always gets the same count, whatever was counted before.
 *
 * Swappable in tests via a mock counter (ContainerOverrides.tokenizer).
 */
import { getEncoding, type Tiktoken } from 'js-tiktoken';

export interface Tokenizer {
  count(text: string): number;
}

/** Heuristic fallback used when no encoder can be loaded. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export class TiktokenTokenizer implements Tokenizer {
  private enc?: Tiktoken;
  private broken = false;

  count(text: string): number {
    if (this.broken) return approxTokens(text);
    try {
      this.enc ??= getEncoding('cl100k_base');
    } catch {
      // BPE load failed once — don't retry per call; stick to the heuristic.
      this.broken = true;
      return approxTokens(text);
    }
    // No special tokens allowed and none disallowed: all text is ordinary text.
    return this.enc.encode(text, [], []).length;
  }
}
