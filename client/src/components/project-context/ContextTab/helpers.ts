/** Pure helpers for the Context tab. */
import type {
  ContextAttachmentEntry,
  ContextAttachmentInput,
  ContextInheritedEntry,
} from "@devdigest/shared";

/** The server's cap on one owner's list (AC-34). */
export const MAX_ATTACHED_DOCS = 20;

export interface RepoGroup {
  repoId: string;
  own: ContextAttachmentEntry[];
  inherited: ContextInheritedEntry[];
  /** What a run on this repository would add, before the budget applies. */
  total: number;
}

export const toInput = ({ repo_id, path }: ContextAttachmentInput): ContextAttachmentInput => ({
  repo_id,
  path,
});

const isSame = (a: ContextAttachmentInput, b: ContextAttachmentInput) =>
  a.repo_id === b.repo_id && a.path === b.path;

/** The list as it will be once `docs` is saved; new entries take their tokens from `tokensOf`. */
export function pendingEntries(
  docs: readonly ContextAttachmentInput[],
  stored: readonly ContextAttachmentEntry[],
  tokensOf: (doc: ContextAttachmentInput) => number | null,
): ContextAttachmentEntry[] {
  return docs.map((doc, position) => {
    const known = stored.find((e) => isSame(e, doc));
    return known ? { ...known, position } : { ...doc, position, present: true, tokens: tokensOf(doc) };
  });
}

export function groupByRepo(
  entries: readonly ContextAttachmentEntry[],
  inherited: readonly ContextInheritedEntry[],
): RepoGroup[] {
  const repoIds = [...new Set([...entries, ...inherited].map((d) => d.repo_id))];
  return repoIds.map((repoId) => {
    const own = entries.filter((e) => e.repo_id === repoId);
    // The agent's own list wins over a skill's, as in a run.
    const fromSkills = inherited.filter((d) => d.repo_id === repoId && !own.some((e) => e.path === d.path));
    const total = [...own, ...fromSkills].reduce((sum, d) => sum + (d.tokens ?? 0), 0);
    return { repoId, own, inherited: fromSkills, total };
  });
}

/**
 * The list with `doc` swapped with its neighbour of the same repository, or null
 * when it has none in that direction.
 */
export function moveWithinRepo(
  docs: readonly ContextAttachmentInput[],
  doc: ContextAttachmentInput,
  direction: -1 | 1,
): ContextAttachmentInput[] | null {
  const from = docs.findIndex((d) => isSame(d, doc));
  if (from < 0) return null;
  let to = from + direction;
  while (docs[to] && docs[to]!.repo_id !== doc.repo_id) to += direction;
  if (!docs[to]) return null;
  const next = [...docs];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}
