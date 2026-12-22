import { and, eq, sql } from 'drizzle-orm';
import type { PrDetail, PrMeta } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  PullDiffStats,
  PullLookup,
  PullMissingStats,
  PullRepoRef,
  PullStore,
  StoredPull,
} from './ports.js';
import { deriveReviewStatus } from './status.js';

/** Drizzle implementation of the pulls `PullStore` port. */
export class PullRepository implements PullStore {
  constructor(private db: Db) {}

  async findRepo(workspaceId: string, repoId: string): Promise<PullRepoRef | undefined> {
    const [repo] = await this.db
      .select({ id: t.repos.id, owner: t.repos.owner, name: t.repos.name })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return repo;
  }

  async findLookup(workspaceId: string, prId: string): Promise<PullLookup | undefined> {
    const [row] = await this.db
      .select({
        repoId: t.pullRequests.repoId,
        headSha: t.pullRequests.headSha,
        owner: t.repos.owner,
        name: t.repos.name,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!row) return undefined;
    return { repo: { id: row.repoId, owner: row.owner, name: row.name }, headSha: row.headSha };
  }

  async findByNumber(
    workspaceId: string,
    repoId: string,
    number: number,
  ): Promise<PrMeta | undefined> {
    const [r] = await this.db
      .select()
      .from(t.pullRequests)
      .where(
        and(
          eq(t.pullRequests.workspaceId, workspaceId),
          eq(t.pullRequests.repoId, repoId),
          eq(t.pullRequests.number, number),
        ),
      );
    if (!r) return undefined;
    return {
      id: r.id,
      number: r.number,
      title: r.title,
      author: r.author,
      branch: r.branch,
      base: r.base,
      head_sha: r.headSha,
      additions: r.additions,
      deletions: r.deletions,
      files_count: r.filesCount,
      status: deriveReviewStatus({
        ghStatus: r.status,
        lastReviewedSha: r.lastReviewedSha,
        headSha: r.headSha,
        updatedAt: r.updatedAt,
        now: Date.now(),
      }),
      opened_at: r.openedAt?.toISOString() ?? null,
      updated_at: r.updatedAt?.toISOString() ?? null,
    };
  }

  async upsertFromGitHub(workspaceId: string, repoId: string, pulls: PrMeta[]): Promise<void> {
    // A single INSERT … ON CONFLICT can't touch the same row twice, so keep the
    // last entry per PR number (pagination overlap would otherwise fail the batch).
    const unique = [...new Map(pulls.map((pr) => [pr.number, pr])).values()];
    if (unique.length === 0) return;
    // One statement for the whole page instead of one round trip per PR.
    // On conflict only the fields GitHub can change are refreshed; diff stats
    // keep their backfilled values.
    await this.db
      .insert(t.pullRequests)
      .values(
        unique.map((pr) => ({
          workspaceId,
          repoId,
          number: pr.number,
          title: pr.title,
          author: pr.author,
          branch: pr.branch,
          base: pr.base,
          headSha: pr.head_sha,
          additions: pr.additions,
          deletions: pr.deletions,
          filesCount: pr.files_count,
          status: pr.status,
          openedAt: pr.opened_at ? new Date(pr.opened_at) : null,
          updatedAt: pr.updated_at ? new Date(pr.updated_at) : null,
        })),
      )
      .onConflictDoUpdate({
        target: [t.pullRequests.repoId, t.pullRequests.number],
        set: {
          title: sql`excluded.title`,
          headSha: sql`excluded.head_sha`,
          status: sql`excluded.status`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  async listMissingDiffStats(repoId: string, limit: number): Promise<PullMissingStats[]> {
    return this.db
      .select({ id: t.pullRequests.id, number: t.pullRequests.number })
      .from(t.pullRequests)
      .where(
        and(
          eq(t.pullRequests.repoId, repoId),
          eq(t.pullRequests.additions, 0),
          eq(t.pullRequests.deletions, 0),
          eq(t.pullRequests.filesCount, 0),
        ),
      )
      .limit(limit);
  }

  async updateDiffStats(pullId: string, stats: PullDiffStats): Promise<void> {
    await this.db
      .update(t.pullRequests)
      .set({
        additions: stats.additions,
        deletions: stats.deletions,
        filesCount: stats.filesCount,
      })
      .where(eq(t.pullRequests.id, pullId));
  }

  async markPolled(repoId: string, at: Date): Promise<void> {
    await this.db.update(t.repos).set({ lastPolledAt: at }).where(eq(t.repos.id, repoId));
  }

  async findDetail(workspaceId: string, prId: string): Promise<StoredPull | undefined> {
    // One snapshot, so a parallel `saveDetail` can't mix a commit with other files.
    return this.db.transaction(
      async (tx) => {
        const [row] = await tx
          .select({ pr: t.pullRequests, owner: t.repos.owner, name: t.repos.name })
          .from(t.pullRequests)
          .innerJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
          .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
        if (!row) return undefined;
        const { pr } = row;
        const files = await tx.select().from(t.prFiles).where(eq(t.prFiles.prId, pr.id));
        const commits = await tx.select().from(t.prCommits).where(eq(t.prCommits.prId, pr.id));
        return {
          repo: { id: pr.repoId, owner: row.owner, name: row.name },
          detail: {
            id: pr.id,
            number: pr.number,
            title: pr.title,
            author: pr.author,
            branch: pr.branch,
            base: pr.base,
            head_sha: pr.headSha,
            additions: pr.additions,
            deletions: pr.deletions,
            files_count: pr.filesCount,
            status: pr.status as PrDetail['status'],
            opened_at: pr.openedAt?.toISOString() ?? null,
            updated_at: pr.updatedAt?.toISOString() ?? null,
            body: pr.body ?? null,
            files: files.map((f) => ({
              path: f.path,
              additions: f.additions,
              deletions: f.deletions,
              patch: f.patch ?? null,
            })),
            commits: commits.map((c) => ({
              sha: c.sha,
              message: c.message,
              author: c.author,
              committed_at: c.committedAt?.toISOString() ?? null,
            })),
          },
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async saveDetail(prId: string, detail: PrDetail): Promise<void> {
    await this.db.transaction(async (tx) => {
      // The PR row is locked first: a parallel save or list sync waits, so the
      // delete + insert below can't leave duplicate files or commits.
      const [stored] = await tx
        .select({ updatedAt: t.pullRequests.updatedAt })
        .from(t.pullRequests)
        .where(eq(t.pullRequests.id, prId))
        .for('update');
      // A detail read before a push that the list sync has since stored must not
      // bring the older commit back.
      if (stored?.updatedAt && detail.updated_at && new Date(detail.updated_at) < stored.updatedAt) {
        return;
      }

      await tx
        .update(t.pullRequests)
        .set({
          headSha: detail.head_sha,
          body: detail.body ?? null,
          // Diff stats aren't on GitHub's PR-list payload — backfill them from
          // the detail fetch so the Pull Requests list shows real size/files.
          additions: detail.additions,
          deletions: detail.deletions,
          filesCount: detail.files_count,
        })
        .where(eq(t.pullRequests.id, prId));

      await tx.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
      if (detail.files.length > 0) {
        await tx.insert(t.prFiles).values(
          detail.files.map((f) => ({
            prId,
            path: f.path,
            additions: f.additions,
            deletions: f.deletions,
            patch: f.patch ?? null,
          })),
        );
      }
      await tx.delete(t.prCommits).where(eq(t.prCommits.prId, prId));
      if (detail.commits.length > 0) {
        await tx.insert(t.prCommits).values(
          detail.commits.map((c) => ({
            prId,
            sha: c.sha,
            message: c.message,
            author: c.author,
            committedAt: c.committed_at ? new Date(c.committed_at) : null,
          })),
        );
      }
    });
  }
}
