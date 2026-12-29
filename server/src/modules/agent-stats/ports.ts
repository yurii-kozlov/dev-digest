import type { AgentStatsRaw, StatsRange } from './domain.js';
import type { AgentPerfRaw, PerfAgent, PeriodBounds } from './performance.js';
import type { SkillStatsRaw } from './skill-stats.js';

/**
 * Ports the agent-stats use case needs. `AgentStatsRepository` (Drizzle)
 * implements `AgentStatsStore`; the agents repository satisfies `AgentLookup`.
 */

export interface AgentStatsStore {
  load(
    workspaceId: string,
    agentId: string,
    range: StatsRange,
    limits: { trend: number; recent: number },
  ): Promise<AgentStatsRaw>;
  loadPerformance(workspaceId: string, period: PeriodBounds): Promise<AgentPerfRaw>;
  loadSkill(workspaceId: string, skillId: string, period: PeriodBounds, recent: number): Promise<SkillStatsRaw>;
}

export interface AgentLookup {
  getById(workspaceId: string, id: string): Promise<{ id: string; name: string } | undefined>;
  list(workspaceId: string): Promise<PerfAgent[]>;
}

/** Satisfied by the skills repository. */
export interface SkillLookup {
  getById(workspaceId: string, id: string): Promise<{ id: string } | undefined>;
}
