import { z } from 'zod';
import type { ReviewRecord, RunSummary } from '@devdigest/shared';
import type { ApiClient, RequestOptions } from '../api.js';
import { capFindings, fullFinding, shortFinding, type CappedFindings, type FullFinding, type ShortFinding } from '../format.js';
import { ReviewList } from '../schemas.js';

/** Arguments shared by the review tools. All flat. */
export const repoArg = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe('Repository as owner/name (case-insensitive), or its DevDigest id');
export const prArg = z.number().int().positive().describe('GitHub pull-request number, e.g. 3');
export const agentArg = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe('Agent slug, exact name or id from list_agents, e.g. security-reviewer');

export function reviewsPath(prId: string): string {
  return `/pulls/${encodeURIComponent(prId)}/reviews`;
}

export function runsPath(prId: string): string {
  return `/pulls/${encodeURIComponent(prId)}/runs`;
}

export async function fetchReviews(api: ApiClient, prId: string, options: RequestOptions): Promise<ReviewRecord[]> {
  return api.get(reviewsPath(prId), ReviewList, options);
}

interface OutcomeBase {
  run_id: string;
  agent: string | null;
  status: string;
}

export interface DoneOutcome<T> extends OutcomeBase, CappedFindings<T> {
  status: 'done';
  verdict: string | null;
  score: number | null;
}

/**
 * The result for a finished run: verdict, score and the capped findings of the
 * review the run stored. A run that finished without a stored review reports
 * the run's own counts.
 */
export function doneOutcome(
  run: Pick<RunSummary, 'run_id' | 'agent_name' | 'findings_count' | 'severity_counts' | 'score'>,
  review: ReviewRecord | undefined,
  detail: 'short',
): DoneOutcome<ShortFinding> & { note?: string };
export function doneOutcome(
  run: Pick<RunSummary, 'run_id' | 'agent_name' | 'findings_count' | 'severity_counts' | 'score'>,
  review: ReviewRecord | undefined,
  detail: 'full',
): DoneOutcome<FullFinding> & { note?: string };
export function doneOutcome(
  run: Pick<RunSummary, 'run_id' | 'agent_name' | 'findings_count' | 'severity_counts' | 'score'>,
  review: ReviewRecord | undefined,
  detail: 'short' | 'full',
): DoneOutcome<ShortFinding | FullFinding> & { note?: string } {
  const base = { run_id: run.run_id, agent: review?.agent_name ?? run.agent_name, status: 'done' as const };
  if (!review) {
    return {
      ...base,
      verdict: null,
      score: run.score,
      findings_total: run.findings_count ?? 0,
      severity_counts: run.severity_counts ?? { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 },
      findings: [],
      truncated: false,
      note: 'The run finished but DevDigest stored no review for it, so only its counts are available.',
    };
  }
  const capped = capFindings(review.findings, detail === 'full' ? fullFinding : shortFinding);
  return { ...base, verdict: review.verdict, score: review.score, ...capped };
}
