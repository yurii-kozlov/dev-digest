/* Pure helpers for the DiffTab: role grouping, finding indexes, totals. */
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import { SMART_DIFF_ROLES, type SmartRole } from "./constants";

export interface RoleGroupData {
  role: SmartRole;
  files: PrFile[];
  /** Files of the group that carry at least one finding of the latest review. */
  findingFiles: number;
}

/** The newest review (the API returns them newest-first), or null. */
export function latestReview(reviews: ReviewRecord[] | undefined): ReviewRecord | null {
  return reviews && reviews.length > 0 ? reviews[0]! : null;
}

/**
 * Resolve the smart-diff groups against the PR's files. Files the response doesn't
 * mention are not dropped: they go to the core group (created first when absent).
 */
export function groupFiles(smartDiff: SmartDiffResponse, prFiles: PrFile[]): RoleGroupData[] {
  const byPath = new Map(prFiles.map((f) => [f.path, f]));
  const seen = new Set<string>();
  const groups: RoleGroupData[] = [];
  for (const g of smartDiff.groups) {
    if (!(SMART_DIFF_ROLES as readonly string[]).includes(g.role)) continue;
    const files: PrFile[] = [];
    let findingFiles = 0;
    for (const sf of g.files) {
      const file = byPath.get(sf.path);
      if (!file) continue;
      seen.add(sf.path);
      files.push(file);
      if (sf.finding_lines.length > 0) findingFiles += 1;
    }
    if (files.length > 0) groups.push({ role: g.role as SmartRole, files, findingFiles });
  }
  const leftovers = prFiles.filter((f) => !seen.has(f.path));
  if (leftovers.length > 0) {
    const core = groups.find((g) => g.role === "core");
    if (core) core.files.push(...leftovers);
    else groups.unshift({ role: "core", files: leftovers, findingFiles: 0 });
  }
  return groups;
}

/** Lines with findings per file path (from the smart-diff response). */
export function findingLinesByPath(smartDiff: SmartDiffResponse | undefined): Map<string, number[]> {
  const map = new Map<string, number[]>();
  for (const g of smartDiff?.groups ?? []) {
    for (const f of g.files) if (f.finding_lines.length > 0) map.set(f.path, f.finding_lines);
  }
  return map;
}

/** Findings of a review per file path. */
export function findingsByPath(review: ReviewRecord | null): Map<string, FindingRecord[]> {
  const map = new Map<string, FindingRecord[]>();
  for (const f of review?.findings ?? []) {
    const list = map.get(f.file) ?? [];
    list.push(f);
    map.set(f.file, list);
  }
  return map;
}

/** File count and +/- totals over the PR's files. */
export function diffTotals(files: PrFile[]): { files: number; additions: number; deletions: number } {
  return files.reduce(
    (acc, f) => ({
      files: acc.files + 1,
      additions: acc.additions + (f.additions ?? 0),
      deletions: acc.deletions + (f.deletions ?? 0),
    }),
    { files: 0, additions: 0, deletions: 0 },
  );
}
