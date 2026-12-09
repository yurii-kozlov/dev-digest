import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import intent from "../../../../../../../../messages/en/intent.json";

vi.mock("@/lib/hooks/intent", () => ({
  usePrIntent: () => ({ data: { intent: null }, isLoading: false, isError: false, refetch: vi.fn() }),
  useClassifyIntent: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { OverviewTab } from "./OverviewTab";

afterEach(cleanup);

function renderTab(body: string | null) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ intent }}>
      <OverviewTab prId="p1" prBody={body} />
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

  it("still shows the Intent card when the PR has no description", () => {
    renderTab(null);
    expect(screen.getByRole("region", { name: "Intent" })).toBeInTheDocument();
    expect(screen.queryByText("Description")).not.toBeInTheDocument();
  });
});
