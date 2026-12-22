import { z } from 'zod';
import { Agent, ConventionCandidate, Repo, ReviewRecord, ReviewRunTarget, RunSummary } from '@devdigest/shared';

/**
 * The response shapes this server reads, each taken from the shared contracts.
 * `pick` keeps only the fields a tool uses, so a change to an unrelated field
 * cannot break parsing.
 */

export const AgentSummary = Agent.pick({ id: true, name: true, model: true, enabled: true });
export type AgentSummary = z.infer<typeof AgentSummary>;
export const AgentList = z.array(AgentSummary);

export const RepoSummary = Repo.pick({ id: true, full_name: true });
export type RepoSummary = z.infer<typeof RepoSummary>;
export const RepoList = z.array(RepoSummary);

/** `GET /pulls/:id/runs/active` returns a subset of the RunSummary fields. */
export const ActiveRunList = z.array(RunSummary.pick({ run_id: true, agent_id: true, agent_name: true }));

export const RunList = z.array(RunSummary);

export const ReviewList = z.array(ReviewRecord);

/** `POST /pulls/:id/review` answers at once; `reviews` is empty because the run continues in the background. */
export const StartReviewResponse = z.object({ runs: z.array(ReviewRunTarget) });

export const ConventionList = z.array(
  ConventionCandidate.pick({ status: true, category: true, rule: true, evidence_path: true }),
);
