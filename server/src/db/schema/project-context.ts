import { pgTable, uuid, text, integer, timestamp, primaryKey, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { now } from './_shared';
import { workspaces } from './core';
import { repos } from './repos';
import { agents } from './agents';
import { skills } from './skills';

// ============================================================ Project context (M5)

/** Ordered doc paths an agent attaches. Paths only; text is read at run time. */
export const agentContextDocs = pgTable(
  'agent_context_docs',
  {
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.agentId, t.path] }),
    agentIdx: index('agent_context_docs_agent_idx').on(t.agentId, t.position),
    wsIdx: index('agent_context_docs_ws_idx').on(t.workspaceId),
  }),
);

/** Ordered doc paths a skill attaches (inherited by every agent using the skill). */
export const skillContextDocs = pgTable(
  'skill_context_docs',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.skillId, t.path] }),
    skillIdx: index('skill_context_docs_skill_idx').on(t.skillId, t.position),
    wsIdx: index('skill_context_docs_ws_idx').on(t.workspaceId),
  }),
);

/** Studio-saved docs: an overlay over the repo file with the same path; survives repo sync. */
export const projectDocsStudio = pgTable(
  'project_docs_studio',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    content: text('content').notNull(),
    /** sha256 of `content`. */
    version: text('version').notNull(),
    /** sha256 of the repo file at save time; null when the file did not exist. */
    repoHash: text('repo_hash'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    repoPathIdx: uniqueIndex('project_docs_studio_repo_path_idx').on(t.repoId, t.path),
    wsIdx: index('project_docs_studio_ws_idx').on(t.workspaceId),
  }),
);

/** Folders created from the studio (git does not track empty directories). */
export const projectDocFolders = pgTable(
  'project_doc_folders',
  {
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    createdAt: now(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.repoId, t.path] }),
    wsIdx: index('project_doc_folders_ws_idx').on(t.workspaceId),
  }),
);

/** One row per repo: state of the doc chunk index. */
export const projectContextIndex = pgTable(
  'project_context_index',
  {
    repoId: uuid('repo_id')
      .primaryKey()
      .references(() => repos.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    state: text('state', { enum: ['idle', 'running', 'failed'] }).notNull().default('idle'),
    indexedFiles: integer('indexed_files').notNull().default(0),
    chunks: integer('chunks').notNull().default(0),
    indexedAt: timestamp('indexed_at', { withTimezone: true }),
    error: text('error'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({ wsIdx: index('project_context_index_ws_idx').on(t.workspaceId) }),
);

/** Content hash per indexed doc: change detection so unchanged docs are not re-embedded. */
export const projectDocIndexEntries = pgTable(
  'project_doc_index_entries',
  {
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    contentHash: text('content_hash').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.repoId, t.path] }) }),
);
