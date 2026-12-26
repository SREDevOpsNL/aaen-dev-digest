import type {
  BlastRadiusDownstream,
  BlastRadiusReason,
  BlastRadiusResponse,
  BlastRadiusTotals,
} from '@devdigest/shared';
import type { BlastResult } from '../repo-intel/types.js';

/**
 * Pure projection of the repo-intel `BlastResult` into the route's
 * `BlastRadiusResponse`, plus the deterministic summary. No I/O.
 *
 * The summary keeps "no impact found" apart from "could not tell": every
 * degraded reason, unindexed file, partial index and incomplete file list is
 * named in it.
 */

export interface BlastContext {
  /** Number of `pr_files` rows DevDigest stores for the PR. */
  storedFiles: number;
  /** The PR's file count as GitHub reported it (`pull_requests.files_count`). */
  prFilesCount: number;
  elapsedMs: number;
}

/** How many unindexed files the summary names before "and N more". */
export const SUMMARY_FILE_SAMPLE = 3;

const EMPTY_TOTALS: BlastRadiusTotals = { symbols: 0, callers: 0, test_callers: 0, caller_files: 0, endpoints: 0 };

/** No usable file snapshot for the current PR head. */
export function noPrFilesResponse(
  ctx: BlastContext,
  reason: 'no_pr_files' | 'stale_pr_files' = 'no_pr_files',
): BlastRadiusResponse {
  return finish(
    {
      changed_symbols: [],
      downstream: [],
      endpoints_affected: [],
      endpoints_in_changed_files: [],
      totals: EMPTY_TOTALS,
      truncated: false,
      files_not_indexed: [],
      pr_files_incomplete: reason === 'stale_pr_files' || ctx.prFilesCount > ctx.storedFiles,
      index: null,
      degraded: true,
      reason,
    },
    ctx,
  );
}

export function toBlastResponse(result: BlastResult, ctx: BlastContext): BlastRadiusResponse {
  // Group callers by the changed symbol they reach: (declaring file, name).
  // Totals, endpoints and crons come from the facade, computed over every
  // caller before the cap; only the caller list itself is cut.
  const symbols = new Map(result.changedSymbols.map((s) => [`${s.file}\0${s.name}`, s]));
  const groups = new Map<string, BlastRadiusDownstream>();
  for (const c of result.callers) {
    const file = c.declFile ?? '';
    const key = `${file}\0${c.viaSymbol}`;
    let group = groups.get(key);
    if (!group) {
      const sym = symbols.get(key);
      group = {
        symbol: c.viaSymbol,
        file,
        callers: [],
        callers_total: sym?.callersTotal ?? 0,
        endpoints_affected: sym?.endpoints ?? [],
        crons_affected: sym?.crons ?? [],
      };
      groups.set(key, group);
    }
    group.callers.push({ name: c.symbol, file: c.file, line: c.line, is_test: c.isTest ?? false });
  }
  for (const group of groups.values()) group.callers_total = Math.max(group.callers_total, group.callers.length);

  const downstream = [...groups.values()].sort(
    (a, b) => b.callers_total - a.callers_total || a.file.localeCompare(b.file) || a.symbol.localeCompare(b.symbol),
  );

  const totals: BlastRadiusTotals = result.totals
    ? {
        symbols: result.totals.symbols,
        callers: result.totals.callers,
        test_callers: result.totals.testCallers,
        caller_files: result.totals.callerFiles,
        endpoints: result.totals.endpoints,
      }
    : { ...EMPTY_TOTALS, symbols: result.changedSymbols.length };

  return finish(
    {
      changed_symbols: result.changedSymbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
      downstream,
      endpoints_affected: [...result.impactedEndpoints].sort(),
      endpoints_in_changed_files: [...(result.endpointsInChangedFiles ?? [])].sort(),
      totals,
      truncated: result.truncated ?? false,
      files_not_indexed: [...(result.filesNotIndexed ?? [])].sort(),
      pr_files_incomplete: ctx.prFilesCount > ctx.storedFiles,
      index: result.index
        ? { status: result.index.status, sha: result.index.sha, updated_at: result.index.updatedAt.toISOString() }
        : null,
      degraded: result.degraded ?? false,
      reason: toReason(result),
    },
    { ...ctx, capPerSymbol: result.callerCapPerSymbol },
  );
}

