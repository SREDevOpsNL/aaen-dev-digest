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
