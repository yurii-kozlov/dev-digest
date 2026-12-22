import { eq } from 'drizzle-orm';
import { PrBriefRecord } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { BriefStore } from '../application/ports.js';

/**
 * Drizzle implementation of the `BriefStore` port. It touches `pr_brief` only:
 * the caller checks the PR's workspace through the pulls module first.
 */
export class BriefRepository implements BriefStore {
  constructor(private db: Db) {}

  async get(prId: string): Promise<PrBriefRecord | null> {
    const [row] = await this.db
      .select({ json: t.prBrief.json })
      .from(t.prBrief)
      .where(eq(t.prBrief.prId, prId));
    if (!row) return null;
    // A stored value that does not match the contract counts as no brief.
    const parsed = PrBriefRecord.safeParse(row.json);
    return parsed.success ? parsed.data : null;
  }

  async save(prId: string, record: PrBriefRecord): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json: record })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: record } });
  }
}
