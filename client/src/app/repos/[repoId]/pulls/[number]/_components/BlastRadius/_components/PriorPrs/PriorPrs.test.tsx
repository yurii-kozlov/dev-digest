import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrHistoryResponse } from "@devdigest/shared";
import blast from "../../../../../../../../../../messages/en/blast.json";

const refetch = vi.fn();
let state: { data?: PrHistoryResponse; isLoading: boolean; isError: boolean };

vi.mock("@/lib/hooks/pr-history", () => ({
  usePrHistory: () => ({ ...state, refetch }),
}));

import { PriorPrs } from "./PriorPrs";

const HISTORY: PrHistoryResponse = {
  github_connected: true,
  history: [
    {
      pr_number: 5,
      title: "Touch both files",
      merged_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      author: "lee",
      files_overlap: ["src/a.ts", "src/b.ts"],
      notes: "touched 2 of the 2 changed files",
    },
    {
      pr_number: 3,
      title: "Add a",
      merged_at: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      author: "kim",
      files_overlap: ["src/a.ts"],
      notes: "touched 1 of the 2 changed files",
    },
  ],
};

function renderPrior(repoFullName: string | null = "acme/api") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast }}>
      <PriorPrs prId="p1" repoFullName={repoFullName} />
    </NextIntlClientProvider>,
  );
}

const header = () => screen.getByRole("button", { name: /Prior PRs touching these files/ });

beforeEach(() => {
  refetch.mockReset();
  state = { data: HISTORY, isLoading: false, isError: false };
});
afterEach(cleanup);

describe("PriorPrs", () => {
  it("is collapsed by default and shows the PR count in the header", () => {
    renderPrior();
    expect(header()).toHaveAttribute("aria-expanded", "false");
    expect(header()).toHaveTextContent("2");
    expect(screen.queryByText("Touch both files")).not.toBeInTheDocument();
  });

  it("expands to list prior PRs with a GitHub link, author, age and overlapping files", () => {
    renderPrior();
    fireEvent.click(header());
    expect(header()).toHaveAttribute("aria-expanded", "true");
    const link = screen.getByRole("link", { name: "#5" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/pull/5");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("lee · merged 3d ago · 2 files in common")).toBeInTheDocument();
    expect(screen.getByText("src/a.ts · src/b.ts")).toBeInTheDocument();
    expect(screen.getByText("kim · merged 10d ago · 1 file in common")).toBeInTheDocument();
  });

  it("renders the PR number as text when the repo name is unknown", () => {
    renderPrior(null);
    fireEvent.click(header());
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("#5")).toBeInTheDocument();
  });

  it("says when no merged PR touched these files", () => {
    state = { data: { history: [], github_connected: true }, isLoading: false, isError: false };
    renderPrior();
    fireEvent.click(header());
    expect(screen.getByText("No merged PRs touched these files recently.")).toBeInTheDocument();
  });

  it("asks for a GitHub token instead of showing a count when GitHub is not connected", () => {
    state = { data: { history: [], github_connected: false }, isLoading: false, isError: false };
    renderPrior();
    expect(header()).not.toHaveTextContent(/\d/);
    fireEvent.click(header());
    expect(screen.getByText("Add a GitHub token in Settings to see prior PRs.")).toBeInTheDocument();
  });

  it("shows loading, and an error with Retry", () => {
    state = { isLoading: true, isError: false };
    const { unmount } = renderPrior();
    fireEvent.click(header());
    expect(screen.getByText("Looking up prior PRs on GitHub…")).toBeInTheDocument();
    unmount();

    state = { isLoading: false, isError: true };
    renderPrior();
    fireEvent.click(header());
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load prior PRs from GitHub.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalled();
  });
});
