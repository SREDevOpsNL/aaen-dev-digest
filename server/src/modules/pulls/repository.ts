import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Database-only reads for the pulls module. Nothing here calls GitHub: these
 * back lookups that must stay cheap and free of side effects.
 */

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
