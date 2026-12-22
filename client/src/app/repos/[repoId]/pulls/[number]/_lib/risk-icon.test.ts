import { describe, it, expect } from "vitest";
import { riskIcon } from "./risk-icon";

describe("riskIcon", () => {
  it.each([
    ["Auth token handling", "Shield"],
    ["New npm dependency", "Boxes"],
    ["Latency of a round-trip", "Zap"],
    ["Schema migration", "Database"],
    ["Public API contract", "Globe"],
    ["Race on the lock", "Lock"],
  ])("picks an icon from the words of %j", (text, name) => {
    expect(riskIcon(text).name).toBe(name);
  });

  it("falls back to a warning triangle for unknown text", () => {
    expect(riskIcon("Something else entirely").name).toBe("AlertTriangle");
  });
});
