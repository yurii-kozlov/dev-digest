import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { BlastStore } from '../application/ports.js';

/** Drizzle implementation of the `BlastStore` port. Reads are scoped through the workspace's PR. */
export class BlastRepository implements BlastStore {
  constructor(private db: Db) {}

  async findPullRepoId(workspaceId: string, prId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ repoId: t.pullRequests.repoId })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row?.repoId ?? null;
  }

  async listChangedPaths(prId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.prFiles.path })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path));
    return rows.map((r) => r.path);
  }
}
