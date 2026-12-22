/* Pure rules over a PR's reviews, shared by the Overview and Agent runs tabs. */
import type { FindingRecord, ReviewRecord } from "@devdigest/shared";

/** The newest review of kind `review` (the API returns them newest-first), or null. */
export function latestReviewOfKindReview(reviews: ReviewRecord[] | undefined): ReviewRecord | null {
  return reviews?.find((r) => r.kind === "review") ?? null;
}

/** Blockers are CRITICAL findings that were not dismissed. */
export function countBlockers(findings: FindingRecord[]): number {
  return findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;
}
