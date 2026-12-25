import type { Tokenizer } from '../../adapters/tokenizer/index.js';
import { LONG_PIECE_BYTES } from './constants.js';

/**
 * The one token count of Project Context (listing, preview, attachments, save
 * checks and the run loader), so they all agree. Pure and deterministic.
 *
 * Document text is untrusted, and the tokenizer's cost grows with the square of
 * a piece's length: one long unbroken run can block the process for minutes. So
 * long pieces are counted in slices. Measured worst case for a 256 KiB
 * document: about 0.9 s (runs just over the slice size).
 */

// Close to the pieces cl100k splits text into before merging each one; digits
// are left out, since cl100k takes them three at a time.
const PIECES = /\p{L}+|[^\s\p{L}\p{N}]+|\s+/gu;

/** `piece` cut into slices of at most `LONG_PIECE_BYTES` UTF-8 bytes, on code points. */
function* slices(piece: string): Generator<string> {
  let slice = '';
  let bytes = 0;
  for (const char of piece) {
    const size = Buffer.byteLength(char);
    if (bytes + size > LONG_PIECE_BYTES) {
      yield slice;
      slice = '';
      bytes = 0;
    }
    slice += char;
    bytes += size;
  }
  yield slice;
}

/**
 * Tokens of a document body. Exact, in one call, when no piece is long;
 * otherwise the sum over the long pieces' slices and the text between them.
 */
export function countDocumentTokens(tokenizer: Tokenizer, text: string): number {
  // The tokenizer rejects special tokens (`<|endoftext|>`) and then stays on its
  // estimate for the whole process, so they are broken up in the counted string.
  const counted = text.replaceAll('<|', '< |');
  let total = 0;
  let from = 0;
  for (const { 0: piece, index } of counted.matchAll(PIECES)) {
    // A UTF-16 unit is at most 3 bytes, so most pieces need no byte count.
    if (piece.length * 3 <= LONG_PIECE_BYTES || Buffer.byteLength(piece) <= LONG_PIECE_BYTES) continue;
    if (index > from) total += tokenizer.count(counted.slice(from, index));
    for (const slice of slices(piece)) total += tokenizer.count(slice);
    from = index + piece.length;
  }
  if (from === 0) return tokenizer.count(counted);
  if (from < counted.length) total += tokenizer.count(counted.slice(from));
  return total;
}
