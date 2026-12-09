/* Inline review-finding support for the DiffViewer (Files changed tab).
   Pure helpers + the API shape the viewer needs; the finding card itself is
   supplied by the caller through `renderFinding` (the viewer stays app-agnostic). */
import type { ReactNode } from "react";
import type { FindingRecord } from "@devdigest/shared";
import { lineKey } from "./comments";

/** What the viewer needs to mark and render the review findings of a PR. */
export interface DiffFindingApi {
  /** Lines (RIGHT / new side) with findings, per file path — drives the file dot. */
  findingLinesByPath: Map<string, number[]>;
  /** Findings per file path — anchored on `start_line`. */
  findingsByPath: Map<string, FindingRecord[]>;
  /** Renders one finding under its line (and in the unanchored list). */
  renderFinding: (f: FindingRecord) => ReactNode;
  /** Show the finding cards (default true). Line stripe/label and the file dot stay either way,
     so hiding keeps the diff clean without losing where the findings are. */
  showCards?: boolean;
}

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1, INFO: 0 };

/** The most severe severity in the list (CRITICAL > WARNING > SUGGESTION > INFO), or null when empty. */
export function worstSeverity(list: FindingRecord[]): FindingRecord["severity"] | null {
  let worst: FindingRecord["severity"] | null = null;
  for (const f of list) {
    if (worst === null || (SEVERITY_RANK[f.severity] ?? -1) > (SEVERITY_RANK[worst] ?? -1)) worst = f.severity;
  }
  return worst;
}

/**
 * Split findings into those anchored to a rendered line (`RIGHT:<start_line>`)
 * and ones whose line isn't in this patch, so nothing is silently dropped.
 */
export function partitionFindings(
  findings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; unanchored: FindingRecord[] } {
  const matched = new Map<string, FindingRecord[]>();
  const unanchored: FindingRecord[] = [];
  for (const f of findings) {
    const key = lineKey("RIGHT", f.start_line);
    if (key && renderedKeys.has(key)) {
      const list = matched.get(key) ?? [];
      list.push(f);
      matched.set(key, list);
    } else {
      unanchored.push(f);
    }
  }
  return { matched, unanchored };
}
