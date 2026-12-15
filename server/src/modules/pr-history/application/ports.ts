import type { ChangedFile } from '../domain/history.js';

export interface PullRef {
  owner: string;
  name: string;
  number: number;
}

/** PR reads the history use case needs; the repository implements it with Drizzle. */
export interface HistoryStore {
  /** Owner/name/number of the PR, or null when the PR is not in the workspace. */
  findPull(workspaceId: string, prId: string): Promise<PullRef | null>;
  listChangedFiles(prId: string): Promise<ChangedFile[]>;
}

/** The two read-only GitHub lookups history needs (satisfied by GitHubClient). */
export interface HistoryGitHub {
  listCommitShasForPath(repo: { owner: string; name: string }, path: string, limit: number): Promise<string[]>;
  listPullsForCommit(
    repo: { owner: string; name: string },
    sha: string,
  ): Promise<Array<{ number: number; title: string; author: string; merged_at: string | null }>>;
}
