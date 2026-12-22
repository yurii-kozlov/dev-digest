import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrIntent } from "@devdigest/shared";
import intent from "../../../../../../../../messages/en/intent.json";
import brief from "../../../../../../../../messages/en/brief.json";

const classifyMutate = vi.fn();
const refetch = vi.fn();
let queryState: { data?: { intent: PrIntent | null }; isLoading: boolean; isError: boolean };
let classifyState: { isPending: boolean };

vi.mock("@/lib/hooks/intent", () => ({
  usePrIntent: () => ({ ...queryState, refetch }),
  useClassifyIntent: () => ({ mutate: classifyMutate, ...classifyState }),
}));

import { IntentCard } from "./IntentCard";

const FULL: PrIntent = {
  pr_id: "p1",
  summary: "Add rate limiting to the public API",
  in_scope: ["rate limiter middleware", "429 responses"],
  out_of_scope: ["auth changes"],
  risk_areas: ["Latency of the extra Redis round-trip", "Public API contract"],
  confidence: "high",
  missing_context: [],
  sources: [
    { kind: "pr_title", ref: "#5", status: "included" },
    { kind: "spec", ref: "acme/api@main:docs/spec.md", status: "fetched" },
    { kind: "linked_issue", ref: "other/private#9", status: "unsupported", note: "another repository" },
  ],
  head_sha: "sha-1",
  provider: "openrouter",
  model: "gemini-flash",
  stale: false,
  created_at: "2026-01-01T00:00:00.000Z",
};

function renderCard(slots: { riskAreas?: React.ReactNode; riskPlaceholder?: React.ReactNode } = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ intent, brief }}>
      <IntentCard prId="p1" {...slots} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  classifyMutate.mockReset();
  refetch.mockReset();
  classifyState = { isPending: false };
  queryState = { data: { intent: null }, isLoading: false, isError: false };
});
afterEach(cleanup);

describe("IntentCard", () => {
  it("shows the empty state whose CTA classifies the PR", () => {
    renderCard();
    expect(screen.getByText("No intent derived yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Re-classify/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Classify intent" }));
    expect(classifyMutate).toHaveBeenCalledTimes(1);
  });

  it("renders summary, both scope lists, risk areas and sources for a trusted intent without warning badges", () => {
    queryState = { data: { intent: FULL }, isLoading: false, isError: false };
    renderCard();
    const card = screen.getByRole("region", { name: "Intent" });
    expect(within(card).getByText(/Add rate limiting to the public API/)).toBeInTheDocument();
    expect(within(card).getByText("In scope")).toBeInTheDocument();
    expect(within(card).getByText("rate limiter middleware")).toBeInTheDocument();
    expect(within(card).getByText("429 responses")).toBeInTheDocument();
    expect(within(card).getByText("Out of scope")).toBeInTheDocument();
    expect(within(card).getByText("auth changes")).toBeInTheDocument();
    expect(within(card).getByText("Latency of the extra Redis round-trip")).toBeInTheDocument();
    expect(within(card).getByText("Public API contract")).toBeInTheDocument();
    expect(within(card).getByText("acme/api@main:docs/spec.md")).toBeInTheDocument();
    expect(within(card).getByText("unsupported")).toBeInTheDocument();
    expect(within(card).queryByText("PR title")).not.toBeInTheDocument();
    expect(within(card).queryByText("Stale")).not.toBeInTheDocument();
    expect(within(card).queryByText("Low confidence")).not.toBeInTheDocument();
    expect(within(card).queryByText(/Missing context/)).not.toBeInTheDocument();
  });

  it("flags stale, low confidence and missing context, and re-classify calls mutate", () => {
    queryState = {
      data: { intent: { ...FULL, stale: true, confidence: "low", missing_context: ["Spec is unreachable", "No linked issue"] } },
      isLoading: false,
      isError: false,
    };
    renderCard();
    expect(screen.getByText("Stale")).toBeInTheDocument();
    expect(screen.getByText("Low confidence")).toBeInTheDocument();
    const missing = screen.getByRole("button", { name: /Missing context \(2\)/ });
    expect(screen.queryByText("Spec is unreachable")).not.toBeInTheDocument();
    fireEvent.click(missing);
    expect(screen.getByText("Spec is unreachable")).toBeInTheDocument();
    expect(screen.getByText("No linked issue")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Re-classify/ }));
    expect(classifyMutate).toHaveBeenCalledTimes(1);
  });

  it("shows an error with a working retry when the intent cannot be loaded", () => {
    queryState = { data: undefined, isLoading: false, isError: true };
    renderCard();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the PR intent.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe("IntentCard risk areas", () => {
  const RISKS = <p>brief risks</p>;
  const PLACEHOLDER = <p>risk placeholder</p>;

  it("AC-5: without brief risks shows the intent's own phrases under Risk areas", () => {
    queryState = { data: { intent: FULL }, isLoading: false, isError: false };
    renderCard({ riskPlaceholder: PLACEHOLDER });
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    expect(screen.getByText("Public API contract")).toBeInTheDocument();
    expect(screen.queryByText("risk placeholder")).not.toBeInTheDocument();
  });

  it("AC-4: brief risks replace the intent's phrases", () => {
    queryState = { data: { intent: FULL }, isLoading: false, isError: false };
    renderCard({ riskAreas: RISKS });
    expect(screen.getByText("brief risks")).toBeInTheDocument();
    expect(screen.queryByText("Public API contract")).not.toBeInTheDocument();
    expect(screen.queryByText("Risk areas")).not.toBeInTheDocument();
  });

  it.each([
    ["empty", { data: { intent: null }, isLoading: false, isError: false }],
    ["loading", { data: undefined, isLoading: true, isError: false }],
    ["error", { data: undefined, isLoading: false, isError: true }],
  ])("EC-2: shows brief risks below the card's %s state", (_name, state) => {
    queryState = state;
    renderCard({ riskAreas: RISKS });
    expect(screen.getByText("brief risks")).toBeInTheDocument();
  });

  it("NFR-1: shows the placeholder while there are neither risks nor phrases", () => {
    queryState = { data: { intent: { ...FULL, risk_areas: [] } }, isLoading: false, isError: false };
    renderCard({ riskPlaceholder: PLACEHOLDER });
    expect(screen.getByText("risk placeholder")).toBeInTheDocument();
  });
});
