import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { PrDetail } from '@devdigest/shared';
import type { Db, Tx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { nextStartStamp } from '../_shared/start-stamp.js';

/**
 * SQL of the pulls module. Nothing here calls GitHub: these back lookups that
 * must stay cheap, and the writes of what a caller has already read.
 */

/** Postgres text cannot hold NUL. Replaced one for one, so line numbers stay. */
const storableText = (text: string) => text.replaceAll('\u0000', '\uFFFD');

/** Whether `repoId` is a repository of `workspaceId`. */
export async function repoInWorkspace(db: Db, workspaceId: string, repoId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: t.repos.id })
    .from(t.repos)
    .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
  return row !== undefined;
}

/** The imported PR `number` of `repoId` in `workspaceId`, or undefined. */
export async function findPullByNumber(db: Db, workspaceId: string, repoId: string, number: number) {
  const [row] = await db
    .select({
      id: t.pullRequests.id,
      number: t.pullRequests.number,
      title: t.pullRequests.title,
      status: t.pullRequests.status,
      headSha: t.pullRequests.headSha,
      filesCount: t.pullRequests.filesCount,
    })
    .from(t.pullRequests)
    .where(
      and(
        eq(t.pullRequests.workspaceId, workspaceId),
        eq(t.pullRequests.repoId, repoId),
        eq(t.pullRequests.number, number),
      ),
    );
  return row;
}

/**
 * The stored PR with its files (by path) and commits (by date), all read from
 * one database snapshot, so a concurrent refresh is seen whole or not at all.
 */
