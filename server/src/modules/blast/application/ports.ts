import type { BlastSource, IndexStateLite } from '../domain/blast.js';

/** PR reads the blast use case needs; the repository implements it with Drizzle. */
export interface BlastStore {
  /** The PR's repo id, or null when the PR is not in the workspace. */
  findPullRepoId(workspaceId: string, prId: string): Promise<string | null>;
  /** Paths of the files changed by the PR. */
  listChangedPaths(prId: string): Promise<string[]>;
}

/** Read-only view of the repo-intel facade (no indexing). */
export interface BlastIntel {
  getBlastRadius(repoId: string, files: string[]): Promise<BlastSource>;
  getIndexState(repoId: string): Promise<IndexStateLite>;
}
