import { pgTable, uuid, text, integer, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { now } from './_shared';
import { workspaces } from './core';
import { repos } from './repos';
import { agents } from './agents';
import { skills } from './skills';

// ============================================================ Project Context

/** Repository documents attached to an agent, in `position` order (L05, SPEC-06). */
export const agentContextDocs = pgTable(
  'agent_context_docs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
    createdAt: now(),
  },
  (t) => ({
    uq: uniqueIndex('agent_context_docs_owner_repo_path_uq').on(t.agentId, t.repoId, t.path),
    wsRepoIdx: index('agent_context_docs_ws_repo_idx').on(t.workspaceId, t.repoId),
  }),
);

/** The same list for a skill. */
export const skillContextDocs = pgTable(
  'skill_context_docs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
    createdAt: now(),
  },
  (t) => ({
    uq: uniqueIndex('skill_context_docs_owner_repo_path_uq').on(t.skillId, t.repoId, t.path),
    wsRepoIdx: index('skill_context_docs_ws_repo_idx').on(t.workspaceId, t.repoId),
  }),
);
