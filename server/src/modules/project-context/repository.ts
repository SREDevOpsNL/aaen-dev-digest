import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { CLONE_JOB_KIND } from '../repos/constants.js';
import { RESYNC_JOB_KIND } from '../repo-intel/constants.js';
import { lockAgent } from '../_shared/agent-skill-links.js';
import type { AttachedDoc } from './candidates.js';

export type OwnerKind = 'agent' | 'skill';

export interface NamedRef {
  id: string;
  name: string;
}

export interface UsedBy {
  agents: NamedRef[];
  skills: NamedRef[];
}

export class ContextRepository {
  constructor(private db: Db) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  // ---- owners -------------------------------------------------------------

  async ownerExists(workspaceId: string, kind: OwnerKind, ownerId: string): Promise<boolean> {
    const table = kind === 'agent' ? t.agents : t.skills;
    const [row] = await this.db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.workspaceId, workspaceId), eq(table.id, ownerId)));
    return row !== undefined;
  }

  /** Lock the owner row (`FOR UPDATE`), so overlapping saves serialise (AC-38). */
  async lockOwner(tx: Tx, workspaceId: string, kind: OwnerKind, ownerId: string): Promise<boolean> {
    if (kind === 'agent') return (await lockAgent(tx, workspaceId, ownerId)) !== undefined;
    const [row] = await tx
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, ownerId)))
      .for('update');
    return row !== undefined;
  }

  /** Those of `ids` that are repositories of the workspace. */
  async reposByIds(workspaceId: string, ids: readonly string[], db: Db | Tx = this.db) {
    if (ids.length === 0) return [];
    return db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), inArray(t.repos.id, [...ids])));
  }

  // ---- lists --------------------------------------------------------------

  /** The owner's documents in list order. */
  async docs(
    workspaceId: string,
    kind: OwnerKind,
    ownerId: string,
    db: Db | Tx = this.db,
  ): Promise<(AttachedDoc & { position: number })[]> {
    const table = kind === 'agent' ? t.agentContextDocs : t.skillContextDocs;
    const owner = kind === 'agent' ? t.agentContextDocs.agentId : t.skillContextDocs.skillId;
    return db
      .select({ repoId: table.repoId, path: table.path, position: table.position })
      .from(table)
      .where(and(eq(table.workspaceId, workspaceId), eq(owner, ownerId)))
      .orderBy(asc(table.position), asc(table.path));
  }

  /** The documents of several skills of the workspace, each skill's in its list order. */
  async skillDocs(workspaceId: string, skillIds: readonly string[]) {
    if (skillIds.length === 0) return [];
    return this.db
      .select({
        skillId: t.skillContextDocs.skillId,
        repoId: t.skillContextDocs.repoId,
        path: t.skillContextDocs.path,
      })
      .from(t.skillContextDocs)
      .where(
        and(
          eq(t.skillContextDocs.workspaceId, workspaceId),
          inArray(t.skillContextDocs.skillId, [...skillIds]),
        ),
      )
      .orderBy(asc(t.skillContextDocs.position), asc(t.skillContextDocs.path));
  }

  /** Replace the whole list; `position` is the index (AC-30). */
  async replaceDocs(
    tx: Tx,
    workspaceId: string,
    kind: OwnerKind,
    ownerId: string,
    docs: readonly AttachedDoc[],
  ): Promise<void> {
    const rows = docs.map((d, position) => ({ workspaceId, repoId: d.repoId, path: d.path, position }));
    if (kind === 'agent') {
      await tx.delete(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, ownerId));
      if (rows.length > 0) {
        await tx.insert(t.agentContextDocs).values(rows.map((r) => ({ ...r, agentId: ownerId })));
      }
    } else {
      await tx.delete(t.skillContextDocs).where(eq(t.skillContextDocs.skillId, ownerId));
      if (rows.length > 0) {
        await tx.insert(t.skillContextDocs).values(rows.map((r) => ({ ...r, skillId: ownerId })));
      }
    }
  }

  // ---- used by ------------------------------------------------------------

  /**
   * Per path of one repository: the agents that hold it directly or through a
   * linked skill, and the skills that hold it. Disabled ones count (AC-16).
   */
  async usedBy(workspaceId: string, repoId: string): Promise<Map<string, UsedBy>> {
    const direct = await this.db
      .select({ path: t.agentContextDocs.path, agentId: t.agents.id, agentName: t.agents.name })
      .from(t.agentContextDocs)
      .innerJoin(
        t.agents,
        and(eq(t.agents.id, t.agentContextDocs.agentId), eq(t.agents.workspaceId, workspaceId)),
      )
      .where(and(eq(t.agentContextDocs.workspaceId, workspaceId), eq(t.agentContextDocs.repoId, repoId)));
    const viaSkill = await this.db
      .select({
        path: t.skillContextDocs.path,
        skillId: t.skills.id,
        skillName: t.skills.name,
        agentId: t.agents.id,
        agentName: t.agents.name,
      })
      .from(t.skillContextDocs)
      .innerJoin(
        t.skills,
        and(eq(t.skills.id, t.skillContextDocs.skillId), eq(t.skills.workspaceId, workspaceId)),
      )
      .leftJoin(t.agentSkills, eq(t.agentSkills.skillId, t.skills.id))
      .leftJoin(t.agents, and(eq(t.agents.id, t.agentSkills.agentId), eq(t.agents.workspaceId, workspaceId)))
      .where(and(eq(t.skillContextDocs.workspaceId, workspaceId), eq(t.skillContextDocs.repoId, repoId)));

    const byPath = new Map<string, { agents: Map<string, string>; skills: Map<string, string> }>();
    const entry = (path: string) => {
      let found = byPath.get(path);
      if (!found) byPath.set(path, (found = { agents: new Map(), skills: new Map() }));
      return found;
    };
    for (const row of direct) entry(row.path).agents.set(row.agentId, row.agentName);
    for (const row of viaSkill) {
      const found = entry(row.path);
      found.skills.set(row.skillId, row.skillName);
      if (row.agentId !== null) found.agents.set(row.agentId, row.agentName!);
    }
    const refs = (map: Map<string, string>) =>
      [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return new Map(
      [...byPath].map(([path, v]) => [path, { agents: refs(v.agents), skills: refs(v.skills) }]),
    );
  }

  // ---- clone jobs ---------------------------------------------------------

  private ofRepo(workspaceId: string, repoId: string) {
    return and(eq(t.jobs.workspaceId, workspaceId), sql`${t.jobs.payload}->>'repoId' = ${repoId}`);
  }

  /** Status of the repository's newest clone job; older ones may be left over from a restart. */
  async newestCloneStatus(workspaceId: string, repoId: string) {
    const [row] = await this.db
      .select({ status: t.jobs.status })
      .from(t.jobs)
      .where(and(this.ofRepo(workspaceId, repoId), eq(t.jobs.kind, CLONE_JOB_KIND)))
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row?.status ?? null;
  }

  /** When the newest successful clone or resync finished (AC-9). */
  async lastSyncedAt(workspaceId: string, repoId: string): Promise<Date | null> {
    const [row] = await this.db
      .select({ finishedAt: t.jobs.finishedAt })
      .from(t.jobs)
      .where(
        and(
          this.ofRepo(workspaceId, repoId),
          inArray(t.jobs.kind, [CLONE_JOB_KIND, RESYNC_JOB_KIND]),
          eq(t.jobs.status, 'done'),
          isNotNull(t.jobs.finishedAt),
        ),
      )
      .orderBy(desc(t.jobs.finishedAt))
      .limit(1);
    return row?.finishedAt ?? null;
  }
}
