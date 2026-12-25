/** Pure helpers for the trace's Project Context section. */
import type { ProjectContextRecord } from "@devdigest/shared";

export type ContextDocRow = ProjectContextRecord["docs"][number] & {
  /** The exact fenced block that was sent; null when the doc was skipped or no call carried it. */
  block: string | null;
  /** Included tokens of the documents before this one, plus its own. */
  runningTokens: number;
};

const CLOSE = "\n</untrusted>";

/**
 * The `spec-<i>` blocks of `prompt_assembly.specs`. The fence format parsed here
 * is written by `wrapUntrusted` in `reviewer-core/src/prompt.ts`: a change there
 * must update this helper.
 * Each search starts after the previous block, and an inner closing tag is
 * escaped in the block, so text imitating a fence cannot move a boundary.
 */
export function splitSpecBlocks(specs: string | null | undefined, count: number): (string | null)[] {
  let from = 0;
  return Array.from({ length: count }, (_, i) => {
    const start = specs?.indexOf(`<untrusted source="spec-${i}">\n`, from) ?? -1;
    const end = start < 0 ? -1 : specs!.indexOf(CLOSE, start);
    if (end < 0) return null;
    from = end + CLOSE.length;
    return specs!.slice(start, from);
  });
}

/** One row per candidate; the i-th included document owns block `spec-i`. */
export function contextRows(record: ProjectContextRecord, specs: string | null | undefined): ContextDocRow[] {
  const blocks = splitSpecBlocks(specs, record.docs.filter((d) => d.status === "included").length);
  let included = 0;
  let tokens = 0;
  return record.docs.map((doc) => {
    const runningTokens = tokens + (doc.tokens ?? 0);
    if (doc.status !== "included") return { ...doc, block: null, runningTokens };
    tokens = runningTokens;
    return { ...doc, block: blocks[included++] ?? null, runningTokens };
  });
}
