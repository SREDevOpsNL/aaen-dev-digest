import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  findTargetRow,
  lineFacts,
  parseDiffRows,
  resolveFocusLine,
  usableRanges,
} from "@devdigest/shared/contracts/diff-lines";
import { parsePatch } from "@/components/diff-viewer/helpers";

// The same table runs in server/test/diff-lines.test.ts.

/** New side 10..14: 10 context, 11 and 12 added, 13 and 14 context. Old 11 deleted. */
const MIXED = ["@@ -10,4 +10,5 @@", " a", "-gone", "+one", "+two", " b", " c"].join("\n");
/** Deleted rows show 1, 2, 3; no other row shows them. */
const REMOVED = ["@@ -1,3 +0,0 @@", "-a", "-b", "-c"].join("\n");
/** Old 5 is deleted while a context row also shows 5; one added row at 20. */
const AMBIGUOUS = ["@@ -1,6 +5,1 @@", " kept", "@@ -5,2 +19,3 @@", "-old five", " ctx", "+added"].join("\n");
/** Added rows at 3 and 7, so 5 is equally far from both. */
const TIE = ["@@ -1,5 +1,7 @@", " a", " b", "+c", " d", " e", " f", "+g"].join("\n");
/** The old file had no final newline. */
const NO_NEWLINE = ["@@ -1,2 +1,3 @@", " a", "-b", "\\ No newline at end of file", "+b", "+c"].join("\n");

describe("line targets (SPEC-07, Line targets)", () => {
  it.each([
    { name: "an added row", patch: MIXED, line: 12, expected: { kind: "kept", line: 12 } },
    { name: "an added row that a deleted row shows too", patch: MIXED, line: 11, expected: { kind: "kept", line: 11 } },
    { name: "a deleted row only (fully deleted file)", patch: REMOVED, line: 2, expected: { kind: "kept", line: 2 } },
    { name: "a deleted and a context row", patch: AMBIGUOUS, line: 5, expected: { kind: "omitted", reason: "ambiguous_line" } },
    { name: "a context row moves to the nearest added row", patch: MIXED, line: 14, expected: { kind: "moved", line: 12 } },
    { name: "a number outside the patch moves to the nearest added row", patch: MIXED, line: 900, expected: { kind: "moved", line: 12 } },
    { name: "zero moves to the nearest added row", patch: MIXED, line: 0, expected: { kind: "moved", line: 11 } },
    { name: "a tie goes to the lower number", patch: TIE, line: 5, expected: { kind: "moved", line: 3 } },
    { name: "no added row", patch: REMOVED, line: 40, expected: { kind: "omitted", reason: "no_usable_line" } },
    { name: "no patch", patch: null, line: 1, expected: { kind: "omitted", reason: "no_usable_line" } },
  ])("$name", ({ patch, line, expected }) => {
    expect(resolveFocusLine(lineFacts(patch), line)).toEqual(expected);
  });

  it("keeps usable lines as ranges and leaves ambiguous numbers out", () => {
    expect(usableRanges(lineFacts(MIXED))).toEqual([{ start: 11, end: 12 }]);
    expect(usableRanges(lineFacts(AMBIGUOUS))).toEqual([{ start: 20, end: 20 }]);
  });

  it("numbers the rows of the diff viewer with the shared parser", () => {
    // The row after the "no newline" marker keeps its true number.
    expect(parsePatch(NO_NEWLINE).map((r) => [r.kind, r.newNo ?? r.oldNo])).toEqual([
      ["hunk", undefined],
      ["ctx", 1],
      ["del", 2],
      ["meta", undefined],
      ["add", 2],
      ["add", 3],
    ]);
    expect(parsePatch(MIXED)).toEqual(parseDiffRows(MIXED));
    expect(parsePatch(undefined)).toEqual([]);
  });

  it("finds the added row when a deleted row shows the same number", () => {
    const rows = parsePatch(MIXED);
    expect(rows[findTargetRow(rows, 11)!]).toMatchObject({ kind: "add", text: "one" });
    expect(findTargetRow(parsePatch(AMBIGUOUS), 5)).toBeNull();
  });

  it("is the same file in both packages", () => {
    const file = "src/vendor/shared/contracts/diff-lines.ts";
    expect(readFileSync(path.resolve(__dirname, "../..", file), "utf8")).toBe(
      readFileSync(path.resolve(__dirname, "../../../server", file), "utf8"),
    );
  });
});
