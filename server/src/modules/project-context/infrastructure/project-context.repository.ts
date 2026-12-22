import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import type { ProjectContextIndexStatus } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type {
  DocChunkRecord,
  ProjectContextStore,
  RepoInfo,
  StudioDoc,
} from '../application/ports.js';

const DOC_SOURCES = ['docs', 'spec'] as const;

/** Drizzle implementation of the project-context ports. Every query is workspace-scoped. */
export class ProjectContextRepository implements ProjectContextStore {
  constructor(private db: Db) {}

  // ---------- repo ----------

  async findRepo(workspaceId: string, repoId: string): Promise<RepoInfo | undefined> {
    const [row] = await this.db
      .select({
        id: t.repos.id,
        owner: t.repos.owner,
        name: t.repos.name,
        defaultBranch: t.repos.defaultBranch,
        clonePath: t.repos.clonePath,
      })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  // ---------- studio overlay ----------

  async listStudioDocs(workspaceId: string, repoId: string): Promise<StudioDoc[]> {
    return this.db
      .select({
        path: t.projectDocsStudio.path,
        content: t.projectDocsStudio.content,
        version: t.projectDocsStudio.version,
        repoHash: t.projectDocsStudio.repoHash,
      })
      .from(t.projectDocsStudio)
      .where(
        and(eq(t.projectDocsStudio.workspaceId, workspaceId), eq(t.projectDocsStudio.repoId, repoId)),
      )
      .orderBy(asc(t.projectDocsStudio.path));
  }

  async getStudioDoc(
    workspaceId: string,
    repoId: string,
    path: string,
  ): Promise<StudioDoc | undefined> {
    const [row] = await this.db
      .select({
        path: t.projectDocsStudio.path,
        content: t.projectDocsStudio.content,
        version: t.projectDocsStudio.version,
        repoHash: t.projectDocsStudio.repoHash,
      })
      .from(t.projectDocsStudio)
      .where(
        and(
          eq(t.projectDocsStudio.workspaceId, workspaceId),
          eq(t.projectDocsStudio.repoId, repoId),
          eq(t.projectDocsStudio.path, path),
        ),
      );
    return row;
  }

  async insertStudioDoc(workspaceId: string, repoId: string, doc: StudioDoc): Promise<boolean> {
    const rows = await this.db
      .insert(t.projectDocsStudio)
      .values({ workspaceId, repoId, ...doc })
      .onConflictDoNothing()
      .returning({ id: t.projectDocsStudio.id });
    return rows.length > 0;
  }

  async updateStudioDoc(
    workspaceId: string,
    repoId: string,
    doc: StudioDoc,
    baseVersion: string,
  ): Promise<boolean> {
    const rows = await this.db
      .update(t.projectDocsStudio)
      .set({
        content: doc.content,
        version: doc.version,
        repoHash: doc.repoHash,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(t.projectDocsStudio.workspaceId, workspaceId),
          eq(t.projectDocsStudio.repoId, repoId),
          eq(t.projectDocsStudio.path, doc.path),
          eq(t.projectDocsStudio.version, baseVersion),
        ),
      )
      .returning({ id: t.projectDocsStudio.id });
    return rows.length > 0;
  }

  async listFolders(workspaceId: string, repoId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.projectDocFolders.path })
      .from(t.projectDocFolders)
      .where(
        and(eq(t.projectDocFolders.workspaceId, workspaceId), eq(t.projectDocFolders.repoId, repoId)),
      )
      .orderBy(asc(t.projectDocFolders.path));
    return rows.map((r) => r.path);
  }

  async insertFolder(workspaceId: string, repoId: string, path: string): Promise<void> {
    await this.db
      .insert(t.projectDocFolders)
      .values({ workspaceId, repoId, path })
      .onConflictDoNothing();
  }

  // ---------- links ----------

  async agentLinks(workspaceId: string, agentId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.agentContextDocs.path })
      .from(t.agentContextDocs)
      .where(
        and(eq(t.agentContextDocs.workspaceId, workspaceId), eq(t.agentContextDocs.agentId, agentId)),
      )
      .orderBy(asc(t.agentContextDocs.position));
    return rows.map((r) => r.path);
  }

  async skillLinks(workspaceId: string, skillId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .where(
        and(eq(t.skillContextDocs.workspaceId, workspaceId), eq(t.skillContextDocs.skillId, skillId)),
      )
      .orderBy(asc(t.skillContextDocs.position));
    return rows.map((r) => r.path);
  }

  async replaceAgentLinks(workspaceId: string, agentId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.agentContextDocs)
        .where(
          and(eq(t.agentContextDocs.workspaceId, workspaceId), eq(t.agentContextDocs.agentId, agentId)),
        );
      if (paths.length === 0) return;
      await tx
        .insert(t.agentContextDocs)
        .values(paths.map((path, position) => ({ agentId, workspaceId, path, position })));
    });
  }

  async replaceSkillLinks(workspaceId: string, skillId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.skillContextDocs)
        .where(
          and(eq(t.skillContextDocs.workspaceId, workspaceId), eq(t.skillContextDocs.skillId, skillId)),
        );
      if (paths.length === 0) return;
      await tx
        .insert(t.skillContextDocs)
        .values(paths.map((path, position) => ({ skillId, workspaceId, path, position })));
    });
  }

  async linksForSkills(workspaceId: string, skillIds: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (skillIds.length === 0) return out;
    const rows = await this.db
      .select({ skillId: t.skillContextDocs.skillId, path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .where(
        and(
          eq(t.skillContextDocs.workspaceId, workspaceId),
          inArray(t.skillContextDocs.skillId, skillIds),
        ),
      )
      .orderBy(asc(t.skillContextDocs.position));
    for (const r of rows) {
      const list = out.get(r.skillId) ?? [];
      list.push(r.path);
      out.set(r.skillId, list);
    }
    return out;
  }

  async usedByAgentsCounts(workspaceId: string): Promise<Map<string, number>> {
    const direct = await this.db
      .select({ agentId: t.agentContextDocs.agentId, path: t.agentContextDocs.path })
      .from(t.agentContextDocs)
      .where(eq(t.agentContextDocs.workspaceId, workspaceId));
    const viaSkill = await this.db
      .select({ agentId: t.agentSkills.agentId, path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .innerJoin(t.skills, eq(t.skills.id, t.skillContextDocs.skillId))
      .innerJoin(t.agentSkills, eq(t.agentSkills.skillId, t.skills.id))
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .where(
        and(
          eq(t.skillContextDocs.workspaceId, workspaceId),
          eq(t.agents.workspaceId, workspaceId),
          eq(t.skills.enabled, true),
          eq(t.agentSkills.enabled, true),
        ),
      );
    const agentsByPath = new Map<string, Set<string>>();
    for (const r of [...direct, ...viaSkill]) {
      const set = agentsByPath.get(r.path) ?? new Set<string>();
      set.add(r.agentId);
      agentsByPath.set(r.path, set);
    }
    return new Map([...agentsByPath].map(([path, agents]) => [path, agents.size]));
  }

  // ---------- index ----------

  async getIndexStatus(workspaceId: string, repoId: string): Promise<ProjectContextIndexStatus> {
    const [row] = await this.db
      .select()
      .from(t.projectContextIndex)
      .where(
        and(eq(t.projectContextIndex.workspaceId, workspaceId), eq(t.projectContextIndex.repoId, repoId)),
      );
    if (!row) return { state: 'idle', indexed_files: 0, chunks: 0, indexed_at: null, error: null };
    return {
      state: row.state,
      indexed_files: row.indexedFiles,
      chunks: row.chunks,
      indexed_at: row.indexedAt ? row.indexedAt.toISOString() : null,
      error: row.error,
    };
  }

  async beginIndexing(workspaceId: string, repoId: string): Promise<boolean> {
    const rows = await this.db
      .insert(t.projectContextIndex)
      .values({ repoId, workspaceId, state: 'running' })
      .onConflictDoUpdate({
        target: t.projectContextIndex.repoId,
        set: { state: 'running', error: null, updatedAt: new Date() },
        setWhere: ne(t.projectContextIndex.state, 'running'),
      })
      .returning({ repoId: t.projectContextIndex.repoId });
    return rows.length > 0;
  }

  async finishIndexing(
    repoId: string,
    result: { indexedFiles: number; chunks: number },
  ): Promise<void> {
    const at = new Date();
    await this.db
      .update(t.projectContextIndex)
      .set({
        state: 'idle',
        indexedFiles: result.indexedFiles,
        chunks: result.chunks,
        indexedAt: at,
        error: null,
        updatedAt: at,
      })
      .where(eq(t.projectContextIndex.repoId, repoId));
  }

  async failIndexing(repoId: string, error: string): Promise<void> {
    await this.db
      .update(t.projectContextIndex)
      .set({ state: 'failed', error, updatedAt: new Date() })
      .where(eq(t.projectContextIndex.repoId, repoId));
  }

  async failAllRunning(): Promise<number> {
    const rows = await this.db
      .update(t.projectContextIndex)
      .set({ state: 'failed', error: 'interrupted by restart', updatedAt: new Date() })
      .where(eq(t.projectContextIndex.state, 'running'))
      .returning({ repoId: t.projectContextIndex.repoId });
    return rows.length;
  }

  async indexEntries(repoId: string): Promise<Map<string, string>> {
    const rows = await this.db
      .select({ path: t.projectDocIndexEntries.path, hash: t.projectDocIndexEntries.contentHash })
      .from(t.projectDocIndexEntries)
      .where(eq(t.projectDocIndexEntries.repoId, repoId));
    return new Map(rows.map((r) => [r.path, r.hash]));
  }

  async replaceDocChunks(
    workspaceId: string,
    repoId: string,
    path: string,
    source: 'docs' | 'spec',
    contentHash: string,
    chunks: DocChunkRecord[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.codeChunks)
        .where(
          and(
            eq(t.codeChunks.repoId, repoId),
            eq(t.codeChunks.path, path),
            inArray(t.codeChunks.source, [...DOC_SOURCES]),
          ),
        );
      if (chunks.length > 0) {
        await tx.insert(t.codeChunks).values(
          chunks.map((c) => ({
            workspaceId,
            repoId,
            path,
            content: c.text,
            embedding: c.embedding,
            source,
          })),
        );
      }
      await tx
        .insert(t.projectDocIndexEntries)
        .values({ repoId, path, contentHash })
        .onConflictDoUpdate({
          target: [t.projectDocIndexEntries.repoId, t.projectDocIndexEntries.path],
          set: { contentHash },
        });
    });
  }

  async removeDocs(repoId: string, paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.codeChunks)
        .where(
          and(
            eq(t.codeChunks.repoId, repoId),
            inArray(t.codeChunks.path, paths),
            inArray(t.codeChunks.source, [...DOC_SOURCES]),
          ),
        );
      await tx
        .delete(t.projectDocIndexEntries)
        .where(
          and(
            eq(t.projectDocIndexEntries.repoId, repoId),
            inArray(t.projectDocIndexEntries.path, paths),
          ),
        );
    });
  }
}
