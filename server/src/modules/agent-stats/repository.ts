import { and, desc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { AgentStatsRaw, StatsRange } from './domain.js';
import type { AgentPerfRaw, PeriodBounds } from './performance.js';
import type { SkillStatsRaw } from './skill-stats.js';
import type { AgentStatsStore } from './ports.js';

const r = t.agentRuns;

/**
 * Drizzle implementation of `AgentStatsStore`: a handful of aggregate queries
 * (run in parallel), never one query per run. Workspace-scoped; all day/week
 * bucketing is done on `ran_at AT TIME ZONE 'UTC'`.
 */
export class AgentStatsRepository implements AgentStatsStore {
  constructor(private db: Db) {}

  /** All agents at once: three aggregate queries, whatever the number of agents. */
  async loadPerformance(workspaceId: string, period: PeriodBounds): Promise<AgentPerfRaw> {
    const mine = eq(r.workspaceId, workspaceId);
    const inPeriod = and(mine, gte(r.ranAt, period.from), lt(r.ranAt, period.to));
    const [runGroups, findingGroups, lastRuns] = await Promise.all([
      this.db
        .select({
          agentId: r.agentId,
          provider: r.provider,
          model: r.model,
          runs: sql<number>`count(*)`.mapWith(Number),
          costed: sql<number>`count(${r.costUsd})`.mapWith(Number),
          costSum: sql<number>`coalesce(sum(${r.costUsd}), 0)`.mapWith(Number),
          timed: sql<number>`count(${r.durationMs})`.mapWith(Number),
          durationSum: sql<number>`coalesce(sum(${r.durationMs}), 0)`.mapWith(Number),
        })
        .from(r)
        .where(inPeriod)
        .groupBy(r.agentId, r.provider, r.model),
      this.db
        .select({
          agentId: r.agentId,
          severity: t.findings.severity,
          total: sql<number>`count(*)`.mapWith(Number),
          accepted: sql<number>`count(${t.findings.acceptedAt})`.mapWith(Number),
          dismissed: sql<number>`count(*) filter (where ${t.findings.dismissedAt} is not null and ${t.findings.acceptedAt} is null)`.mapWith(Number),
        })
        .from(r)
        .innerJoin(t.reviews, eq(t.reviews.runId, r.id))
        .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
        .where(inPeriod)
        .groupBy(r.agentId, t.findings.severity),
      this.db
        .select({ agentId: r.agentId, at: sql<Date>`max(${r.ranAt})`.mapWith(r.ranAt) })
        .from(r)
        .where(mine)
        .groupBy(r.agentId),
    ]);
    return { runGroups, findingGroups, lastRuns };
  }

  /** One skill: the traced runs whose prompt included it (`skills_detail`). */
  async loadSkill(
    workspaceId: string,
    skillId: string,
    period: PeriodBounds,
    recent: number,
  ): Promise<SkillStatsRaw> {
    const mine = eq(r.workspaceId, workspaceId);
    const inPeriod = and(mine, gte(r.ranAt, period.from), lt(r.ranAt, period.to));
    const needle = JSON.stringify({ prompt_assembly: { skills_detail: [{ id: skillId }] } });
    const used = sql`${t.runTraces.trace} @> ${needle}::jsonb`;
    const tokens = sql`(
      select (s.elem->>'tokens')::numeric
      from jsonb_array_elements(${t.runTraces.trace}->'prompt_assembly'->'skills_detail') as s(elem)
      where s.elem->>'id' = ${skillId} limit 1
    )`;
    const [agentGroups, findingGroups, avg, recentRuns] = await Promise.all([
      this.db
        .select({
          agentId: r.agentId,
          agentName: t.agents.name,
          traced: sql<number>`count(*)`.mapWith(Number),
          runs: sql<number>`count(*) filter (where ${used})`.mapWith(Number),
          costed: sql<number>`count(${r.costUsd}) filter (where ${used})`.mapWith(Number),
          costSum: sql<number>`coalesce(sum(${r.costUsd}) filter (where ${used}), 0)`.mapWith(Number),
          timed: sql<number>`count(${r.durationMs}) filter (where ${used})`.mapWith(Number),
          durationSum: sql<number>`coalesce(sum(${r.durationMs}) filter (where ${used}), 0)`.mapWith(Number),
        })
        .from(r)
        .innerJoin(t.runTraces, eq(t.runTraces.runId, r.id))
        .leftJoin(t.agents, eq(t.agents.id, r.agentId))
        .where(inPeriod)
        .groupBy(r.agentId, t.agents.name),
      this.db
        .select({
          severity: t.findings.severity,
          category: t.findings.category,
          total: sql<number>`count(*)`.mapWith(Number),
          accepted: sql<number>`count(${t.findings.acceptedAt})`.mapWith(Number),
          dismissed: sql<number>`count(*) filter (where ${t.findings.dismissedAt} is not null and ${t.findings.acceptedAt} is null)`.mapWith(Number),
        })
        .from(r)
        .innerJoin(t.runTraces, eq(t.runTraces.runId, r.id))
        .innerJoin(t.reviews, eq(t.reviews.runId, r.id))
        .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
        .where(and(inPeriod, used))
        .groupBy(t.findings.severity, t.findings.category),
      this.db
        .select({ tokens: sql<string | null>`avg(${tokens})` })
        .from(r)
        .innerJoin(t.runTraces, eq(t.runTraces.runId, r.id))
        .where(and(inPeriod, used)),
      this.db
        .select({
          runId: r.id,
          ranAt: r.ranAt,
          repoId: t.pullRequests.repoId,
          prNumber: t.pullRequests.number,
          tokensIn: r.tokensIn,
          tokensOut: r.tokensOut,
          costUsd: r.costUsd,
          findings: r.findingsCount,
          source: r.source,
          status: r.status,
        })
        .from(r)
        .innerJoin(t.runTraces, eq(t.runTraces.runId, r.id))
        .leftJoin(t.pullRequests, eq(t.pullRequests.id, r.prId))
        .where(and(mine, used))
        .orderBy(desc(r.ranAt))
        .limit(recent),
    ]);
    const avgTokens = avg[0]?.tokens ?? null;
    return {
      agentGroups,
      findingGroups,
      avgPromptTokens: avgTokens === null ? null : Number(avgTokens),
      recentRuns,
    };
  }

  async load(
    workspaceId: string,
    agentId: string,
    range: StatsRange,
    limits: { trend: number; recent: number },
  ): Promise<AgentStatsRaw> {
    const mine = and(eq(r.workspaceId, workspaceId), eq(r.agentId, agentId));
    const inWindow = and(mine, gte(r.ranAt, range.from), lte(r.ranAt, range.to));
    const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;
    const curr = sql`${r.ranAt} >= ${ts(range.from)} and ${r.ranAt} <= ${ts(range.to)}`;
    const prev = sql`${r.ranAt} >= ${ts(range.prevFrom)} and ${r.ranAt} < ${ts(range.from)}`;
    const utc = sql`(${r.ranAt} at time zone 'UTC')`;

    const [totals, findingGroups, trend, perDay, weekly, traced, skills, recent] = await Promise.all([
      this.db
        .select({
          runs: sql<number>`count(*) filter (where ${curr})`.mapWith(Number),
          runsPrev: sql<number>`count(*) filter (where ${prev})`.mapWith(Number),
          costed: sql<number>`count(${r.costUsd}) filter (where ${curr})`.mapWith(Number),
          costSum: sql<number>`coalesce(sum(${r.costUsd}) filter (where ${curr}), 0)`.mapWith(Number),
          costedPrev: sql<number>`count(${r.costUsd}) filter (where ${prev})`.mapWith(Number),
          costSumPrev: sql<number>`coalesce(sum(${r.costUsd}) filter (where ${prev}), 0)`.mapWith(Number),
          avgDurationMs: sql<string | null>`avg(${r.durationMs}) filter (where ${curr})`,
        })
        .from(r)
        .where(and(mine, gte(r.ranAt, range.prevFrom), lte(r.ranAt, range.to))),

      this.db
        .select({
          severity: t.findings.severity,
          category: t.findings.category,
          total: sql<number>`count(*)`.mapWith(Number),
          accepted: sql<number>`count(${t.findings.acceptedAt})`.mapWith(Number),
          dismissed: sql<number>`count(*) filter (where ${t.findings.dismissedAt} is not null and ${t.findings.acceptedAt} is null)`.mapWith(Number),
        })
        .from(r)
        .innerJoin(t.reviews, eq(t.reviews.runId, r.id))
        .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
        .where(inWindow)
        .groupBy(t.findings.severity, t.findings.category),

      this.db
        .select({ ranAt: r.ranAt, findings: r.findingsCount })
        .from(r)
        .where(inWindow)
        .orderBy(desc(r.ranAt))
        .limit(limits.trend),

      this.db
        .select({
          day: sql<string>`to_char(${utc}, 'YYYY-MM-DD')`,
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(r)
        .where(and(mine, gte(r.ranAt, range.perDaySince), lte(r.ranAt, range.to)))
        .groupBy(sql`1`),

      this.db
        .select({
          // date_trunc('week') is ISO: weeks start on Monday.
          weekStart: sql<string>`to_char(date_trunc('week', ${utc}), 'YYYY-MM-DD')`,
          severity: t.findings.severity,
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(r)
        .innerJoin(t.reviews, eq(t.reviews.runId, r.id))
        .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
        .where(and(mine, gte(r.ranAt, range.weeklySince), lte(r.ranAt, range.to)))
        .groupBy(sql`1`, t.findings.severity),

      this.db
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(r)
        .innerJoin(t.runTraces, eq(t.runTraces.runId, r.id))
        .where(inWindow),

      this.db.execute<{ skill_id: string; name: string; runs: number }>(sql`
        select s.elem->>'id' as skill_id,
               (array_agg(s.elem->>'name' order by ${r.ranAt} desc))[1] as name,
               count(distinct ${r.id})::int as runs
        from ${r}
        join ${t.runTraces} on ${t.runTraces.runId} = ${r.id}
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(${t.runTraces.trace}->'prompt_assembly'->'skills_detail') = 'array'
               then ${t.runTraces.trace}->'prompt_assembly'->'skills_detail'
               else '[]'::jsonb end
        ) as s(elem)
        where ${inWindow} and s.elem->>'id' is not null
        group by 1
      `),

      this.db
        .select({
          runId: r.id,
          ranAt: r.ranAt,
          repoId: t.pullRequests.repoId,
          prNumber: t.pullRequests.number,
          tokensIn: r.tokensIn,
          tokensOut: r.tokensOut,
          costUsd: r.costUsd,
          findings: r.findingsCount,
          source: r.source,
          status: r.status,
        })
        .from(r)
        .leftJoin(t.pullRequests, eq(t.pullRequests.id, r.prId))
        .where(mine)
        .orderBy(desc(r.ranAt))
        .limit(limits.recent),
    ]);

    const tot = totals[0]!;
    return {
      runTotals: {
        runs: tot.runs,
        runsPrev: tot.runsPrev,
        costed: tot.costed,
        costSum: tot.costSum,
        costedPrev: tot.costedPrev,
        costSumPrev: tot.costSumPrev,
        avgDurationMs: tot.avgDurationMs === null ? null : Number(tot.avgDurationMs),
      },
      findingGroups,
      trend: trend.reverse(),
      runsPerDay: perDay,
      weeklySeverity: weekly,
      tracedRuns: traced[0]?.n ?? 0,
      skills: [...skills].map((s) => ({ skillId: s.skill_id, name: s.name, runs: Number(s.runs) })),
      recentRuns: recent,
    };
  }
}
