import { describe, it, expect } from "vitest";
import { doc, links } from "../../test/project-context";
import { buildRows, isTooLarge, matchesFilter, middleTruncate, movePath, totalTokens } from "./helpers";

describe("project-context-picker helpers", () => {
  it("AC-5: lists attached docs first in saved order (missing ones kept), then the rest", () => {
    const rows = buildRows([doc("a.md"), doc("b.md"), doc("c.md")], links("c.md", "gone.md").reverse());
    expect(rows.map((r) => [r.path, r.attached, r.doc !== null])).toEqual([
      ["c.md", true, true],
      ["gone.md", true, false],
      ["a.md", false, true],
      ["b.md", false, true],
    ]);
  });

  it("AC-8: movePath moves one path to another's position and ignores unknown paths", () => {
    expect(movePath(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(movePath(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(movePath(["a", "b"], "x", "a")).toEqual(["a", "b"]);
  });

  it("AC-9: totals only attached, existing, not-oversize docs; 262144 bytes is still allowed", () => {
    expect(isTooLarge(doc("a", { size_bytes: 262_144 }))).toBe(false);
    expect(isTooLarge(doc("a", { size_bytes: 262_145 }))).toBe(true);
    const rows = buildRows(
      [doc("a", { tokens: 120 }), doc("b", { tokens: 197 }), doc("big", { tokens: 999, size_bytes: 300_000 }), doc("off", { tokens: 5 })],
      links("a", "b", "big", "gone"),
    );
    expect(totalTokens(rows)).toBe(317);
  });

  it("AC-10: filters by path substring ignoring case; blank shows everything", () => {
    expect(matchesFilter("docs/API.md", "api")).toBe(true);
    expect(matchesFilter("docs/api.md", "DOCS/")).toBe(true);
    expect(matchesFilter("docs/api.md", "zzz")).toBe(false);
    expect(matchesFilter("docs/api.md", "   ")).toBe(true);
  });

  it("NFR-6: truncates in the middle, keeping the start and the file end", () => {
    const out = middleTruncate("abcdefghijklmnopqrstuvwxyz", 11);
    expect(out).toHaveLength(11);
    expect(out.startsWith("abcd…")).toBe(true);
    expect(out.endsWith("uvwxyz")).toBe(true);
    expect(middleTruncate("short.md", 11)).toBe("short.md");
  });
});
