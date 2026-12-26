import type { SkillStats } from '@devdigest/shared';
import { ratio, SEVERITIES, toRecentRuns, type FindingGroup, type RecentRun } from './domain.js';

/** Pure rules of the skill Stats tab; same formulas as `buildAgentStats`. */

/** Traced runs of one agent in the window; everything but `traced` counts only runs with the skill. */
export interface SkillAgentGroup {
  agentId: string | null;
  agentName: string | null;
  traced: number;
  runs: number;
  costed: number;
  costSum: number;
  timed: number;
  durationSum: number;
}

export interface SkillStatsRaw {
  agentGroups: SkillAgentGroup[];
  findingGroups: FindingGroup[];
  avgPromptTokens: number | null;
  recentRuns: RecentRun[];
}

const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((n, row) => n + pick(row), 0);

export function buildSkillStats(skillId: string, days: number, raw: SkillStatsRaw): SkillStats {
  const { agentGroups: groups, findingGroups: findings } = raw;
  const runs = sum(groups, (g) => g.runs);
  const total = sum(findings, (f) => f.total);
  const accepted = sum(findings, (f) => f.accepted);
  const dismissed = sum(findings, (f) => f.dismissed);
  const [CRITICAL, WARNING, SUGGESTION] = SEVERITIES.map((sev) =>
    sum(findings.filter((f) => f.severity === sev), (f) => f.total),
  ) as [number, number, number];
  const categories = [...new Set(findings.map((f) => f.category))];
  return {
    skill_id: skillId,
    window_days: days,
    runs,
    share: ratio(runs, sum(groups, (g) => g.traced)),
    avg_prompt_tokens: raw.avgPromptTokens,
    avg_cost_usd: ratio(sum(groups, (g) => g.costSum), sum(groups, (g) => g.costed)),
    avg_latency_ms: ratio(sum(groups, (g) => g.durationSum), sum(groups, (g) => g.timed)),
    findings_total: total,
    accepted,
    dismissed,
    pending: total - accepted - dismissed,
    accept_rate: ratio(accepted, accepted + dismissed),
    findings_by_severity: { CRITICAL, WARNING, SUGGESTION },
    findings_by_category: categories
      .map((category) => ({ category, count: sum(findings.filter((f) => f.category === category), (f) => f.total) }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
    agents: groups
      .filter((g) => g.runs > 0)
      .map((g) => ({ agent_id: g.agentId, agent_name: g.agentName, runs: g.runs, share: ratio(g.runs, g.traced) ?? 0 }))
      .sort((a, b) => b.runs - a.runs || (a.agent_name ?? '').localeCompare(b.agent_name ?? '')),
    recent_runs: toRecentRuns(raw.recentRuns),
  };
}
