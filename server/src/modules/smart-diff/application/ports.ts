import type { ChangedFileStat, FindingAnchor } from '../domain/smart-diff.js';

/** Port of the smart-diff use case; the repository implements it with Drizzle. */
export interface SmartDiffStore {
  /** True when the PR exists in the workspace. */
  pullExists(workspaceId: string, prId: string): Promise<boolean>;
  listFiles(prId: string): Promise<ChangedFileStat[]>;
  /** Findings of the PR's newest review (dismissed included); empty when it has no review. */
  latestReviewFindings(prId: string): Promise<FindingAnchor[]>;
}