export function readSnapshot(db: Db, prId: string) {
  return db.transaction(
    async (tx) => {
      const [pr] = await tx.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
      if (!pr) return undefined;
      const files = await tx
        .select()
        .from(t.prFiles)
        .where(eq(t.prFiles.prId, prId))
        .orderBy(asc(t.prFiles.path));
      const commits = await tx
        .select()
        .from(t.prCommits)
        .where(eq(t.prCommits.prId, prId))
        .orderBy(asc(t.prCommits.committedAt), asc(t.prCommits.sha));
      return { pr, files, commits };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

/** A caller's time limit for a refresh. */
export interface RefreshDeadline {
  signal: AbortSignal;
  /** The same moment on the `performance.now()` clock, to bound lock waits. */
  at: number;
}

/**
 * Lock the PR row for the rest of the transaction and return it, waiting no
 * longer than the deadline allows; throws if the deadline's signal has fired by
 * the time the lock is held. Exported so that other writers ordered on this row
 * (the brief's save) wait the same bounded way.
 */
export async function lockPullWithDeadline(
  tx: Tx,
  prId: string,
  deadline: RefreshDeadline | undefined,
) {
  if (deadline) {
    // At least 1 ms: 0 would mean no limit.
    const ms = Math.max(1, Math.ceil(deadline.at - performance.now()));
    await tx.execute(sql`select set_config('lock_timeout', ${String(ms)}, true)`);
  }
  const [row] = await tx
    .select()
    .from(t.pullRequests)
    .where(eq(t.pullRequests.id, prId))
    .for('update');
  deadline?.signal.throwIfAborted();
  return row;
}

/**
 * The start stamp of a refresh, taken under the PR row lock, so every head a
 * sync stores is wholly before it or wholly after it. Null if the PR is gone.
 */
export function takeRefreshStart(
  db: Db,
  prId: string,
  deadline?: RefreshDeadline,
): Promise<Date | null> {
  return db.transaction(async (tx) => {
    const row = await lockPullWithDeadline(tx, prId, deadline);
    return row ? nextStartStamp(row.snapshotStartedAt, row.headSyncedAt) : null;
  });
}

/**
 * Replace the stored snapshot with what a refresh that started at `startedAt`
 * read, as one change. `superseded`: a later refresh has already stored one.
 * The known head is left alone when a sync stored a different one meanwhile.
 */
export function saveSnapshot(
  db: Db,
  prId: string,
  startedAt: Date,
  detail: PrDetail,
  deadline?: RefreshDeadline,
): Promise<'stored' | 'superseded' | 'gone'> {
  return db.transaction(async (tx) => {
    const row = await lockPullWithDeadline(tx, prId, deadline);
    if (!row) return 'gone';
    if (row.snapshotStartedAt && row.snapshotStartedAt > startedAt) return 'superseded';

    await tx.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
    if (detail.files.length > 0) {
      await tx.insert(t.prFiles).values(
        detail.files.map((f) => ({
          prId,
          path: storableText(f.path),
          additions: f.additions,
          deletions: f.deletions,
          patch: f.patch == null ? null : storableText(f.patch),
        })),
      );
    }
    await tx.delete(t.prCommits).where(eq(t.prCommits.prId, prId));
    if (detail.commits.length > 0) {
      await tx.insert(t.prCommits).values(
        detail.commits.map((c) => ({
          prId,
          sha: storableText(c.sha),
          message: storableText(c.message),
          author: storableText(c.author),
          committedAt: c.committed_at ? new Date(c.committed_at) : null,
        })),
      );
    }

    const headSha = storableText(detail.head_sha);
    const syncedSince =
      row.headSyncedAt !== null && row.headSyncedAt > startedAt && row.headSha !== headSha;
    await tx
      .update(t.pullRequests)
      .set({
        body: detail.body == null ? null : storableText(detail.body),
        // Diff stats aren't on GitHub's PR-list payload — they come from the detail.
        additions: detail.additions,
        deletions: detail.deletions,
        filesCount: detail.files_count,
        filesHeadSha: headSha,
        snapshotStartedAt: startedAt,
        ...(syncedSince ? {} : { headSha }),
      })
      .where(eq(t.pullRequests.id, prId));
    return 'stored';
  });
}

/** A PR as the list sync or polling learned it. */
export type SyncedPull = typeof t.pullRequests.$inferInsert;

/**
 * The one write of the list sync and polling: insert a new PR, or update the
 * title, head, state and date of a known one. `headSyncedAt` is stamped under
 * the row lock, and only when the head really changes. The snapshot is untouched.
 */
export async function saveSyncedPull(db: Db, synced: SyncedPull): Promise<void> {
  // One bad character must not stop the sync of the whole list.
  const pull: SyncedPull = {
    ...synced,
    title: storableText(synced.title),
    author: storableText(synced.author),
    branch: storableText(synced.branch),
    base: storableText(synced.base),
    headSha: storableText(synced.headSha),
  };
  // Loops only when another writer inserted the row first: then lock and update it.
  for (;;) {
    const written = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          id: t.pullRequests.id,
          headSha: t.pullRequests.headSha,
          snapshotStartedAt: t.pullRequests.snapshotStartedAt,
          headSyncedAt: t.pullRequests.headSyncedAt,
        })
        .from(t.pullRequests)
        .where(
          and(eq(t.pullRequests.repoId, pull.repoId), eq(t.pullRequests.number, pull.number)),
        )
        .for('update');
      if (row) {
        await tx
          .update(t.pullRequests)
          .set({
            title: pull.title,
            headSha: pull.headSha,
            status: pull.status,
            updatedAt: pull.updatedAt,
            ...(row.headSha !== pull.headSha
              ? { headSyncedAt: nextStartStamp(row.snapshotStartedAt, row.headSyncedAt) }
              : {}),
          })
          .where(eq(t.pullRequests.id, row.id));
        return true;
      }
      const inserted = await tx
        .insert(t.pullRequests)
        .values(pull)
        .onConflictDoNothing({ target: [t.pullRequests.repoId, t.pullRequests.number] })
        .returning({ id: t.pullRequests.id });
      return inserted.length > 0;
    });
    if (written) return;
  }
}

/**
 * List-statistics backfill of a PR that has no stored snapshot. Returns whether
 * it wrote: a snapshot stored meanwhile keeps its own statistics.
 */
export async function backfillStats(
  db: Db,
  prId: string,
  stats: { additions: number; deletions: number; filesCount: number },
): Promise<boolean> {
  const updated = await db
    .update(t.pullRequests)
    .set(stats)
    .where(and(eq(t.pullRequests.id, prId), isNull(t.pullRequests.filesHeadSha)))
    .returning({ id: t.pullRequests.id });
  return updated.length > 0;
}
