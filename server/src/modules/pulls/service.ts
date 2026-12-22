import type { GitHubClient, PrDetail, PrMeta } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { PullLookup, PullRepoRef, PullStore, StoredPull, SyncLogger } from './ports.js';
import { DIFF_STATS_BACKFILL_LIMIT } from './constants.js';

/** A PR detail and whether GitHub or the local store supplied it. */
export interface RefreshedPrDetail {
  detail: PrDetail;
  source: 'github' | 'stored';
}

/**
 * PR sync use cases: import the PR list and single PR details from GitHub into
 * the local store. The list sync is shared by `GET /repos/:id/pulls` (tolerant,
 * local-first) and `POST /repos/:id/poll` (explicit, errors surface). No review
 * is ever triggered here: reviews are manual.
 */
export class PullSyncService {
  private readonly pulls: PullStore;
  private readonly github: () => Promise<GitHubClient>;

  constructor(deps: { pulls: PullStore; github: () => Promise<GitHubClient> }) {
    this.pulls = deps.pulls;
    this.github = deps.github;
  }

  async findRepo(workspaceId: string, repoId: string): Promise<PullRepoRef> {
    const repo = await this.pulls.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  /** Persisted PR by number (DB only, no GitHub sync). */
  async getByNumber(workspaceId: string, repoId: string, number: number): Promise<PrMeta> {
    const repo = await this.findRepo(workspaceId, repoId);
    const pr = await this.pulls.findByNumber(workspaceId, repo.id, number);
    if (!pr) throw new NotFoundError('Pull request not found');
    return pr;
  }

  /** A PR's repo and head commit by id (DB only); undefined outside the workspace. */
  async findPull(workspaceId: string, prId: string): Promise<PullLookup | undefined> {
    return this.pulls.findLookup(workspaceId, prId);
  }

  /** The persisted PR detail (DB only, no GitHub call). */
  async storedDetail(workspaceId: string, prId: string): Promise<PrDetail> {
    return (await this.requireStored(workspaceId, prId)).detail;
  }

  /**
   * Local-first detail refresh: fetch the PR from GitHub and save it. A missing
   * token, a GitHub error or a failed save serves the persisted detail instead,
   * so seeded or previously imported PRs stay viewable offline.
   */
  async refreshDetail(workspaceId: string, prId: string, log: SyncLogger): Promise<RefreshedPrDetail> {
    const { repo, detail: stored } = await this.requireStored(workspaceId, prId);

    let fresh: PrDetail;
    try {
      const gh = await this.github();
      fresh = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, stored.number);
    } catch (err) {
      log.warn({ err }, 'GitHub PR detail refresh skipped (no token / offline); serving persisted detail');
      return { detail: stored, source: 'stored' };
    }

    try {
      await this.pulls.saveDetail(prId, fresh);
    } catch (err) {
      // Never log the error itself: a failed query carries patch and body text.
      const error = err instanceof Error ? err.name : typeof err;
      log.warn({ error, number: stored.number }, 'PR detail save failed; serving persisted detail');
      return { detail: stored, source: 'stored' };
    }
    return { detail: { ...fresh, id: prId }, source: 'github' };
  }

  private async requireStored(workspaceId: string, prId: string): Promise<StoredPull> {
    const stored = await this.pulls.findDetail(workspaceId, prId);
    if (!stored) throw new NotFoundError('Pull request not found');
    return stored;
  }

  /**
   * Explicit refresh (`POST /repos/:id/poll`): sync the PR list and stamp
   * `last_polled_at`. A missing GitHub token or a GitHub error propagates.
   */
  async poll(workspaceId: string, repoId: string, now: Date): Promise<{ synced: number }> {
    const repo = await this.findRepo(workspaceId, repoId);
    const gh = await this.github();
    const pulls = await gh.listPullRequests({ owner: repo.owner, name: repo.name });
    await this.pulls.upsertFromGitHub(workspaceId, repo.id, pulls);
    await this.pulls.markPolled(repo.id, now);
    return { synced: pulls.length };
  }

  /**
   * Local-first refresh before listing PRs: sync from GitHub when a token is
   * configured, then backfill diff stats GitHub's list payload lacks. Never
   * throws for GitHub problems, so already-imported PRs stay viewable offline.
   */
  async refreshForList(workspaceId: string, repo: PullRepoRef, log: SyncLogger): Promise<void> {
    let gh: GitHubClient;
    try {
      gh = await this.github();
    } catch (err) {
      log.warn({ err }, 'GitHub client unavailable (no token / offline); serving persisted PRs');
      return;
    }

    try {
      const pulls = await gh.listPullRequests({ owner: repo.owner, name: repo.name });
      await this.pulls.upsertFromGitHub(workspaceId, repo.id, pulls);
    } catch (err) {
      log.warn({ err }, 'GitHub PR sync skipped (no token / offline); serving persisted PRs');
    }

    // Capped per request (each backfill is a detail fetch); the periodic
    // refetch chips away at any remainder.
    const missing = await this.pulls.listMissingDiffStats(repo.id, DIFF_STATS_BACKFILL_LIMIT);
    for (const pr of missing) {
      try {
        const detail = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, pr.number);
        await this.pulls.updateDiffStats(pr.id, {
          additions: detail.additions,
          deletions: detail.deletions,
          filesCount: detail.files_count,
        });
      } catch (err) {
        log.warn({ err, number: pr.number }, 'PR diff-stat backfill skipped');
      }
    }
  }
}
