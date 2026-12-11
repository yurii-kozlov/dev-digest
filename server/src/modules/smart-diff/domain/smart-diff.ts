import type { SmartDiff, SmartDiffFile, SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from './classify.js';
import { ROLE_ORDER } from './constants.js';

export interface ChangedFileStat {
  path: string;
  additions: number;
  deletions: number;
}

export interface FindingAnchor {
  file: string;
  start_line: number;
}

/** Group the PR's files by role (fixed display order, empty groups omitted) and mark finding lines. */
export function buildSmartDiff(files: ChangedFileStat[], findings: FindingAnchor[]): SmartDiff {
  const linesByFile = new Map<string, Set<number>>();
  for (const f of findings) {
    const set = linesByFile.get(f.file) ?? new Set<number>();
    set.add(f.start_line);
    linesByFile.set(f.file, set);
  }

  const byRole = new Map<SmartDiffRole, SmartDiffFile[]>();
  for (const f of files) {
    const role = classifyFile(f.path);
    const list = byRole.get(role) ?? [];
    list.push({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      finding_lines: [...(linesByFile.get(f.path) ?? [])].sort((a, b) => a - b),
    });
    byRole.set(role, list);
  }

  const groups = ROLE_ORDER.flatMap((role) => {
    const list = byRole.get(role);
    if (!list || list.length === 0) return [];
    return [{ role, files: [...list].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) }];
  });

  return {
    groups,
    split_suggestion: {
      too_big: false,
      total_lines: files.reduce((sum, f) => sum + f.additions + f.deletions, 0),
      proposed_splits: [],
    },
  };
}
