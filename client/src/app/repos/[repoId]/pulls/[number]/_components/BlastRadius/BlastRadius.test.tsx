import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared";
import blast from "../../../../../../../../messages/en/blast.json";

const refetch = vi.fn();
const resyncMutate = vi.fn();
let queryState: { data?: BlastRadiusResponse; isLoading: boolean; isError: boolean };
let resyncState: { isPending: boolean; isSuccess: boolean };

vi.mock("@/lib/hooks/blast", () => ({
  useBlastRadius: () => ({ ...queryState, refetch }),
}));
vi.mock("@/lib/hooks/repo-intel", () => ({
  useResyncRepoIntel: () => ({ mutate: resyncMutate, ...resyncState }),
}));

vi.mock("@/lib/hooks/pr-history", () => ({
  usePrHistory: () => ({ data: { history: [], github_connected: true }, isLoading: false, isError: false, refetch: vi.fn() }),
}));

import { BlastRadius } from "./BlastRadius";

const DATA: BlastRadiusResponse = {
  changed_symbols: [
    { name: "rateLimit", file: "src/rl.ts", kind: "function" },
    { name: "audit", file: "src/audit.ts", kind: "function" },
    { name: "unused", file: "src/unused.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "rateLimit",
      callers: [
        { name: "publicRouter", file: "src/a.ts", line: 12 },
        { name: "adminRouter", file: "src/b.ts", line: 3 },
      ],
      endpoints_affected: ["GET /api/x", "POST /api/y"],
      crons_affected: ["nightly-sync"],
    },
    {
      symbol: "audit",
      callers: [{ name: "logger", file: "src/c.ts", line: 7 }],
      endpoints_affected: ["GET /api/x"],
      crons_affected: [],
    },
  ],
  summary: "3 changed symbols · 3 callers · 2 endpoints · 1 cron",
  degraded: false,
};

function renderBlast(repoFullName: string | null = "acme/api") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast }}>
      <BlastRadius prId="p1" repoId="r1" repoFullName={repoFullName} headSha="sha1" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  refetch.mockReset();
  resyncMutate.mockReset();
  resyncState = { isPending: false, isSuccess: false };
  queryState = { data: DATA, isLoading: false, isError: false };
});
afterEach(cleanup);

