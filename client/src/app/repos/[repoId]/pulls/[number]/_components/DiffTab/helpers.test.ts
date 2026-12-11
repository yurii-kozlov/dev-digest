import { describe, it, expect } from "vitest";
import type { PrFile, SmartDiffResponse } from "@devdigest/shared";
import { groupFiles } from "./helpers";

const file = (path: string): PrFile => ({ path, additions: 1, deletions: 0, patch: "" });

describe("groupFiles", () => {
  it("resolves groups to PrFiles and counts files with finding lines", () => {
    const sd = {
      groups: [
        {
          role: "core",
          files: [
            { path: "a.ts", additions: 1, deletions: 0, finding_lines: [3] },
            { path: "b.ts", additions: 1, deletions: 0, finding_lines: [] },
          ],
        },
        { role: "docs", files: [{ path: "README.md", additions: 1, deletions: 0, finding_lines: [] }] },
      ],
      split_suggestion: { too_big: false, total_lines: 3, proposed_splits: [] },
    } as SmartDiffResponse;
    const out = groupFiles(sd, [file("README.md"), file("b.ts"), file("a.ts")]);
    expect(out.map((g) => [g.role, g.files.map((f) => f.path), g.findingFiles])).toEqual([
      ["core", ["a.ts", "b.ts"], 1],
      ["docs", ["README.md"], 0],
    ]);
  });

  it("appends files missing from the response to core, creating core first when absent", () => {
    const sd = {
      groups: [{ role: "docs", files: [{ path: "README.md", additions: 1, deletions: 0, finding_lines: [] }] }],
      split_suggestion: { too_big: false, total_lines: 1, proposed_splits: [] },
    } as SmartDiffResponse;
    const out = groupFiles(sd, [file("README.md"), file("new.ts")]);
    expect(out.map((g) => [g.role, g.files.map((f) => f.path)])).toEqual([
      ["core", ["new.ts"]],
      ["docs", ["README.md"]],
    ]);
  });
});
