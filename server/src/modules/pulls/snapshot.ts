import type { GitHubClient, PrDetail, RepoRef } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import { untilAborted } from '../../platform/resilience.js';
import { saveSnapshot, takeRefreshStart, type RefreshDeadline } from './repository.js';

/**
 * A PR's snapshot is its stored files, patches, commits, description and
 * statistics, all of one commit (`files_head_sha`). This is the one way GitHub's
 * detail replaces it.
 */

export type { RefreshDeadline } from './repository.js';

/**
 * - `stored`: the snapshot was replaced by this refresh.
 * - `superseded`: a refresh that started later had already stored one.
 * - `unstable`: the head moved during both reads; nothing was stored.
 * - `unavailable`: GitHub, the token, the deadline or the write failed; nothing
 *   was stored.
 */
export type SnapshotRefreshStatus = 'stored' | 'superseded' | 'unstable' | 'unavailable';

export interface SnapshotRefresh {
  status: SnapshotRefreshStatus;
  /** GitHub's last reply, when there was one. */
  live: PrDetail | null;
}

/** Whether the stored files are known to belong to the known head. */
export function snapshotAgrees(pr: { filesHeadSha: string | null; headSha: string }): boolean {
  return pr.filesHeadSha !== null && pr.filesHeadSha === pr.headSha;
}

/** Reads of one refresh: the first one, and one more if the head moved. */
const ATTEMPTS = 2;

/**
 * Read the PR from GitHub and replace its snapshot, only if the head is the
 * same before and after the files and commits are read. Never throws: the
 * stored snapshot stays readable whatever happens here.
 *
 * With a `deadline`, no read, retry or commit starts after its signal fires.
 * A commit that is already running is awaited, so `stored` is always true.
 */
export async function refreshSnapshot(input: {
  db: Db;
  github: () => Promise<GitHubClient>;
  repo: RepoRef;
  prId: string;
  number: number;
  deadline?: RefreshDeadline;
  onError?: (err: unknown) => void;
}): Promise<SnapshotRefresh> {
  const { db, repo, prId, number, deadline } = input;
  const signal = deadline?.signal;
  const options = signal ? { signal } : undefined;
  let live: PrDetail | null = null;
  try {
    signal?.throwIfAborted();
    const gh = await untilAborted(input.github(), signal);
    // It writes nothing, so abandoning its lock wait is safe.
    const startedAt = await untilAborted(takeRefreshStart(db, prId, deadline), signal);
    if (!startedAt) return { status: 'unavailable', live };

    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      signal?.throwIfAborted();
      // Its metadata, and so its head SHA, is read before files and commits.
      const detail = await untilAborted(gh.getPullRequest(repo, number, options), signal);
      live = detail;
      signal?.throwIfAborted();
      const after = await untilAborted(gh.getPullHeadSha(repo, number, options), signal);
      if (after !== detail.head_sha) continue;

      signal?.throwIfAborted();
      // Not raced against the signal: once it writes, the outcome is awaited.
      const outcome = await saveSnapshot(db, prId, startedAt, detail, deadline);
      return { status: outcome === 'gone' ? 'unavailable' : outcome, live };
    }
    return { status: 'unstable', live };
  } catch (err) {
    input.onError?.(err);
    return { status: 'unavailable', live };
  }
}
