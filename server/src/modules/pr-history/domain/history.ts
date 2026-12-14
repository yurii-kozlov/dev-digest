/**
 * Prior PRs touching these files — pure rules. Given which commits touched which
 * changed files and the PRs those commits belong to, keep merged PRs other than
 * the current one, record the overlapping files, rank and cap.
 */
import type { PrHistoryItem } from '@devdigest/shared';

/** GitHub lookup limits per request (keeps one call well under the rate limit). */
export const HISTORY_LIMITS = {
  /** Changed files queried, highest churn first. */
  maxFiles: 10,
  /** Commits read per file (newest first). */
  commitsPerFile: 10,
  /** Unique commits resolved to PRs across all files. */
  maxCommits: 25,
  /** PRs returned. */
  maxPrs: 10,
} as const;

export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
}

/** The PR's files worth querying: highest churn first, ties by path, capped. */
export function pickHistoryFiles(files: ChangedFile[], max: number = HISTORY_LIMITS.maxFiles): string[] {
  return [...files]
    .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions) || a.path.localeCompare(b.path))
    .slice(0, max)
    .map((f) => f.path);
}

/**
 * Unique commit SHAs across files, taken round-robin so every file contributes
 * before any file contributes twice, capped at `max`. Returns sha → files it touched.
 */
export function pickCommits(
  shasByFile: Array<{ path: string; shas: string[] }>,
  max: number = HISTORY_LIMITS.maxCommits,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const depth = Math.max(0, ...shasByFile.map((f) => f.shas.length));
  for (let i = 0; i < depth; i++) {
    for (const f of shasByFile) {
      const sha = f.shas[i];
      if (!sha) continue;
      const files = out.get(sha);
      if (files) {
        if (!files.includes(f.path)) files.push(f.path);
      } else if (out.size < max) {
        out.set(sha, [f.path]);
      }
    }
  }
  return out;
}

export interface CommitHit {
  /** Changed files this commit touched. */
  files: string[];
  pulls: Array<{ number: number; title: string; author: string; merged_at: string | null }>;
}

/** Merged PRs (not the current one) with their overlapping files: most overlap, then most recent. */
export function buildPrHistory(
  currentNumber: number,
  totalFiles: number,
  hits: CommitHit[],
  max: number = HISTORY_LIMITS.maxPrs,
): PrHistoryItem[] {
  const byPr = new Map<number, { title: string; author: string; merged_at: string; files: Set<string> }>();
  for (const hit of hits) {
    for (const pr of hit.pulls) {
      if (!pr.merged_at || pr.number === currentNumber) continue;
      const entry = byPr.get(pr.number) ?? {
        title: pr.title,
        author: pr.author,
        merged_at: pr.merged_at,
        files: new Set<string>(),
      };
      hit.files.forEach((f) => entry.files.add(f));
      byPr.set(pr.number, entry);
    }
  }
  return [...byPr.entries()]
    .map(([number, e]) => {
      const files_overlap = [...e.files].sort();
      return {
        pr_number: number,
        title: e.title,
        merged_at: e.merged_at,
        author: e.author,
        files_overlap,
        notes: `touched ${files_overlap.length} of the ${totalFiles} changed file${totalFiles === 1 ? '' : 's'}`,
      };
    })
    .sort(
      (a, b) =>
        b.files_overlap.length - a.files_overlap.length ||
        b.merged_at.localeCompare(a.merged_at) ||
        b.pr_number - a.pr_number,
    )
    .slice(0, max);
}
