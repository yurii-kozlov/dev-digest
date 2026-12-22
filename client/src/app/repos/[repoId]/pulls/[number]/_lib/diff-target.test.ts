import { describe, it, expect } from "vitest";
import { diffTargetHref, parseDiffTarget } from "./diff-target";

const parse = (query: string) => parseDiffTarget(new URLSearchParams(query));
const roundTrip = (href: string) => parse(href.slice(href.indexOf("?")));

describe("diff target address", () => {
  it("NFR-6: names the tab, file and line", () => {
    const href = diffTargetHref("/repos/r1/pulls/5", { file: "src/a.ts", line: 7 });
    expect(href).toBe("/repos/r1/pulls/5?tab=diff&file=src%2Fa.ts&line=7");
  });

  it("NFR-6: omits the line when the link points at the file alone", () => {
    const href = diffTargetHref("/x", { file: "a.ts", line: null });
    expect(href).toBe("/x?tab=diff&file=a.ts");
    expect(roundTrip(href)).toEqual({ file: "a.ts", line: null });
  });

  it("NFR-6: a path with special characters survives a round trip", () => {
    const file = "app/[id]/(group)/a b&c=d?e#f+g%20h/ünïcode 文件.tsx";
    expect(roundTrip(diffTargetHref("/x", { file, line: 3 }))).toEqual({ file, line: 3 });
  });

  it.each(["0", "-1", "1.5", "abc", "1e3", "", " 4", "12abc", "99999999999999999999"])(
    "EC-11: ignores the invalid line %j and keeps the file",
    (line) => {
      expect(parse(new URLSearchParams({ file: "a.ts", line }).toString())).toEqual({ file: "a.ts", line: null });
    },
  );

  it("NFR-6: has no target without a file", () => {
    expect(parse("tab=diff")).toBeNull();
    expect(parse("tab=diff&line=4")).toBeNull();
    expect(parse("tab=diff&file=")).toBeNull();
  });
});
