import { z } from 'zod';
import type { RunSummary } from '@devdigest/shared';
import { ApiError, CancelledError } from '../api.js';
import { log } from '../log.js';
import { resolveAgent, resolvePull, resolveRepo } from '../resolve.js';
import { ActiveRunList, RunList, StartReviewResponse } from '../schemas.js';
import { agentArg, doneOutcome, fetchReviews, prArg, repoArg, runsPath } from './review-outcome.js';
import { ToolError, UNTRUSTED_NOTE, defineTool } from './shared.js';

export const POLL_INTERVAL_MS = 2_000;
export const DEFAULT_TIMEOUT_SEC = 240;
export const MAX_TIMEOUT_SEC = 600;

/** Poll errors that are worth waiting out; anything else ends the call. */
const TRANSIENT: ReadonlySet<string> = new Set(['rate_limited', 'unreachable', 'timeout']);

export const runAgentOnPr = defineTool({
  name: 'run_agent_on_pr',
  title: 'Run a DevDigest agent on a pull request',
  description:
    'Start ONE paid LLM review of an imported pull request with one agent, wait for it, and return the verdict, ' +
    'score, severity counts and up to 20 findings (severity, title, file, line), most severe first. ' +
    'Call get_findings with the returned run_id afterwards for rationale and suggestions. ' +
    'Arguments: repo (owner/name), pr (GitHub number), agent (slug, name or id from list_agents), ' +
    `timeout_sec (default ${DEFAULT_TIMEOUT_SEC}, at most ${MAX_TIMEOUT_SEC}). ` +
    'If the same agent is already reviewing the PR, it waits for that run instead of starting another (attached: true). ' +
    'On timeout it returns status "running" and the run_id: do not call this again, call get_findings later. ' +
    UNTRUSTED_NOTE,
  inputSchema: {
    repo: repoArg,
    pr: prArg,
    agent: agentArg,
    timeout_sec: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(`Seconds to wait for the run, default ${DEFAULT_TIMEOUT_SEC}, capped at ${MAX_TIMEOUT_SEC}`),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  async handler(args, { api, sleep, now }, { signal }) {
    const timeoutSec = Math.min(args.timeout_sec ?? DEFAULT_TIMEOUT_SEC, MAX_TIMEOUT_SEC);
    const deadline = now() + timeoutSec * 1000;

    const [repo, agent] = await Promise.all([
      resolveRepo(api, args.repo, { signal }),
      resolveAgent(api, args.agent, { signal }),
    ]);
    const pull = await resolvePull(api, repo, args.pr, { signal });
    const prPath = `/pulls/${encodeURIComponent(pull.id)}`;
    const next = {
      tool: 'get_findings',
      arguments: { repo: repo.full_name, pr: pull.number },
      why: 'rationale, suggestions and line ranges of every finding',
    };

    // 1. Attach to a run of this agent that is already in flight, instead of paying for another.
    const active = await api.get(`${prPath}/runs/active`, ActiveRunList, { signal });
    let runId = active.find((r) => r.agent_id === agent.id)?.run_id;
    const attached = runId !== undefined;

    // 2. Otherwise start exactly one run. Never retried: a lost response may still have started it.
    if (!runId) {
      let started: z.infer<typeof StartReviewResponse>;
      try {
        started = await api.post(`${prPath}/review`, { agentId: agent.id }, StartReviewResponse, { signal });
      } catch (error) {
        // No answer, or an answer this tool cannot read: the run may exist either way.
        if (error instanceof ApiError && (error.kind === 'unreachable' || error.kind === 'timeout' || error.kind === 'invalid_response')) {
          throw new ToolError(
            `The review request for PR #${pull.number} got no usable answer, so the run may have started anyway. ` +
              `Do not call run_agent_on_pr again: call get_findings with repo "${repo.full_name}", pr ${pull.number} ` +
              `and agent "${agent.name}" to see whether a run exists.`,
          );
        }
        throw error;
      }
      runId = started.runs.find((r) => r.agent_id === agent.id)?.run_id ?? started.runs[0]?.run_id;
      if (!runId) throw new ToolError('DevDigest accepted the review request but returned no run id.');
      log('info', 'review started', { run_id: runId, pr: pull.number });
    }

    const withRun = { ...next, arguments: { ...next.arguments, run_id: runId } };

    // 3. Poll the run history until the run leaves `running` or the deadline passes.
    let run: RunSummary | undefined;
    try {
      while (true) {
        try {
          const runs = await api.get(runsPath(pull.id), RunList, { signal });
          run = runs.find((r) => r.run_id === runId);
          if (run && run.status !== 'running' && run.status !== null) break;
        } catch (error) {
          if (!(error instanceof ApiError) || !TRANSIENT.has(error.kind)) throw error;
          log('warn', 'poll failed, retrying', { run_id: runId, kind: error.kind });
        }
        if (now() + POLL_INTERVAL_MS > deadline) {
          return {
            run_id: runId,
            agent: agent.name,
            attached,
            status: 'running',
            message: `The run is still going after ${timeoutSec} s. It continues in DevDigest; do not start another.`,
            next: withRun,
          };
        }
        await sleep(POLL_INTERVAL_MS, signal);
      }
    } catch (error) {
      if (error instanceof CancelledError) {
        // The client gave up waiting. The run itself is left alone.
        log('info', 'polling cancelled, run left running', { run_id: runId });
        throw new ToolError(`Stopped waiting. Run ${runId} continues in DevDigest; call get_findings with this run_id later.`);
      }
      throw error;
    }

    // 4. Report the outcome.
    if (run.status !== 'done') {
      return {
        run_id: runId,
        agent: agent.name,
        attached,
        status: run.status,
        error: run.error,
      };
    }
    const reviews = await fetchReviews(api, pull.id, { signal });
    const outcome = doneOutcome(run, reviews.find((r) => r.run_id === runId), 'short');
    return { ...outcome, agent: agent.name, attached, next: withRun };
  },
});