describe("BlastRadius", () => {
  it("shows the stat counts and renders caller locations as GitHub links at the head sha", () => {
    renderBlast();
    const region = screen.getByRole("region", { name: "Blast radius" });
    // 3 symbols, 3 callers, 2 unique endpoints, 1 cron
    for (const stat of ["3symbols", "3callers", "2endpoints", "1cron/jobs"]) {
      expect(
        within(region).getByText((_, el) => el?.tagName === "SPAN" && el.textContent === stat),
      ).toBeInTheDocument();
    }

    const link = screen.getByRole("link", { name: "src/a.ts:12" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/blob/sha1/src/a.ts#L12");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("publicRouter")).toBeInTheDocument();
  });

  it("renders caller locations as plain text, not links, when the repo name is unknown", () => {
    renderBlast(null);
    expect(screen.getByText("src/a.ts:12")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows endpoints and crons as separate chip groups", () => {
    renderBlast();
    const endpoints = screen.getByRole("group", { name: "Endpoints affected" });
    const crons = screen.getByRole("group", { name: "Cron jobs affected" });
    expect(within(endpoints).getByText("GET /api/x")).toBeInTheDocument();
    expect(within(endpoints).getByText("POST /api/y")).toBeInTheDocument();
    expect(within(endpoints).queryByText("nightly-sync")).not.toBeInTheDocument();
    expect(within(crons).getByText("nightly-sync")).toBeInTheDocument();
    expect(within(crons).queryByText("GET /api/x")).not.toBeInTheDocument();
  });

  it("collapses and expands a symbol row; only the first row is open initially", () => {
    renderBlast();
    const first = screen.getByRole("button", { name: /rateLimit\(\)/ });
    const second = screen.getByRole("button", { name: /audit\(\)/ });
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(second).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("logger")).not.toBeInTheDocument();

    fireEvent.click(second);
    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("logger")).toBeInTheDocument();

    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("publicRouter")).not.toBeInTheDocument();
  });

  it("lists counted symbols without callers under one collapsed row", () => {
    renderBlast();
    // 3 symbols in the stat row = 2 with callers + 1 without
    const row = screen.getByRole("button", { name: "1 changed symbol without callers" });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("unused")).not.toBeInTheDocument();
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("unused")).toBeInTheDocument();
    expect(screen.getByText("function · src/unused.ts")).toBeInTheDocument();
  });

  it("shows no without-callers row when every changed symbol has callers", () => {
    queryState = {
      data: { ...DATA, changed_symbols: DATA.changed_symbols.filter((c) => c.name !== "unused") },
      isLoading: false,
      isError: false,
    };
    renderBlast();
    expect(screen.queryByRole("button", { name: /without callers/ })).not.toBeInTheDocument();
  });

  it("opens the graph in a modal dialog and keeps the tree in the card", () => {
    renderBlast();
    const group = screen.getByRole("group", { name: "Blast radius view" });
    expect(within(group).getByRole("button", { name: "tree" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(within(group).getByRole("button", { name: "graph" }));
    const dialog = screen.getByRole("dialog", { name: "Blast radius map" });
    expect(within(dialog).getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "graph" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("button", { name: "Close map" })).toHaveFocus();
    // the tree stays rendered behind the modal
    expect(screen.getByRole("button", { name: /rateLimit\(\)/ })).toBeInTheDocument();
  });

  it("shows one column header per kind with counts", () => {
    renderBlast();
    fireEvent.click(screen.getByRole("button", { name: "graph" }));
    const dialog = screen.getByRole("dialog");
    for (const header of ["2 SYMBOLS", "3 CALLERS", "2 ENDPOINTS", "1 CRON"]) {
      expect(within(dialog).getByText(header)).toBeInTheDocument();
    }
  });

  it.each([
    ["the close button", () => fireEvent.click(screen.getByRole("button", { name: "Close map" }))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["a backdrop click", () => fireEvent.click(screen.getByTestId("blast-graph-backdrop"))],
  ])("closes the modal with %s", (_label, close) => {
    renderBlast();
    fireEvent.click(screen.getByRole("button", { name: "graph" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    close();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "tree" })).toHaveAttribute("aria-pressed", "true");
  });

  it("links caller nodes to the GitHub line and dims unrelated nodes on hover", () => {
    renderBlast();
    fireEvent.click(screen.getByRole("button", { name: "graph" }));
    const dialog = screen.getByRole("dialog");
    const caller = within(dialog).getByRole("link", { name: "publicRouter — src/a.ts:12" });
    expect(caller).toHaveAttribute("href", "https://github.com/acme/api/blob/sha1/src/a.ts#L12");
    expect(caller).toHaveAttribute("rel", "noopener noreferrer");

    const audit = within(dialog).getByLabelText("audit (function) — src/audit.ts");
    fireEvent.mouseEnter(audit);
    expect(audit).toHaveAttribute("data-lit", "true");
    expect(within(dialog).getByRole("link", { name: "logger — src/c.ts:7" })).toHaveAttribute("data-lit", "true");
    expect(caller).toHaveAttribute("data-lit", "false");
    fireEvent.mouseLeave(audit);
    expect(caller).toHaveAttribute("data-lit", "true");
  });

  it("shows the empty state when there are no changed symbols", () => {
    queryState = { data: { ...DATA, changed_symbols: [], downstream: [] }, isLoading: false, isError: false };
    renderBlast();
    expect(screen.getByText("No changed symbols found.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Blast radius view" })).not.toBeInTheDocument();
  });

  it("says there are no downstream callers when symbols changed but nothing calls them", () => {
    queryState = { data: { ...DATA, downstream: [] }, isLoading: false, isError: false };
    renderBlast();
    expect(screen.getByText("3 changed symbols, no downstream callers found.")).toBeInTheDocument();
    expect(screen.queryByText("No changed symbols found.")).not.toBeInTheDocument();
  });

  it("does not show the degraded badge for a complete result", () => {
    renderBlast();
    expect(screen.queryByText("Partial result")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync" })).not.toBeInTheDocument();
  });

  it("shows the degraded badge with the reason and a Resync button that triggers the resync", () => {
    queryState = { data: { ...DATA, degraded: true, reason: "index_partial" }, isLoading: false, isError: false };
    renderBlast();
    expect(screen.getByText("Partial result")).toBeInTheDocument();
    expect(screen.getByText("The index is partial, so some callers may be missing.")).toBeInTheDocument();
    expect(screen.queryByText(/Resync started/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Resync/ }));
    expect(resyncMutate).toHaveBeenCalledTimes(1);
  });

  it("falls back to the no_data text when a degraded result has no reason", () => {
    queryState = { data: { ...DATA, degraded: true }, isLoading: false, isError: false };
    renderBlast();
    expect(screen.getByText(/not indexed yet/)).toBeInTheDocument();
  });

  it("disables Resync while pending and confirms after it succeeds", () => {
    queryState = { data: { ...DATA, degraded: true, reason: "index_failed" }, isLoading: false, isError: false };
    resyncState = { isPending: true, isSuccess: false };
    const { unmount } = renderBlast();
    expect(screen.getByRole("button", { name: /Resync/ })).toBeDisabled();
    unmount();

    resyncState = { isPending: false, isSuccess: true };
    renderBlast();
    expect(screen.getByRole("button", { name: /Resync/ })).toBeEnabled();
    expect(screen.getByText(/Resync started/)).toBeInTheDocument();
  });

  it("shows a loading placeholder instead of results while loading", () => {
    queryState = { isLoading: true, isError: false };
    renderBlast();
    expect(screen.getByLabelText("Loading blast radius")).toBeInTheDocument();
    expect(screen.queryByText("symbols")).not.toBeInTheDocument();
  });

  it("shows an error with a Retry button that refetches", () => {
    queryState = { isLoading: false, isError: true };
    renderBlast();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the blast radius.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
