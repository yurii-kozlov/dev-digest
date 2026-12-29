import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill, SkillStats } from "@devdigest/shared";
import skills from "../../../../../../../messages/en/skills.json";
import agents from "../../../../../../../messages/en/agents.json";

let query: { data?: SkillStats; isError: boolean };
vi.mock("@/lib/hooks/skills", () => ({ useSkillStats: () => ({ ...query, refetch: vi.fn() }) }));

import { StatsTab } from "./StatsTab";

afterEach(cleanup);

const STATS: SkillStats = {
  skill_id: "s1", window_days: 30, runs: 4, share: 0.5, avg_prompt_tokens: 412.4, avg_cost_usd: 0.02, avg_latency_ms: 6200,
  findings_total: 5, accepted: 3, dismissed: 1, pending: 1, accept_rate: 0.75,
  findings_by_severity: { CRITICAL: 1, WARNING: 4, SUGGESTION: 0 }, findings_by_category: [{ category: "bug", count: 5 }],
  agents: [{ agent_id: "a", agent_name: "Security Reviewer", runs: 4, share: 0.8 }], recent_runs: [],
};
const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ skills, agents }}>
      <StatsTab skill={{ id: "s1" } as Skill} />
    </NextIntlClientProvider>,
  );

describe("Skill detail — Stats tab", () => {
  it("shows usage, accept rate with its denominator, and agents", () => {
    query = { data: STATS, isError: false };
    show();
    expect(screen.getByText("50% of all traced runs")).toBeInTheDocument();
    expect(screen.getByText(/3 of 4 decided · 1 pending/)).toBeInTheDocument();
    expect(screen.getByText("small sample")).toBeInTheDocument();
    expect(screen.getByText("412")).toBeInTheDocument();
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getByText("4 runs · 80%")).toBeInTheDocument();
  });

  it("shows no figures while loading, after an error, or without runs", () => {
    query = { isError: false };
    show();
    expect(screen.getByRole("status")).toBeInTheDocument();
    cleanup();
    query = { data: STATS, isError: true };
    show();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Accept rate")).toBeNull();
    cleanup();
    query = { data: { ...STATS, runs: 0 }, isError: false };
    show();
    expect(screen.getByText("No runs with this skill yet")).toBeInTheDocument();
  });
});
