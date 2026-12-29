/**
 * The address of a place in Files changed (SPEC-07, "Opening a file"):
 * `?tab=diff&file=…&line=…&commit=…`. A shared link carries whatever its sender
 * typed, so every value is untrusted: the file and line are only matched against
 * the shown diff, and the commit is only compared with the shown head SHA.
 */

export interface DiffTarget {
  file: string;
  /** null opens the top of the file; 0 is a value that names no row. */
  line: number | null;
  /** The commit the link was made for; only compared, never shown or sent. */
  commit: string | null;
}

const TARGET_PARAMS = ["file", "line", "commit"] as const;
const LINE_RE = /^[1-9]\d{0,8}$/;

export function readDiffTarget(search: { get(name: string): string | null }): DiffTarget | null {
  const file = search.get("file");
  if (!file) return null;
  const raw = search.get("line");
  if (raw === null) return { file, line: null, commit: null };
  return { file, line: LINE_RE.test(raw) ? Number(raw) : 0, commit: search.get("commit") };
}

export function removeDiffTarget(params: URLSearchParams): void {
  for (const name of TARGET_PARAMS) params.delete(name);
}

/** The query of the address that opens `target`, built over the current one. */
export function diffTargetQuery(current: string, target: DiffTarget): string {
  const params = new URLSearchParams(current);
  removeDiffTarget(params);
  params.delete("trace");
  params.set("tab", "diff");
  params.set("file", target.file);
  if (target.line !== null) {
    params.set("line", String(target.line));
    if (target.commit !== null) params.set("commit", target.commit);
  }
  return params.toString();
}
