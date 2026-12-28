import { performance } from 'node:perf_hooks';
import { eq } from 'drizzle-orm';
import type { PrBrief } from '@devdigest/shared';
import type { Db, Tx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { lockPullWithDeadline, type RefreshDeadline } from '../pulls/repository.js';
import { readStoredBrief } from './helpers.js';

/** The PR row as it was while the save held its lock. */
export type LockedPull = typeof t.pullRequests.$inferSelect;

export type SaveBriefResult =
  /** Written. */
  | { kind: 'saved'; brief: PrBrief; pull: LockedPull }
  /**
   * The stored brief was kept (AC-98): its generation started later, or it is of
   * the current snapshot and this one is not.
   */
  | { kind: 'superseded'; brief: PrBrief; pull: LockedPull }
  /** The head did not move but the snapshot no longer belongs to it (AC-99). */
  | { kind: 'unconfirmed' }
  /** The PR was deleted meanwhile. */
  | { kind: 'gone' };

async function storedJson(db: Db | Tx, prId: string): Promise<unknown> {
  const [row] = await db.select({ json: t.prBrief.json }).from(t.prBrief).where(eq(t.prBrief.prId, prId));
  return row?.json;
}

/** SQL of the PR Brief: the one `pr_brief` row of a PR. It checks no tenancy. */
export class BriefRepository {
  constructor(private db: Db) {}

  /** The stored brief, or null when there is none or it cannot be read as one. */
  async get(prId: string): Promise<PrBrief | null> {
    return readStoredBrief(await storedJson(this.db, prId));
  }

  /**
   * Store `brief` under the PR row lock, so the head check, the "later start
   * wins" check and the write are one step. The lock wait is bounded by the
   * deadline, which is checked again before the write: too late means it throws
   * and nothing is written. Once the write starts it is not abandoned.
   */
  save(prId: string, brief: PrBrief, deadline: RefreshDeadline): Promise<SaveBriefResult> {
    return this.db.transaction(async (tx): Promise<SaveBriefResult> => {
      const pull = await lockPullWithDeadline(tx, prId, deadline);
      if (!pull) return { kind: 'gone' };
      const startSha = brief.meta.snapshot_sha;
      if (pull.headSha === startSha && pull.filesHeadSha !== startSha) return { kind: 'unconfirmed' };
      const stored = readStoredBrief(await storedJson(tx, prId));
      // The stamp is taken just after the snapshot is read, so a generation of an
      // older snapshot can hold the later one: the current snapshot's brief stays.
      const storedIsCurrent = stored?.meta.snapshot_sha === pull.filesHeadSha && startSha !== pull.filesHeadSha;
      if (stored && (storedIsCurrent || Date.parse(stored.meta.started_at) > Date.parse(brief.meta.started_at))) {
        return { kind: 'superseded', brief: stored, pull };
      }
      // The last check before the first write. The lock can be granted at the very
      // end of the time, before the abort signal's timer has run.
      deadline.signal.throwIfAborted();
      if (performance.now() >= deadline.at) throw new DOMException('Brief deadline passed', 'TimeoutError');
      await tx
        .insert(t.prBrief)
        .values({ prId, json: brief })
        .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: brief } });
      return { kind: 'saved', brief, pull };
    });
  }
}
