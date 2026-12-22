import { describe, it, expect } from "vitest";
import { countBlockers, latestReviewOfKindReview } from "./reviews";
import { finding, reviewRecord } from "../../../../../../test/pr-brief";

describe("latestReviewOfKindReview", () => {
  it("AC-15: takes the first review of kind review, skipping newer summaries", () => {
    const list = [
      reviewRecord({ id: "s", kind: "summary" }),
      reviewRecord({ id: "new" }),
      reviewRecord({ id: "old" }),
    ];
    expect(latestReviewOfKindReview(list)?.id).toBe("new");
  });

  it("AC-15: is null without a review of that kind", () => {
    expect(latestReviewOfKindReview(undefined)).toBeNull();
    expect(latestReviewOfKindReview([])).toBeNull();
    expect(latestReviewOfKindReview([reviewRecord({ kind: "summary" })])).toBeNull();
  });
});

describe("countBlockers", () => {
  it("AC-15: counts CRITICAL findings that were not dismissed", () => {
    expect(
      countBlockers([
        finding("a", { severity: "CRITICAL" }),
        finding("b", { severity: "CRITICAL", accepted_at: "2026-01-01T00:00:00Z" }),
        finding("c", { severity: "CRITICAL", dismissed_at: "2026-01-01T00:00:00Z" }),
        finding("d", { severity: "WARNING" }),
      ]),
    ).toBe(2);
    expect(countBlockers([])).toBe(0);
  });
});
