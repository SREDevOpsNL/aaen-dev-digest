import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { prFiles, pullRequests } from '../../db/schema.js';

/** Read the head and paths in one Postgres snapshot, even during a detail refresh. */
export async function getBlastSnapshot(db: Db, workspaceId: string, prId: string) {
  const rows = await db
    .select({
      repoId: pullRequests.repoId,
      headSha: pullRequests.headSha,
      filesHeadSha: pullRequests.filesHeadSha,
      filesCount: pullRequests.filesCount,
      path: prFiles.path,
    })
    .from(pullRequests)
    .leftJoin(prFiles, eq(prFiles.prId, pullRequests.id))
    .where(and(eq(pullRequests.workspaceId, workspaceId), eq(pullRequests.id, prId)));

  const pull = rows[0];
  if (!pull) return undefined;
  const paths = [...new Set(rows.flatMap(({ path }) => path === null ? [] : [path]))];
  return { ...pull, paths };
}
