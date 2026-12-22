import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Risk } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import { risk } from "../../../../../../../test/pr-brief";
import { RiskAreas } from "./RiskAreas";

afterEach(cleanup);

const href = (file: string) => `/pr?file=${encodeURIComponent(file)}`;
function renderRisks(risks: Risk[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <RiskAreas risks={risks} fileHref={href} />
    </NextIntlClientProvider>,
  );
}

const THREE = [
  risk("Token leak", { severity: "high", file_refs: ["src/auth.ts", "src/token.ts"] }),
  risk("Slow query", { severity: "medium", file_refs: ["src/db.ts"] }),
  risk("Renamed field", { severity: "low", file_refs: ["src/api.ts"] }),
];

describe("RiskAreas", () => {
  it("AC-4 AC-10: lists each risk with title, severity as text and a link per file", () => {
    renderRisks(THREE);
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    const items = within(screen.getByRole("list", { name: "Risk areas" })).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Token leak");
    expect(items[0]).toHaveTextContent("High severity");
    expect(items[1]).toHaveTextContent("Medium severity");
    expect(items[2]).toHaveTextContent("Low severity");
    const links = within(items[0]!).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["src/auth.ts", "src/token.ts"]);
    expect(links[1]).toHaveAttribute("href", href("src/token.ts"));
  });

  it("AC-6: a named button expands and collapses a risk's explanation", () => {
    renderRisks(THREE);
    const toggle = screen.getByRole("button", { name: "Explanation of Token leak" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("why Token leak")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("why Token leak")).toBeVisible();
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toHaveTextContent("why Token leak");
    expect(screen.queryByText("why Slow query")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("why Token leak")).not.toBeInTheDocument();
  });

  it("EC-1: says so when there are no risks", () => {
    renderRisks([]);
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("NFR-4: shows HTML and markdown from the model as plain text", () => {
    const title = "<script>alert(1)</script> [docs](https://evil.example)";
    const { container } = renderRisks([
      risk(title, { explanation: "<img src=x onerror=alert(1)> **bold**", file_refs: ["<b>a</b>.ts"] }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: `Explanation of ${title}` }));
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText("<img src=x onerror=alert(1)> **bold**")).toBeInTheDocument();
    expect(container.querySelector("script, img, b, strong")).toBeNull();
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["<b>a</b>.ts"]);
  });

  it("NFR-5: keeps a 512-character path complete and allowed to wrap", () => {
    const path = `src/${"a".repeat(505)}.ts`;
    expect(path).toHaveLength(512);
    renderRisks([risk("Long", { file_refs: [path] })]);
    expect(screen.getByRole("link", { name: path })).toHaveStyle({ overflowWrap: "anywhere" });
  });
});
