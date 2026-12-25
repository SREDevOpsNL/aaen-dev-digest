import type { ContextSkipReason } from '@devdigest/shared';
import type { ProjectContextBudget } from '../../platform/config.js';

/** Token budget rules (AC-43, 46, 47). Pure. */

/**
 * The total budget of a run: the configured one, or less when the model's
 * context length is known and the rest of the request leaves less room.
 */
export function effectiveTotalBudget(
  configured: number,
  contextLength: number | null,
  restTokens: number,
  outputCap: number,
  margin: number,
): number {
  if (contextLength === null) return configured;
  return Math.max(0, Math.min(configured, contextLength - restTokens - outputCap - margin));
}

/** A candidate as read: either why it cannot be used, or its token count. */
export type CandidateState = { reason: 'missing' | 'too_large' | 'not_text' } | { tokens: number };

/**
 * Evaluate candidates in order: each is taken whole or skipped with a reason,
 * and a skip does not stop later (smaller) candidates.
 * Returns the skip reason per candidate, null for an included one.
 */
export function selectWithinBudget(
  candidates: readonly CandidateState[],
  budget: ProjectContextBudget,
): (ContextSkipReason | null)[] {
  let included = 0;
  return candidates.map((candidate) => {
    if ('reason' in candidate) return candidate.reason;
    if (candidate.tokens === 0) return 'empty';
    if (candidate.tokens > budget.perDocumentTokens) return 'over_document_budget';
    if (included + candidate.tokens > budget.totalTokens) return 'over_total_budget';
    included += candidate.tokens;
    return null;
  });
}
