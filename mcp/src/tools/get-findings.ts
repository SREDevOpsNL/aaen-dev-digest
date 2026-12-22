import { z } from 'zod';
import { resolveAgent, resolvePull, resolveRepo } from '../resolve.js';
import { RunList } from '../schemas.js';
import { agentArg, doneOutcome, fetchReviews, prArg, repoArg, runsPath } from './review-outcome.js';
import { ToolError, READ_ONLY, UNTRUSTED_NOTE, defineTool } from './shared.js';

export const getFindings = defineTool({
  name: 'get_findings',
  title: 'Get the findings of a DevDigest review',
  description:
    'Read the findings of a DevDigest review of a pull request: severity, title, file, lines, rationale, suggestion and ' +
    'dismissed, up to 20, most severe first, with totals for the full set. Never starts a review and costs nothing. ' +
    'Pass run_id from run_agent_on_pr for that run; without it you get the newest review, of one agent if `agent` is given. ' +
    'If the run is still going it says so: call again shortly instead of starting another review. ' +
    'Arguments: repo (owner/name), pr (GitHub number), optional run_id, optional agent (slug, name or id). ' +
    UNTRUSTED_NOTE,
  inputSchema: {
    repo: repoArg,
    pr: prArg,
    run_id: z.string().uuid().optional().describe('Run id returned by run_agent_on_pr'),
    agent: agentArg.optional(),
  },
  annotations: READ_ONLY,
  async handler(args, { api }, { signal }) {
    const [repo, agent] = await Promise.all([
      resolveRepo(api, args.repo, { signal }),
      args.agent ? resolveAgent(api, args.agent, { signal }) : Promise.resolve(undefined),
    ]);
    const pull = await resolvePull(api, repo, args.pr, { signal });
    const runs = await api.get(runsPath(pull.id), RunList, { signal });

    if (args.run_id) {
      const runId = args.run_id.toLowerCase();
      const run = runs.find((r) => r.run_id.toLowerCase() === runId);
      if (!run) throw new ToolError(`Run ${args.run_id} not found on PR #${pull.number} of ${repo.full_name}.`);
      if (run.status === 'running' || run.status === null) {
        return {
          run_id: run.run_id,
          agent: run.agent_name,
          status: 'running',
          message: 'The review is still running. Call get_findings again shortly with this run_id; do not start another review.',
        };
      }
      if (run.status !== 'done') {
        return { run_id: run.run_id, agent: run.agent_name, status: run.status, error: run.error };
      }
      const reviews = await fetchReviews(api, pull.id, { signal });
      return doneOutcome(run, reviews.find((r) => r.run_id === run.run_id), 'full');
    }

    // No run id: the newest stored review (of one agent, if given). Reviews come newest first.
    const forAgent = <T extends { agent_id: string | null }>(rows: T[]) =>
      agent ? rows.filter((r) => r.agent_id === agent.id) : rows;
    const active = forAgent(runs).filter((r) => r.status === 'running');
    const activeRuns = active.map((r) => ({ run_id: r.run_id, agent: r.agent_name }));
    const reviews = forAgent((await fetchReviews(api, pull.id, { signal })).filter((r) => r.kind === 'review'));
    const latest = reviews[0];

    if (latest) {
      const run = runs.find((r) => r.run_id === latest.run_id);
      const outcome = doneOutcome(
        run ?? { run_id: latest.run_id ?? '', agent_name: latest.agent_name ?? null, findings_count: null, severity_counts: null, score: latest.score },
        latest,
        'full',
      );
      return {
        ...outcome,
        created_at: latest.created_at,
        ...(activeRuns.length > 0
          ? { active_runs: activeRuns, message: 'A newer review is still running; call get_findings again shortly for it.' }
          : {}),
      };
    }

    if (activeRuns.length > 0) {
      return {
        status: 'running',
        active_runs: activeRuns,
        message: 'A review is still running and none has finished yet. Call get_findings again shortly; do not start another review.',
      };
    }

    const lastRun = forAgent(runs)[0];
    return {
      status: 'none',
      message:
        `No review yet for PR #${pull.number}${agent ? ` by ${agent.name}` : ''}. ` +
        'Call run_agent_on_pr to start one.',
      ...(lastRun ? { last_run: { run_id: lastRun.run_id, agent: lastRun.agent_name, status: lastRun.status, error: lastRun.error } } : {}),
    };
  },
});
