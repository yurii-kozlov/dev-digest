import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentPerf, AgentPerfRow } from "@devdigest/shared";
import messages from "../../../../../messages/en/agentPerformance.json";

let query: { data?: AgentPerf; isError: boolean };
let search = "";
const usePerf = vi.fn((_q: string) => ({ ...query, refetch: vi.fn() }));
const replace = vi.fn();
vi.mock("@/lib/hooks/agents", () => ({ useAgentPerformance: (q: string) => usePerf(q) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/agent-performance",
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("next/link", () => ({
  default: ({ children, ...p }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...p}>{children}</a>,
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { AgentPerformanceView } from "./AgentPerformanceView";
import { costOrigin, parsePeriod, sortRows } from "./helpers";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  search = "";
});

const SPLIT = {
  estimated_usd: 0, billed_usd: 0, unknown_usd: 0, estimated_runs: 0, billed_runs: 0, unknown_runs: 0, costed_runs: 0, uncosted_runs: 0,
};
const row = (name: string | null, accepted: number, dismissed: number, over: Partial<AgentPerfRow> = {}): AgentPerfRow => ({
  agent_id: name, agent_name: name, provider: "openai", model: "m", runs: 5, findings_total: 0, accepted, dismissed,
  accept_rate: accepted + dismissed ? accepted / (accepted + dismissed) : null, dismiss_rate: null, avg_findings_per_run: null,
  total_cost_usd: 0.5, avg_cost_usd: 0.1, cost_split: { ...SPLIT, estimated_runs: 5, costed_runs: 5 }, avg_latency_ms: 6200,
  last_run_at: "2026-12-01T00:00:00Z", findings_by_severity: { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 }, ...over,
});
const IDLE = { runs: 0, total_cost_usd: null, avg_cost_usd: null, cost_split: SPLIT, avg_latency_ms: null, last_run_at: null };
const perf = (agents: AgentPerfRow[], runs = 10): AgentPerf => ({
  period: { from: "", to: "" },
  summary: {
    runs, total_cost_usd: 1, cost_split: { ...SPLIT, estimated_runs: 8, costed_runs: 8, uncosted_runs: 2 }, accepted: 9, dismissed: 12,
    avg_accept_rate: 9 / 21, most_active_agent: { agent_id: "Solid", agent_name: "Solid", runs: 5, accept_rate: 0.4 },
  },
  agents,
  cost_by_agent: [{ key: "Solid", label: "Solid", value: 0.75 }, { key: null, label: null, value: 0.25 }],
  cost_by_model: [{ key: "openai/m", label: "openai/m", value: 1 }],
});
const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}>
      <AgentPerformanceView />
    </NextIntlClientProvider>,
  );
const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent);

describe("AgentPerformanceView", () => {
  it("shows figures, denominators, cost origin and shares", () => {
    query = { data: perf([row("Tiny", 1, 0), row("Solid", 8, 12), row("Idle", 0, 0, IDLE)]), isError: false };
    show();
    expect(names()).toEqual(["Solid", "Tiny", "Idle"]);
    expect(screen.getByText("9 of 21 decided")).toBeInTheDocument();
    expect(screen.getByText("2 runs without a recorded cost")).toBeInTheDocument();
    expect(screen.getByText("small sample")).toBeInTheDocument();
    expect(screen.getByText("No runs in this period")).toBeInTheDocument();
    expect(screen.getByText("75.0%")).toBeInTheDocument();
    expect(screen.getByText("Deleted agents")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /stats of Solid/ })).toHaveAttribute("href", "/agents/Solid?tab=stats");
    fireEvent.click(screen.getByRole("button", { name: "Agent" }));
    expect(names()).toEqual(["Idle", "Solid", "Tiny"]);
  });

  it("shows no figures while loading or after an error", () => {
    query = { isError: false };
    show();
    expect(screen.getByRole("status", { name: "Loading agent performance" })).toBeInTheDocument();
    expect(screen.queryByText("Total runs")).toBeNull();
    cleanup();
    query = { data: perf([row("Solid", 8, 12)]), isError: true };
    show();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Total runs")).toBeNull();
  });

  it.each([
    ["No agents yet", []],
    ["No agent runs yet", [row("Idle", 0, 0, IDLE)]],
    ["No runs in this period", [row("Old", 0, 0, { ...IDLE, last_run_at: "2026-01-01T00:00:00Z" })]],
  ])("empty state: %s", (title, agents) => {
    query = { data: perf(agents, 0), isError: false };
    show();
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("applies only a valid custom range", () => {
    query = { isError: false };
    show();
    expect(usePerf).toHaveBeenLastCalledWith("days=30");
    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("From (UTC)"), { target: { value: "2026-03-02" } });
    fireEvent.change(screen.getByLabelText("To (UTC)"), { target: { value: "2026-03-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("To (UTC)"), { target: { value: "2026-03-05" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(replace).toHaveBeenCalledWith("/agent-performance?from=2026-03-02&to=2026-03-05");
  });
});

describe("helpers", () => {
  it("keeps small samples and missing values last in both directions", () => {
    const rows = [row("None", 0, 0), row("Tiny", 1, 0), row("Low", 2, 18), row("High", 18, 2)];
    const order = (dir: "asc" | "desc") => sortRows(rows, "accept", dir).map((r) => r.agent_name);
    expect(order("desc")).toEqual(["High", "Low", "Tiny", "None"]);
    expect(order("asc")).toEqual(["Low", "High", "Tiny", "None"]);
  });

  it("reads the period from the URL and labels cost origin by run counts", () => {
    expect(parsePeriod(new URLSearchParams("days=1"))).toEqual({ period: { kind: "day" }, invalid: false });
    expect(parsePeriod(new URLSearchParams("days=7"))).toEqual({ period: { kind: "month" }, invalid: true });
    expect(costOrigin(SPLIT)).toBeNull();
    expect(costOrigin({ ...SPLIT, billed_runs: 1 })).toBe("billed");
    expect(costOrigin({ ...SPLIT, estimated_runs: 1, unknown_runs: 1 })).toBe("mixed");
  });
});
