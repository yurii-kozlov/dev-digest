/** Pure rules of the Agent Performance page: period, sorting, labels. */
import type { AgentPerf, AgentPerfRow } from "@devdigest/shared";

/** Fewer decided findings than this = small sample. */
export const MIN_DECIDED = 10;
const DAY_MS = 86_400_000;
const MAX_DAYS = 365;

export type Period = { kind: "day" | "month" } | { kind: "custom"; from: string; to: string };

export const utcToday = () => new Date().toISOString().slice(0, 10);

export function isValidRange(from: string, to: string, today = utcToday()): boolean {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  return a <= b && from <= today && (b - a) / DAY_MS + 1 <= MAX_DAYS;
}

/** Period from the URL; anything unusable → 30 days, flagged as invalid. */
export function parsePeriod(params: URLSearchParams): { period: Period; invalid: boolean } {
  const [days, from, to] = [params.get("days"), params.get("from"), params.get("to")];
  if (days === null && from === null && to === null) return { period: { kind: "month" }, invalid: false };
  if (days !== null && from === null && to === null) {
    if (days === "1") return { period: { kind: "day" }, invalid: false };
    if (days === "30") return { period: { kind: "month" }, invalid: false };
  }
  if (days === null && from && to && isValidRange(from, to)) {
    return { period: { kind: "custom", from, to }, invalid: false };
  }
  return { period: { kind: "month" }, invalid: true };
}

export function periodQuery(p: Period): string {
  if (p.kind === "custom") return `from=${p.from}&to=${p.to}`;
  return p.kind === "day" ? "days=1" : "days=30";
}

export type CostOriginLabel = "estimated" | "billed" | "unknown" | "mixed";

/** From run counts, not amounts, so a real $0.00 is labelled too. Null = no costed run. */
export function costOrigin(split: AgentPerfRow["cost_split"]): CostOriginLabel | null {
  const present = (["estimated", "billed", "unknown"] as const).filter((o) => split[`${o}_runs`] > 0);
  return present.length > 1 ? "mixed" : (present[0] ?? null);
}

export type SortKey = "agent" | "runs" | "avgCost" | "avgDuration" | "accept" | "lastRun";
export type SortDir = "asc" | "desc";

const isSmall = (r: AgentPerfRow) => r.accept_rate !== null && r.accepted + r.dismissed < MIN_DECIDED;

function valueOf(r: AgentPerfRow, key: SortKey): string | number | null {
  switch (key) {
    case "agent":
      return r.agent_name?.toLowerCase() ?? null;
    case "runs":
      return r.runs;
    case "avgCost":
      return r.avg_cost_usd;
    case "avgDuration":
      return r.avg_latency_ms;
    case "accept":
      return r.accept_rate;
    case "lastRun":
      return r.last_run_at === null ? null : Date.parse(r.last_run_at);
  }
}

/** Missing values last in both directions; small samples after reliable accept rates; ties A–Z. */
export function sortRows(rows: AgentPerfRow[], key: SortKey, dir: SortDir): AgentPerfRow[] {
  const byName = (a: AgentPerfRow, b: AgentPerfRow) =>
    Number(a.agent_name === null) - Number(b.agent_name === null) ||
    (a.agent_name ?? "").localeCompare(b.agent_name ?? "");
  return [...rows].sort((a, b) => {
    const [x, y] = [valueOf(a, key), valueOf(b, key)];
    if (x === null || y === null) return Number(x === null) - Number(y === null) || byName(a, b);
    if (key === "accept" && isSmall(a) !== isSmall(b)) return isSmall(a) ? 1 : -1;
    const order = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
    return (dir === "asc" ? order : -order) || byName(a, b);
  });
}

export type EmptyKind = "noAgents" | "never" | "period";

/** Why the whole page is empty; null when the period has runs. */
export function emptyKind(perf: AgentPerf): EmptyKind | null {
  if (perf.summary.runs > 0) return null;
  if (perf.agents.length === 0) return "noAgents";
  return perf.agents.every((a) => a.last_run_at === null) ? "never" : "period";
}

/** One precision for the total and its parts, so the list visibly adds up. */
export function formatAmount(value: number, total: number): string {
  return `$${value.toFixed(total >= 10 || total === 0 ? 2 : 4)}`;
}
