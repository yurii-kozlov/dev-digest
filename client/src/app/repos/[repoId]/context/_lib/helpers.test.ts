import { describe, it, expect, afterEach } from "vitest";
import { doc } from "../../../../../test/project-context";
import { agoParts, defaultFolder, docsInFolder, markerOf } from "./helpers";
import { readDraft, writeDraft, clearDraft } from "./draft-storage";

afterEach(() => sessionStorage.clear());

describe("project context page helpers", () => {
  it("AC-1: marks only studio docs, distinguishing upstream changes", () => {
    expect(markerOf({ origin: "repo", upstream_changed: true })).toBeNull();
    expect(markerOf({ origin: "studio", upstream_changed: false })).toBe("studio");
    expect(markerOf({ origin: "studio", upstream_changed: true })).toBe("studioChanged");
  });

  it("AC-1: a folder filter keeps docs at or below it, not same-prefix siblings", () => {
    const docs = [doc("docs/a.md"), doc("docs/x/b.md"), doc("docs-old/c.md")];
    expect(docsInFolder(docs, "docs").map((d) => d.path)).toEqual(["docs/a.md", "docs/x/b.md"]);
    expect(docsInFolder(docs, "")).toHaveLength(3);
  });

  it("AC-9: the default folder is the header folder, then .devdigest/specs, then the first", () => {
    expect(defaultFolder("docs", [".devdigest/specs"])).toBe("docs");
    expect(defaultFolder("", ["a", ".devdigest/specs"])).toBe(".devdigest/specs");
    expect(defaultFolder("", ["a", "b"])).toBe("a");
    expect(defaultFolder("", [])).toBe(".devdigest/specs");
  });

  it("AC-14: turns an index time into a relative age", () => {
    const now = Date.parse("2026-01-10T00:00:00Z");
    const at = (ms: number) => agoParts(new Date(now - ms).toISOString(), now);
    expect(at(10_000)).toEqual({ unit: "justNow", count: 0 });
    expect(at(59 * 60_000)).toEqual({ unit: "minutesAgo", count: 59 });
    expect(at(60 * 60_000)).toEqual({ unit: "hoursAgo", count: 1 });
    expect(at(48 * 3_600_000)).toEqual({ unit: "daysAgo", count: 2 });
    expect(agoParts("garbage", now)).toBeNull();
  });

  it("EC-9: draft storage round-trips per repo and returns null for malformed or partial data", () => {
    const draft = { path: "a.md", version: "v1", text: "t" };
    writeDraft("r1", draft);
    expect(readDraft("r1")).toEqual(draft);
    expect(readDraft("r2")).toBeNull();
    clearDraft("r1");
    expect(readDraft("r1")).toBeNull();
    sessionStorage.setItem("dd-context-draft:r1", "{not json");
    expect(readDraft("r1")).toBeNull();
    sessionStorage.setItem("dd-context-draft:r1", JSON.stringify({ path: "a.md" }));
    expect(readDraft("r1")).toBeNull();
  });
});
