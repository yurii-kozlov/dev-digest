import { describe, it, expect } from "vitest";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor: the onboarding screens (SPEC-07)", () => {
  it("SPEC-07 AC-1: marks 'Onboarding Tour' on a repo's tour page", () => {
    expect(activeKeyFor("/repos/r1/onboarding")).toBe("onboarding-tour");
  });

  it("SPEC-07 NFR-8: marks nothing on the Add repository screen at /onboarding", () => {
    expect(activeKeyFor("/onboarding")).toBe("");
  });

  it.each([
    "/repos/r1/pulls",
    "/repos/r1/pulls/7",
    "/repos/r1/context",
    "/repos/r1/conventions",
    "/repos/onboarding/pulls",
    "/settings/api-keys",
    "/agents",
  ])("SPEC-07 NFR-8: does not mark 'Onboarding Tour' on %s", (pathname) => {
    expect(activeKeyFor(pathname)).not.toBe("onboarding-tour");
  });
});
