import { describe, it, expect } from "vitest";
import { parsePatch } from "./helpers";

const MARKER = "\\ No newline at end of file";

describe("parsePatch", () => {
  it("AC-9 B-2: gives a no-newline marker no line numbers and does not count it as a file line", () => {
    const lines = parsePatch(`@@ -1 +1 @@\n-old\n${MARKER}\n+new\n${MARKER}`);
    const numbers = (text: string) =>
      lines.filter((l) => l.text === text).map(({ oldNo, newNo }) => ({ oldNo, newNo }));

    expect(numbers("old")).toEqual([{ oldNo: 1, newNo: undefined }]);
    expect(numbers("new")).toEqual([{ oldNo: undefined, newNo: 1 }]);
    expect(numbers(MARKER)).toEqual([
      { oldNo: undefined, newNo: undefined },
      { oldNo: undefined, newNo: undefined },
    ]);
  });
});
