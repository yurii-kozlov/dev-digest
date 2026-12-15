import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { ChangedFile } from '../domain/history.js';
import type { HistoryStore, PullRef } from '../application/ports.js';

/** Drizzle implementation of the `HistoryStore` port. The PR lookup is scoped to the workspace. */
export class PrHistoryRepository implements HistoryStore {
  constructor(private db: Db) {}

  async findPull(workspaceId: string, prId: string): Promise<PullRef | null> {
    const [row] = await this.db
      .select({ owner: t.repos.owner, name: t.repos.name, number: t.pullRequests.number })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row ?? null;
  }

  async listChangedFiles(prId: string): Promise<ChangedFile[]> {
    return this.db
      .select({ path: t.prFiles.path, additions: t.prFiles.additions, deletions: t.prFiles.deletions })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path));
  }
}
