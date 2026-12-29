/** Which documents a run considers, in which order (AC-41). Pure. */

/** `agent`, or `skill:<id>` for a document inherited through a linked skill. */
export type ContextSource = 'agent' | `skill:${string}`;

export interface AttachedDoc {
  repoId: string;
  path: string;
}

export interface ContextCandidate {
  path: string;
  source: ContextSource;
}

/**
 * The agent's documents for `repoId` in list order, then each skill's in the
 * given (link) order. A path that appears again is dropped, so its first
 * occurrence sets the source.
 */
export function buildCandidates(
  repoId: string,
  agentDocs: readonly AttachedDoc[],
  skills: readonly { skillId: string; docs: readonly AttachedDoc[] }[],
): ContextCandidate[] {
  const seen = new Set<string>();
  const out: ContextCandidate[] = [];
  const add = (docs: readonly AttachedDoc[], source: ContextSource) => {
    for (const doc of docs) {
      if (doc.repoId !== repoId || seen.has(doc.path)) continue;
      seen.add(doc.path);
      out.push({ path: doc.path, source });
    }
  };
  add(agentDocs, 'agent');
  for (const skill of skills) add(skill.docs, `skill:${skill.skillId}`);
  return out;
}

/**
 * Several candidate lists as one (PR Brief, SPEC-07 AC-33): in the given order,
 * a path that appears again is dropped.
 */
export function mergeCandidates(lists: readonly (readonly ContextCandidate[])[]): ContextCandidate[] {
  const seen = new Set<string>();
  const out: ContextCandidate[] = [];
  for (const candidate of lists.flat()) {
    if (seen.has(candidate.path)) continue;
    seen.add(candidate.path);
    out.push(candidate);
  }
  return out;
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Agents by name, then by ID, by code units so the order never depends on a locale. */
export function byNameThenId(a: { name: string; id: string }, b: { name: string; id: string }): number {
  return byCodeUnit(a.name, b.name) || byCodeUnit(a.id, b.id);
}
