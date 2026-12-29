/** Pure helpers for the DiffViewer. */
import { parseDiffRows, type DiffRow } from "@devdigest/shared/contracts/diff-lines";

export type Line = DiffRow;

/** Parse unified-diff patch text into renderable lines with old/new line numbers. */
export function parsePatch(patch: string | null | undefined): Line[] {
  return parseDiffRows(patch);
}
