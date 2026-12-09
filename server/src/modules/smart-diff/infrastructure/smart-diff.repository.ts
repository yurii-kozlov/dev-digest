import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { ChangedFileStat } from '../domain/smart-diff.js';
import type { SmartDiffStore } from '../application/ports.js';

/** Drizzle implementation of the `SmartDiffStore` port. Reads are scoped through the workspace's PR. */
export class SmartDiffRepository implements Omit<SmartDiffStore, 'latestReviewFindings'> {
  constructor(private db: Db) {}

  async pullExists(workspaceId: string, prId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row !== undefined;
  }

  async listFiles(prId: string): Promise<ChangedFileStat[]> {
    return this.db
      .select({ path: t.prFiles.path, additions: t.prFiles.additions, deletions: t.prFiles.deletions })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path));
  }
}
