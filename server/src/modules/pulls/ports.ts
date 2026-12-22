import type { PrDetail, PrMeta } from '@devdigest/shared';

/**
 * Ports the pulls use cases need. Implemented by `PullRepository` (Drizzle) in
 * the outer ring; the service only ever sees these interfaces.
 */

/** The repo fields a PR sync needs (workspace-scoped lookup result). */
export interface PullRepoRef {
  id: string;
  owner: string;
  name: string;
}

/** A persisted PR whose diff stats are still zero (not on GitHub's list payload). */
export interface PullMissingStats {
  id: string;
  number: number;
}

export interface PullDiffStats {
  additions: number;
  deletions: number;
  filesCount: number;
}

/** A persisted PR detail together with the repo it belongs to. */
export interface StoredPull {
  repo: PullRepoRef;
  detail: PrDetail;
}

/** Where a PR lives and its head commit: the light by-id lookup. */
export interface PullLookup {
  repo: PullRepoRef;
  headSha: string;
}

export interface PullStore {
  findRepo(workspaceId: string, repoId: string): Promise<PullRepoRef | undefined>;
  /** One persisted PR by id (workspace-scoped), without its files or commits. */
  findLookup(workspaceId: string, prId: string): Promise<PullLookup | undefined>;
  /** One persisted PR by its GitHub number (workspace-scoped). DB only; no score/cost/findings. */
  findByNumber(workspaceId: string, repoId: string, number: number): Promise<PrMeta | undefined>;
  /** Idempotent import: insert new PRs, refresh title/head/status/updated_at of known ones. */
  upsertFromGitHub(workspaceId: string, repoId: string, pulls: PrMeta[]): Promise<void>;
  listMissingDiffStats(repoId: string, limit: number): Promise<PullMissingStats[]>;
  updateDiffStats(pullId: string, stats: PullDiffStats): Promise<void>;
  markPolled(repoId: string, at: Date): Promise<void>;
  /** Stored PR with its files and commits (workspace-scoped), read as one snapshot. */
  findDetail(workspaceId: string, prId: string): Promise<StoredPull | undefined>;
  /**
   * Save head commit, body, diff stats, files and commits together, or nothing.
   * A detail with an older `updated_at` than the stored PR changes nothing.
   */
  saveDetail(prId: string, detail: PrDetail): Promise<void>;
}

/** Minimal structured logger (pino-compatible), so the service stays framework-free. */
export interface SyncLogger {
  warn(obj: object, msg: string): void;
}
