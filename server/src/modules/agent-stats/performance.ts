import type { AgentPerf, AgentPerfRow, CostSplit, PerfCostSegment } from '@devdigest/shared';
import { ratio, SEVERITIES } from './domain.js';

/** Pure rules of the all-agents dashboard; same formulas as `buildAgentStats`. */

export type PeriodRequest = { kind: 'rolling'; days: number } | { kind: 'custom'; from: string; to: string };

/** Half-open bounds: `from <= ran_at < to`. */
export interface PeriodBounds {
  from: Date;
  to: Date;
}

export interface PerfAgent {
  id: string;
  name: string;
  provider: string;
  model: string;
}

/** Runs of the period grouped by (agent, provider, model). */
export interface RunGroup {
  agentId: string | null;
  provider: string | null;
  model: string | null;
  runs: number;
  costed: number;
  costSum: number;
  timed: number;
  durationSum: number;
}

export interface PerfFindingGroup {
  agentId: string | null;
  severity: string;
  total: number;
  accepted: number;
  dismissed: number;
}

export interface AgentPerfRaw {
  runGroups: RunGroup[];
  findingGroups: PerfFindingGroup[];
  /** Latest run ever per agent. */
  lastRuns: { agentId: string | null; at: Date }[];
}

const DAY_MS = 86_400_000;

/** Custom days are UTC and inclusive; the end never passes `now`. Null = starts in the future. */
export function resolvePeriod(now: Date, req: PeriodRequest): PeriodBounds | null {
  if (req.kind === 'rolling') return { from: new Date(now.getTime() - req.days * DAY_MS), to: now };
  const from = new Date(`${req.from}T00:00:00.000Z`);
  if (from > now) return null;
  const end = Date.parse(`${req.to}T00:00:00.000Z`) + DAY_MS;
  return { from, to: new Date(Math.min(end, now.getTime())) };
}

const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((n, row) => n + pick(row), 0);

/** Origin is not stored yet: OpenAI / Anthropic costs are always our estimate, others unknown. */
function costSplit(groups: RunGroup[]): CostSplit {
  const estimated = groups.filter((g) => g.provider === 'openai' || g.provider === 'anthropic');
  const unknown = groups.filter((g) => !estimated.includes(g));
  const costed = sum(groups, (g) => g.costed);
  return {
    estimated_usd: sum(estimated, (g) => g.costSum),
    billed_usd: 0,
    unknown_usd: sum(unknown, (g) => g.costSum),
    estimated_runs: sum(estimated, (g) => g.costed),
    billed_runs: 0,
    unknown_runs: sum(unknown, (g) => g.costed),
    costed_runs: costed,
    uncosted_runs: sum(groups, (g) => g.runs) - costed,
  };
}

function figures(groups: RunGroup[], findings: PerfFindingGroup[]) {
  const runs = sum(groups, (g) => g.runs);
  const costed = sum(groups, (g) => g.costed);
  const cost = sum(groups, (g) => g.costSum);
  const total = sum(findings, (f) => f.total);
  const accepted = sum(findings, (f) => f.accepted);
  const dismissed = sum(findings, (f) => f.dismissed);
  const [CRITICAL, WARNING, SUGGESTION] = SEVERITIES.map((sev) =>
    sum(findings.filter((f) => f.severity === sev), (f) => f.total),
  ) as [number, number, number];
  return {
    runs,
    findings_total: total,
    accepted,
    dismissed,
    accept_rate: ratio(accepted, accepted + dismissed),
    dismiss_rate: ratio(dismissed, accepted + dismissed),
    avg_findings_per_run: ratio(total, runs),
    total_cost_usd: costed > 0 ? cost : null,
    avg_cost_usd: ratio(cost, costed),
    cost_split: costSplit(groups),
    avg_latency_ms: ratio(sum(groups, (g) => g.durationSum), sum(groups, (g) => g.timed)),
    findings_by_severity: { CRITICAL, WARNING, SUGGESTION },
  };
}

function segmentsByModel(groups: RunGroup[]): PerfCostSegment[] {
  const byKey = new Map<string | null, number>();
  for (const g of groups) {
    if (g.costed === 0) continue;
    const key = g.model ? [g.provider, g.model].filter(Boolean).join('/') : null;
    byKey.set(key, (byKey.get(key) ?? 0) + g.costSum);
  }
  return [...byKey].map(([key, value]) => ({ key, label: key, value })).sort((a, b) => b.value - a.value);
}

export function buildAgentPerf(agents: PerfAgent[], period: PeriodBounds, raw: AgentPerfRaw): AgentPerf {
  const known = new Set(agents.map((a) => a.id));
  const ownerOf = (id: string | null) => (id !== null && known.has(id) ? id : null);
  const rowFor = (agent: PerfAgent | null): AgentPerfRow => {
    const id = agent?.id ?? null;
    const last = raw.lastRuns.filter((l) => ownerOf(l.agentId) === id).map((l) => l.at.getTime());
    return {
      agent_id: id,
      agent_name: agent?.name ?? null,
      provider: agent?.provider ?? null,
      model: agent?.model ?? null,
      ...figures(
        raw.runGroups.filter((g) => ownerOf(g.agentId) === id),
        raw.findingGroups.filter((f) => ownerOf(f.agentId) === id),
      ),
      last_run_at: last.length ? new Date(Math.max(...last)).toISOString() : null,
    };
  };

  const rows = agents.map(rowFor);
  const deleted = rowFor(null);
  if (deleted.runs > 0) rows.push(deleted);

  // Most runs wins; tie → latest run, then name.
  const [top] = rows
    .filter((r) => r.agent_id !== null && r.runs > 0)
    .sort(
      (a, b) =>
        b.runs - a.runs ||
        (b.last_run_at ?? '').localeCompare(a.last_run_at ?? '') ||
        (a.agent_name ?? '').localeCompare(b.agent_name ?? ''),
    );
  const all = figures(raw.runGroups, raw.findingGroups);

  return {
    period: { from: period.from.toISOString(), to: period.to.toISOString() },
    summary: {
      runs: all.runs,
      total_cost_usd: all.total_cost_usd,
      cost_split: all.cost_split,
      accepted: all.accepted,
      dismissed: all.dismissed,
      avg_accept_rate: all.accept_rate,
      most_active_agent: top
        ? { agent_id: top.agent_id!, agent_name: top.agent_name!, runs: top.runs, accept_rate: top.accept_rate }
        : null,
    },
    agents: rows,
    cost_by_agent: rows
      .flatMap((r) => (r.total_cost_usd === null ? [] : [{ key: r.agent_id, label: r.agent_name, value: r.total_cost_usd }]))
      .sort((a, b) => b.value - a.value),
    cost_by_model: segmentsByModel(raw.runGroups),
  };
}
