import type { Container } from '../../platform/container.js';
import type { UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { withAbortableTimeout } from '../../platform/resilience.js';
import * as schema from '../../db/schema.js';
import type { ReviewRepository, PullRow } from './repository.js';

/** How many left-out file names one log line carries. */
const MAX_NAMED_FILES = 20;

export interface LoadDiffOptions {
  /** Receives which source was used, why, and which files have no patch. */
  log?: (message: string) => void;
  /**
   * HW2 experiment runs: stored patches only. Their frozen diff hash is made
   * from `pr_files`, and they add no network call.
   */
  experiment?: boolean;
  /**
   * Stop waiting for git after this long and use the stored patches. A fetch
   * that still runs or waits for its turn is cancelled. No limit when unset.
   */
  gitTimeoutMs?: number;
  /** Called when the diff comes from stored patches known to be of an older PR head. */
  onOlderPatches?: () => void;
}

/**
 * Load the unified diff for a PR: fetch the PR head into the clone and take
 * `git diff base...head`. Any failure, or an empty diff, falls back to a diff
 * assembled from the persisted pr_files patches; it never throws for a git
 * problem.
 */
export async function loadDiff(
  container: Container,
  repo: ReviewRepository,
  workspaceId: string,
  pull: PullRow,
  repoRow: typeof schema.repos.$inferSelect,
  { log = () => {}, experiment = false, gitTimeoutMs = 0, onOlderPatches }: LoadDiffOptions = {},
): Promise<UnifiedDiff> {
  let reason = 'experiment run';
  if (!experiment) {
    try {
      const diff = await withAbortableTimeout((signal) => localDiff(container, pull, repoRow, signal), gitTimeoutMs);
      if (diff.files.length > 0) {
        log(`Diff source: local git (${pull.base}...${pull.headSha.slice(0, 7)})`);
        logLeftOut(log, filesWithoutText(diff), 'no text patch');
        return diff;
      }
      reason = 'the local git diff is empty';
    } catch (err) {
      reason = describeGitError(err);
    }
  }
  log(`Diff source: stored GitHub patches (pr_files) — ${reason}`);
  if (patchesAreOlder(pull)) onOlderPatches?.();
  return diffFromPrFiles(repo, pull.id, { log, pull });
}

/** An unknown snapshot commit (PRs stored before it was recorded) does not count. */
function patchesAreOlder(pull: PullRow): boolean {
  return Boolean(pull.filesHeadSha) && pull.filesHeadSha !== pull.headSha;
}

async function localDiff(
  container: Container,
  pull: PullRow,
  repoRow: typeof schema.repos.$inferSelect,
  signal: AbortSignal,
): Promise<UnifiedDiff> {
  const ref = { owner: repoRow.owner, name: repoRow.name };
  const { baseSha } = await container.git.fetchPullHead(ref, pull.number, {
    baseBranch: pull.base,
    headSha: pull.headSha,
    signal,
  });
  signal.throwIfAborted();
  return container.git.diff(ref, baseSha, pull.headSha);
}

/** Paths git reports as changed that have no hunks to review (binary, mode or rename only). */
function filesWithoutText(diff: UnifiedDiff): string[] {
  const parsed = new Set(diff.files.map((f) => f.path));
  return [...diff.raw.matchAll(/^diff --git a\/.* b\/(.*)$/gm)]
    .map((match) => match[1]!)
    .filter((path) => !parsed.has(path));
}

function logLeftOut(log: (message: string) => void, paths: string[], why: string): void {
  if (paths.length === 0) return;
  const named = paths.slice(0, MAX_NAMED_FILES).map((p) => p.replace(/[\u0000-\u001f\u007f]/g, '?'));
  const rest = paths.length - named.length;
  log(`Left out of the review (${why}): ${named.join(', ')}${rest > 0 ? ` (+${rest} more)` : ''}`);
}

/** The first line of a git error, without URL credentials or GitHub tokens. */
function describeGitError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => l.startsWith('fatal:')) ?? lines[0] ?? 'unknown git error';
  return line
    .replace(/\/\/[^/\s'"]*@/g, '//***@')
    .replace(/(gh[pousr]_|github_pat_)\w+/g, '***')
    .slice(0, 200);
}

/** Reconstruct a UnifiedDiff from persisted pr_files patches. */
export async function diffFromPrFiles(
  repo: ReviewRepository,
  prId: string,
  report?: { log: (message: string) => void; pull: PullRow },
): Promise<UnifiedDiff> {
  const files = await repo.getPrFiles(prId);
  const parts: string[] = [];
  const noPatch: string[] = [];
  for (const f of files) {
    if (!f.patch) {
      noPatch.push(f.path);
      continue;
    }
    parts.push(`diff --git a/${f.path} b/${f.path}`);
    parts.push(`--- a/${f.path}`);
    parts.push(`+++ b/${f.path}`);
    parts.push(f.patch);
  }
  if (report) {
    const { log, pull } = report;
    logLeftOut(log, noPatch, 'no patch stored');
    if (pull.filesCount > files.length) {
      log(`Left out of the review: ${pull.filesCount - files.length} of ${pull.filesCount} PR files are not stored`);
    }
    if (patchesAreOlder(pull)) {
      log('The stored patches are from an older PR head; refresh the PR to update them');
    }
  }
  return parseUnifiedDiff(parts.join('\n'));
}
