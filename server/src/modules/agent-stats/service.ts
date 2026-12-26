import type { AgentPerf, AgentStats, SkillStats } from '@devdigest/shared';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import type { AgentLookup, AgentStatsStore, SkillLookup } from './ports.js';
import { buildAgentStats, statsWindow } from './domain.js';
import { buildAgentPerf, resolvePeriod, type PeriodRequest } from './performance.js';
import { buildSkillStats } from './skill-stats.js';
import { RECENT_RUNS_LIMIT, TREND_RUNS_LIMIT } from './constants.js';

/** Per-agent quality aggregates for the agent editor's Stats tab (read-only). */
export class AgentStatsService {
  private readonly stats: AgentStatsStore;
  private readonly agents: AgentLookup;
  private readonly skills: SkillLookup;
  private readonly now: () => Date;

  constructor(deps: { stats: AgentStatsStore; agents: AgentLookup; skills: SkillLookup; now?: () => Date }) {
    this.stats = deps.stats;
    this.agents = deps.agents;
    this.skills = deps.skills;
    this.now = deps.now ?? (() => new Date());
  }

  /** Every agent of the workspace over one period (read-only, no model calls). */
  async performance(workspaceId: string, request: PeriodRequest): Promise<AgentPerf> {
    const period = resolvePeriod(this.now(), request);
    if (!period) throw new ValidationError('"from" must not be in the future');
    const [agents, raw] = await Promise.all([
      this.agents.list(workspaceId),
      this.stats.loadPerformance(workspaceId, period),
    ]);
    return buildAgentPerf(agents, period, raw);
  }

  /** Runs whose prompt included the skill (read-only, no model calls). */
  async skill(workspaceId: string, skillId: string, days: number): Promise<SkillStats> {
    if (!(await this.skills.getById(workspaceId, skillId))) throw new NotFoundError('Skill not found');
    const { from, to } = statsWindow(this.now(), days);
    const raw = await this.stats.loadSkill(workspaceId, skillId, { from, to }, RECENT_RUNS_LIMIT);
    return buildSkillStats(skillId, days, raw);
  }

  async get(workspaceId: string, agentId: string, days: number): Promise<AgentStats> {
    const agent = await this.agents.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    const window = statsWindow(this.now(), days);
    const raw = await this.stats.load(workspaceId, agentId, window, {
      trend: TREND_RUNS_LIMIT,
      recent: RECENT_RUNS_LIMIT,
    });
    return buildAgentStats(agent, window, raw);
  }
}
