import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { PrMeta, PrDetail, GitHubClient, PrReviewComment } from '@devdigest/shared';
import { PrCommentInput } from '@devdigest/shared';
import * as t from '../../db/schema.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { deriveReviewStatus, latestReviewPerAgent, totalCostPerPr } from './status.js';
import { createPullSyncService } from './index.js';
import { findingRowToDto } from '../reviews/helpers.js';

/**
 * F1 — pulls module. PR import via Octokit (list + per-PR detail).
 *   GET /repos/:id/pulls → list PRs for a repo (open + recently merged/closed,
 *                          synced from GitHub, persisted). `status` is GitHub's
 *                          merge state (open/merged/closed).
 *   GET /repos/:id/pulls/:number → one persisted PR (PrMeta) by GitHub number;
 *                          DB-only, no GitHub sync
 *   GET /pulls/:id       → full PR detail (diff/files, commits, body, linked issue)
 *
 * Import is idempotent (unique repo_id+number). Review trigger is MANUAL
 * and owned by A2 — this module only imports/reads.
 */
export default async function pullsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;

  const pullSync = createPullSyncService(container);

  app.get('/repos/:id/pulls', { schema: { params: IdParams } }, async (req): Promise<PrMeta[]> => {
    const { workspaceId } = await getContext(container, req);
    const repo = await pullSync.findRepo(workspaceId, req.params.id);

    // Local-first: sync from GitHub (and backfill diff stats) when a token is
    // configured, but never fail the read — imported/seeded PRs stay viewable offline.
    await pullSync.refreshForList(workspaceId, repo, req.log);

    const rows = await container.db
      .select()
      .from(t.pullRequests)
      .where(eq(t.pullRequests.repoId, repo.id));

    // Per PR, from reviews (computed on read; the list is small, so one
    // IN-query per table + JS grouping is cheap):
    //  - SCORE (score ring): the latest review's score.
    //  - FINDINGS (Findings column: severity counts + hover popover): the
    //    latest review of each agent, combined (see latestReviewPerAgent).
    const prIds = rows.map((r) => r.id);
    const latestScoreByPr = new Map<string, number | null>();
    const findingsByPr = new Map<string, ReturnType<typeof findingRowToDto>[]>();
    if (prIds.length > 0) {
      const reviewRows = await container.db
        .select({
          id: t.reviews.id,
          prId: t.reviews.prId,
          agentId: t.reviews.agentId,
          score: t.reviews.score,
        })
        .from(t.reviews)
        .where(and(inArray(t.reviews.prId, prIds), eq(t.reviews.kind, 'review')))
        .orderBy(desc(t.reviews.createdAt));
      // Rows are newest-first → first seen per PR is the latest review.
      for (const rv of reviewRows) {
        if (!latestScoreByPr.has(rv.prId)) latestScoreByPr.set(rv.prId, rv.score);
      }
      const currentReviews = latestReviewPerAgent(reviewRows);
      const prByReview = new Map<string, string>();
      for (const [prId, reviews] of currentReviews) {
        findingsByPr.set(prId, []);
        for (const rv of reviews) prByReview.set(rv.id, prId);
      }
      if (prByReview.size > 0) {
        const findingRows = await container.db
          .select()
          .from(t.findings)
          .where(inArray(t.findings.reviewId, [...prByReview.keys()]));
        for (const f of findingRows) {
          findingsByPr.get(prByReview.get(f.reviewId)!)!.push(findingRowToDto(f));
        }
      }
    }

    // TOTAL agent-run COST per PR (Cost column): the sum over every run with
    // a known cost; per-run cost is shown on the PR's Agent runs tab.
    let costByPr = new Map<string, number>();
    if (prIds.length > 0) {
      const runRows = await container.db
        .select({ prId: t.agentRuns.prId, costUsd: t.agentRuns.costUsd })
        .from(t.agentRuns)
        .where(inArray(t.agentRuns.prId, prIds));
      costByPr = totalCostPerPr(runRows);
    }

    const now = Date.now();
    return rows.map((r) => {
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
          now,
        }),
        opened_at: r.openedAt?.toISOString() ?? null,
        updated_at: r.updatedAt?.toISOString() ?? null,
        score: latestScoreByPr.get(r.id) ?? null,
        cost_usd: costByPr.get(r.id) ?? null,
        findings: findingsByPr.get(r.id) ?? null,
      };
    });
  });

  app.get(
    '/repos/:id/pulls/:number',
    { schema: { params: IdParams.extend({ number: z.coerce.number().int().positive() }) } },
    async (req): Promise<PrMeta> => {
      const { workspaceId } = await getContext(container, req);
      return pullSync.getByNumber(workspaceId, req.params.id, req.params.number);
    },
  );

  app.get('/pulls/:id', { schema: { params: IdParams } }, async (req): Promise<PrDetail> => {
    const { workspaceId } = await getContext(container, req);
    const { detail } = await pullSync.refreshDetail(workspaceId, req.params.id, req.log);
    return detail;
  });

  // ---- Inline review comments (Files changed tab) -------------------------
  // Proxied live to GitHub (no local persistence): GET reflects existing PR
  // comments; POST creates one immediately. Keeps the tab in lock-step with
  // GitHub and avoids a stale local mirror.
  async function resolvePrAndRepo(id: string, workspaceId: string) {
    const [pr] = await container.db
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, id)));
    if (!pr) throw new NotFoundError('Pull request not found');
    const [repo] = await container.db.select().from(t.repos).where(eq(t.repos.id, pr.repoId));
    if (!repo) throw new NotFoundError('Repo not found');
    return { pr, repo };
  }

  app.get(
    '/pulls/:id/comments',
    { schema: { params: IdParams } },
    async (req): Promise<PrReviewComment[]> => {
      const { workspaceId } = await getContext(container, req);
      const { pr, repo } = await resolvePrAndRepo(req.params.id, workspaceId);
      let gh: GitHubClient;
      try {
        gh = await container.github();
      } catch (err) {
        app.log.warn({ err }, 'GitHub client unavailable; serving no PR comments');
        return [];
      }
      try {
        return await gh.listReviewComments({ owner: repo.owner, name: repo.name }, pr.number);
      } catch (err) {
        app.log.warn({ err }, 'GitHub review-comments fetch skipped (offline / error)');
        return [];
      }
    },
  );

  app.post(
    '/pulls/:id/comments',
    { schema: { params: IdParams, body: PrCommentInput } },
    async (req): Promise<PrReviewComment> => {
      const { workspaceId } = await getContext(container, req);
      const { pr, repo } = await resolvePrAndRepo(req.params.id, workspaceId);
      const input = req.body;
      let gh: GitHubClient;
      try {
        gh = await container.github();
      } catch {
        throw new AppError(
          'github_unavailable',
          'Connect a GitHub token to post comments.',
          400,
        );
      }
      try {
        return await gh.createReviewComment({ owner: repo.owner, name: repo.name }, pr.number, {
          commitId: pr.headSha,
          path: input.path,
          line: input.line,
          ...(input.side ? { side: input.side } : {}),
          body: input.body,
          ...(input.in_reply_to != null ? { inReplyTo: input.in_reply_to } : {}),
        });
      } catch (err) {
        // GitHub rejects comments on lines outside the diff / on closed PRs (422).
        const msg = err instanceof Error ? err.message : 'Failed to post the comment to GitHub.';
        throw new AppError('github_comment_failed', msg, 400, { cause: String(err) });
      }
    },
  );
}
