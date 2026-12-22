import { BlastRadiusResponse } from '@devdigest/shared';
import { ApiError } from '../api.js';
import { truncate } from '../format.js';
import { resolvePull, resolveRepo } from '../resolve.js';
import { prArg, repoArg } from './review-outcome.js';
import { READ_ONLY, ToolError, UNTRUSTED_NOTE, defineTool } from './shared.js';

/** At most this many callers across all symbols, shared out round-robin. */
export const MAX_CALLERS = 50;
/** At most this many changed symbols with callers. */
export const MAX_SYMBOLS = 50;
/** At most this many unindexed files are named. */
export const MAX_FILES = 30;

type Downstream = BlastRadiusResponse['downstream'][number];

/**
 * Shares the caller budget out one caller per symbol per pass, so a symbol
 * with many callers cannot crowd out the others. Symbols keep the server's
 * order (most callers first) and their real `callers_total`.
 */
export function projectDownstream(downstream: Downstream[]) {
  const groups = downstream.slice(0, MAX_SYMBOLS);
  const taken = groups.map(() => 0);
  let budget = MAX_CALLERS;
  for (let more = true; more && budget > 0; ) {
    more = false;
    for (let i = 0; i < groups.length && budget > 0; i++) {
      if (taken[i]! < groups[i]!.callers.length) {
        taken[i]! += 1;
        budget -= 1;
        more = true;
      }
    }
  }
  return {
    downstream: groups.map((g, i) => ({
      symbol: g.symbol,
      file: g.file,
      callers_total: g.callers_total,
      callers: g.callers.slice(0, taken[i]),
      endpoints_affected: g.endpoints_affected,
    })),
    callers_shown: taken.reduce((a, b) => a + b, 0),
    cut: downstream.length > groups.length || groups.some((g, i) => taken[i]! < g.callers.length),
  };
}

export const getBlastRadius = defineTool({
  name: 'get_blast_radius',
  title: 'Get the blast radius of a pull request',
  description:
    'Report what a pull request may break: its changed symbols, their direct callers (test callers marked) and the ' +
    "endpoints in the caller files and in the changed files, read only from DevDigest's code index, with no LLM call. " +
    'Read `summary`, `degraded` and `reason` first: degraded, or files listed in files_not_indexed, mean "could not tell", ' +
    `not "no impact". Shows at most ${MAX_CALLERS} callers across all symbols; \`totals\` are always complete. ` +
    'Only direct callers are counted. Arguments: repo (owner/name), pr (GitHub number). ' +
    UNTRUSTED_NOTE,
  inputSchema: { repo: repoArg, pr: prArg },
  annotations: READ_ONLY,
  async handler(args, { api }, { signal }) {
    const repo = await resolveRepo(api, args.repo, { signal });
    const pull = await resolvePull(api, repo, args.pr, { signal });
    let blast: BlastRadiusResponse;
    try {
      blast = await api.get(`/pulls/${encodeURIComponent(pull.id)}/blast-radius`, BlastRadiusResponse, { signal });
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'route_missing') {
        throw new ToolError(
          'get_blast_radius is not available on this server version: it has no Blast Radius route. ' +
            'This is "unknown", not "no impact".',
        );
      }
      throw error;
    }
    const projected = projectDownstream(blast.downstream);
    return {
      repo: repo.full_name,
      pr: pull.number,
      summary: truncate(blast.summary, 1000),
      degraded: blast.degraded,
      reason: blast.reason,
      index: blast.index,
      totals: blast.totals,
      truncated: blast.truncated || projected.cut || blast.files_not_indexed.length > MAX_FILES,
      callers_shown: projected.callers_shown,
      files_not_indexed: blast.files_not_indexed.slice(0, MAX_FILES),
      files_not_indexed_total: blast.files_not_indexed.length,
      pr_files_incomplete: blast.pr_files_incomplete,
      endpoints_in_changed_files: blast.endpoints_in_changed_files,
      endpoints_affected: blast.endpoints_affected,
      downstream: projected.downstream,
      elapsed_ms: blast.elapsed_ms,
    };
  },
});
