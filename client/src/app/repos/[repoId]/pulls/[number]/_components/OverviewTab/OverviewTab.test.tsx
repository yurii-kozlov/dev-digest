import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import intent from "../../../../../../../../messages/en/intent.json";
import blast from "../../../../../../../../messages/en/blast.json";

vi.mock("@/lib/hooks/intent", () => ({
  usePrIntent: () => ({ data: { intent: null }, isLoading: false, isError: false, refetch: vi.fn() }),
  useClassifyIntent: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/hooks/blast", () => ({
  useBlastRadius: () => ({
    data: { changed_symbols: [], downstream: [], summary: "", degraded: false },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/repo-intel", () => ({
  useResyncRepoIntel: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false }),
}));

vi.mock("@/lib/hooks/pr-history", () => ({
  usePrHistory: () => ({ data: { history: [], github_connected: true }, isLoading: false, isError: false, refetch: vi.fn() }),
}));

import { OverviewTab } from "./OverviewTab";

afterEach(cleanup);

function renderTab(body: string | null) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ intent, blast }}>
      <OverviewTab prId="p1" prBody={body} repoId="r1" repoFullName="acme/api" headSha="abc123" />
    </NextIntlClientProvider>,
  );
}

describe("OverviewTab", () => {
  it("shows the Intent card above the PR description", () => {
    renderTab("Adds rate limiting.");
    const card = screen.getByRole("region", { name: "Intent" });
    const description = screen.getByText("Adds rate limiting.");
    expect(card.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the Blast radius region after the Intent region", () => {
    renderTab("Adds rate limiting.");
    const intentCard = screen.getByRole("region", { name: "Intent" });
    const blastCard = screen.getByRole("region", { name: "Blast radius" });
    expect(intentCard.compareDocumentPosition(blastCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("still shows the Intent card when the PR has no description", () => {
    renderTab(null);
    expect(screen.getByRole("region", { name: "Intent" })).toBeInTheDocument();
    expect(screen.queryByText("Description")).not.toBeInTheDocument();
  });
});
