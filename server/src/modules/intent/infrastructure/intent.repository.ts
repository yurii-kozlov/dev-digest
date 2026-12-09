import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type {
  IntentChangedFile,
  IntentPull,
  IntentRecord,
  StoredIntent,
} from '../domain/intent.js';
import type { IntentStore } from '../application/ports.js';

/** Drizzle implementation of the `IntentStore` port. Every read is workspace-scoped via the PR. */
export class IntentRepository implements IntentStore {
  constructor(private db: Db) {}

  async findPull(workspaceId: string, prId: string): Promise<IntentPull | undefined> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        number: t.pullRequests.number,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        headSha: t.pullRequests.headSha,
        owner: t.repos.owner,
        name: t.repos.name,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!row) return undefined;
    return {
      id: row.id,
      number: row.number,
      title: row.title,
      body: row.body,
      headSha: row.headSha,
      repo: { owner: row.owner, name: row.name },
    };
  }

  async listChangedFiles(prId: string): Promise<IntentChangedFile[]> {
    return this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path));
  }

  async get(workspaceId: string, prId: string): Promise<StoredIntent | undefined> {
    const [row] = await this.db
      .select({ i: t.prIntent })
      .from(t.prIntent)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prIntent.prId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.prIntent.prId, prId)));
    if (!row) return undefined;
    const i = row.i;
    return {
      pr_id: i.prId,
      summary: i.intent,
      in_scope: i.inScope,
      out_of_scope: i.outOfScope,
      risk_areas: i.riskAreas,
      confidence: i.confidence,
      missing_context: i.missingContext,
      sources: i.sources,
      head_sha: i.headSha,
      provider: i.provider,
      model: i.model,
      created_at: i.createdAt.toISOString(),
    };
  }

  async upsert(prId: string, record: IntentRecord): Promise<void> {
    const c = record.classification;
    const values = {
      intent: c.summary,
      inScope: c.in_scope,
      outOfScope: c.out_of_scope,
      riskAreas: c.risk_areas,
      confidence: c.confidence,
      missingContext: c.missing_context,
      sources: record.sources,
      headSha: record.headSha,
      provider: record.provider,
      model: record.model,
      tokensIn: record.tokensIn,
      tokensOut: record.tokensOut,
      costUsd: record.costUsd,
      createdAt: record.createdAt,
    };
    await this.db
      .insert(t.prIntent)
      .values({ prId, ...values })
      .onConflictDoUpdate({ target: t.prIntent.prId, set: values });
  }
}
