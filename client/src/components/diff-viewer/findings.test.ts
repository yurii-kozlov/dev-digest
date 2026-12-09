import { describe, it, expect } from "vitest";
import type { FindingRecord } from "@devdigest/shared";
import { partitionFindings, worstSeverity } from "./findings";

function finding(id: string, severity: FindingRecord["severity"], start_line: number): FindingRecord {
  return {
    id,
    severity,
    category: "bug",
    title: id,
    file: "a.ts",
    start_line,
    end_line: start_line,
    rationale: "r",
    confidence: 0.9,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  };
}

describe("worstSeverity", () => {
  it("picks the most severe regardless of order", () => {
    expect(worstSeverity([finding("a", "SUGGESTION", 1), finding("b", "CRITICAL", 2), finding("c", "WARNING", 3)])).toBe(
      "CRITICAL",
    );
    expect(worstSeverity([finding("a", "SUGGESTION", 1), finding("b", "WARNING", 2)])).toBe("WARNING");
  });

  it("returns null for an empty list", () => {
    expect(worstSeverity([])).toBeNull();
  });
});

describe("partitionFindings", () => {
  it("anchors findings on RIGHT:<start_line>, groups same-line findings and keeps the rest as unanchored", () => {
    const a = finding("a", "WARNING", 5);
    const b = finding("b", "CRITICAL", 5);
    const c = finding("c", "SUGGESTION", 40);
    const { matched, unanchored } = partitionFindings([a, b, c], new Set(["RIGHT:5", "RIGHT:6"]));
    expect([...matched.keys()]).toEqual(["RIGHT:5"]);
    expect(matched.get("RIGHT:5")).toEqual([a, b]);
    expect(unanchored).toEqual([c]);
  });

  it("does not anchor a finding to a LEFT (old-side) line with the same number", () => {
    const a = finding("a", "WARNING", 5);
    const { matched, unanchored } = partitionFindings([a], new Set(["LEFT:5"]));
    expect(matched.size).toBe(0);
    expect(unanchored).toEqual([a]);
  });
});