function toReason(result: BlastResult): BlastRadiusReason | null {
  if (!result.degraded && result.reason === undefined) return null;
  switch (result.reason) {
    case 'flag_off':
    case 'no_data':
    case 'index_failed':
    case 'index_partial':
      return result.reason;
    // The index-only path never yields another reason; report anything else
    // as an unusable index rather than inventing a success.
    default:
      return 'index_failed';
  }
}

function finish(
  body: Omit<BlastRadiusResponse, 'summary' | 'elapsed_ms'>,
  ctx: BlastContext & { capPerSymbol?: number },
): BlastRadiusResponse {
  return { ...body, summary: blastSummary(body, ctx), elapsed_ms: Math.round(ctx.elapsedMs * 10) / 10 };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Deterministic, template-only summary. "Could not tell" is always said as such. */
export function blastSummary(
  body: Pick<
    BlastRadiusResponse,
    'totals' | 'files_not_indexed' | 'pr_files_incomplete' | 'reason' | 'endpoints_in_changed_files' | 'truncated'
  >,
  ctx: Pick<BlastContext, 'storedFiles' | 'prFilesCount'> & { capPerSymbol?: number },
): string {
  switch (body.reason) {
    case 'stale_pr_files':
      return "Could not tell: the stored files are stale or unverified for this PR's current head. Refresh the PR detail in the studio, then ask again.";
    case 'no_pr_files':
      return "Could not tell: DevDigest has not loaded this PR's files yet. Open the PR in the studio once, then ask again.";
    case 'flag_off':
      return 'Could not tell: repository indexing is turned off (REPO_INTEL_ENABLED).';
    case 'no_data':
      return 'Could not tell: this repository has not been indexed yet.';
    case 'index_failed':
      return 'Could not tell: the last index run of this repository did not complete.';
    default:
      break;
  }

  const t = body.totals;
  const parts: string[] = [];
  if (t.symbols === 0) {
    parts.push('No changed symbols were found in the index for the files of this PR.');
  } else if (t.callers === 0) {
    parts.push(`${plural(t.symbols, 'changed symbol')} with no direct callers in the index.`);
  } else {
    parts.push(
      `${plural(t.symbols, 'changed symbol')} with ${plural(t.callers, 'direct caller')} in ` +
        `${plural(t.caller_files, 'file')}` +
        (t.test_callers > 0 ? ` (${t.test_callers} in tests)` : '') +
        `; ${plural(t.endpoints, 'endpoint')} in those caller files.`,
    );
  }
  if (body.endpoints_in_changed_files.length > 0) {
    parts.push(`The changed files declare ${plural(body.endpoints_in_changed_files.length, 'endpoint')}.`);
  }
  parts.push('Only direct callers are counted.');
  if (body.truncated) {
    const cap = ctx.capPerSymbol ? `${ctx.capPerSymbol} per symbol` : 'a cap per symbol';
    parts.push(`Caller lists are cut to ${cap}; the counts and endpoints are complete.`);
  }

  const unindexed = body.files_not_indexed;
  if (unindexed.length > 0) {
    const sample = unindexed.slice(0, SUMMARY_FILE_SAMPLE).join(', ');
    const more = unindexed.length > SUMMARY_FILE_SAMPLE ? ` and ${unindexed.length - SUMMARY_FILE_SAMPLE} more` : '';
    parts.push(
      `Impact unknown for ${plural(unindexed.length, 'changed source file')} not in the index (added, vendored or skipped): ${sample}${more}.`,
    );
  }
  if (body.reason === 'index_partial') parts.push('The index is partial, so this may be incomplete.');
  if (body.pr_files_incomplete) {
    parts.push(`DevDigest stores ${ctx.storedFiles} of the PR's ${ctx.prFilesCount} files; the rest were not checked.`);
  }
  return parts.join(' ');
}
