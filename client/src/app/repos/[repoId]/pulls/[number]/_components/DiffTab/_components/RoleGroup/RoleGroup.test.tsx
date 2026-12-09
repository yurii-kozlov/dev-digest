import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrFile } from "@devdigest/shared";
import prReview from "../../../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../../../messages/en/shell.json";
import { RoleGroup } from "./RoleGroup";

afterEach(cleanup);

const FILES: PrFile[] = [
  { path: "a.ts", additions: 1, deletions: 0, patch: "@@ -1 +1,2 @@\n x\n+added line" },
  { path: "b.ts", additions: 1, deletions: 0, patch: "@@ -1 +1,2 @@\n y\n+other line" },
];

function renderGroup(role: "core" | "docs", findingFiles = 0) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <RoleGroup role={role} files={FILES} findingFiles={findingFiles} />
    </NextIntlClientProvider>,
  );
}

describe("RoleGroup", () => {
  it("shows label, description and file count; core starts open and collapses on click", () => {
    renderGroup("core");
    const header = screen.getByRole("button", { name: /Core logic/ });
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(header).toHaveTextContent("The substance of the change");
    expect(header).toHaveTextContent("2 files");
    expect(screen.getByText("a.ts")).toBeInTheDocument();

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("a.ts")).not.toBeInTheDocument();
  });

  it("docs starts collapsed and expands on click", () => {
    renderGroup("docs");
    const header = screen.getByRole("button", { name: /Docs/ });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("a.ts")).not.toBeInTheDocument();

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("a.ts")).toBeInTheDocument();
  });

  it("shows the files-with-findings marker only when the count is above zero", () => {
    renderGroup("core", 2);
    const marker = screen.getByLabelText("2 files with findings");
    expect(marker).toHaveTextContent("● 2");
    cleanup();
    renderGroup("core", 0);
    expect(screen.queryByText(/●/)).not.toBeInTheDocument();
  });
});
