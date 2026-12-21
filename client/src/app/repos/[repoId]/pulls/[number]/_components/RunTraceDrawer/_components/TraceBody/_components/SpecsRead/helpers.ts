/* helpers.ts — pure mapping of a trace's attached-spec data to display rows. */
import type { ProjectContextDetail, RunTrace } from "@devdigest/shared";

export interface SpecsReadRow {
  path: string;
  /** Token count when the doc was included; null for skipped or legacy rows. */
  tokens: number | null;
  /** Skip status when the doc was not injected; null when included or legacy. */
  skipped: Exclude<ProjectContextDetail["status"], "included"> | null;
}

/** Prefers `specs_detail` (prompt order); a legacy trace falls back to `specs_read` paths. */
export function toSpecsReadRows(
  specsDetail: RunTrace["prompt_assembly"]["specs_detail"],
  specsRead: string[],
): SpecsReadRow[] {
  if (specsDetail && specsDetail.length > 0) {
    return specsDetail.map((d) => ({
      path: d.path,
      tokens: d.status === "included" ? d.tokens : null,
      skipped: d.status === "included" ? null : d.status,
    }));
  }
  return specsRead.map((path) => ({ path, tokens: null, skipped: null }));
}
