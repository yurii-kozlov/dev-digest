import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import { ReviewFocus } from "./ReviewFocus";

afterEach(cleanup);

const href = (file: string, line: number) => `/pr?file=${encodeURIComponent(file)}&line=${line}`;
function renderFocus(items: ReviewFocusItem[] | null) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <ReviewFocus items={items} fileHref={href} />
    </NextIntlClientProvider>,
  );
}
const region = () => screen.getByRole("region", { name: "Review focus — read these first" });

describe("ReviewFocus", () => {
  it("AC-7: shows the heading, the number of items and each file:line and reason in the brief's order", () => {
    renderFocus([
      { file: "src/z.ts", line: 40, reason: "first reason" },
      { file: "src/a.ts", line: 3, reason: "second reason" },
      { file: "src/a.ts", line: 9, reason: "third reason" },
      { file: "src/m.ts", line: 1, reason: "fourth reason" },
    ]);
    expect(within(region()).getByRole("heading", { name: "Review focus — read these first" })).toBeInTheDocument();
    expect(within(region()).getByText("4")).toBeInTheDocument();
    const items = within(region()).getAllByRole("listitem");
    expect(items.map((li) => within(li).getByRole("link").textContent)).toEqual([
      "src/z.ts:40",
      "src/a.ts:3",
      "src/a.ts:9",
      "src/m.ts:1",
    ]);
    expect(items[0]).toHaveTextContent("first reason");
    expect(items[3]).toHaveTextContent("fourth reason");
    expect(within(items[1]!).getByRole("link")).toHaveAttribute("href", href("src/a.ts", 3));
  });

  it("EC-1: shows the heading with a sentence when there is nothing to start with", () => {
    renderFocus([]);
    expect(within(region()).getByText("No specific lines to start with.")).toBeInTheDocument();
    expect(within(region()).getByText("0")).toBeInTheDocument();
    expect(within(region()).queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("NFR-1: shows placeholders and no count while the first brief is generated", () => {
    const { container } = renderFocus(null);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(within(region()).queryByText("No specific lines to start with.")).not.toBeInTheDocument();
    expect(within(region()).queryByText("0")).not.toBeInTheDocument();
  });

  it("NFR-4: shows HTML and markdown from the model as plain text", () => {
    const reason = "<script>alert(1)</script> [docs](https://evil.example)";
    const { container } = renderFocus([{ file: "<i>x</i>.ts", line: 1, reason }]);
    expect(region()).toHaveTextContent(reason);
    expect(container.querySelector("script, i")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("NFR-5: keeps a 512-character path complete and allowed to wrap", () => {
    const file = `src/${"b".repeat(505)}.ts`;
    renderFocus([{ file, line: 12, reason: "r" }]);
    const link = screen.getByRole("link", { name: `${file}:12` });
    // The wrapping rule is inherited from the row's text block.
    expect(link.parentElement).toHaveStyle({ overflowWrap: "anywhere", minWidth: 0 });
  });
});
