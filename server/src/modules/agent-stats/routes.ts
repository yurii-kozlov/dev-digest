import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createAgentStatsService } from './index.js';
import { DEFAULT_STATS_DAYS, MAX_STATS_DAYS } from './constants.js';

const StatsQuery = z.object({
  days: z.coerce.number().int().min(1).max(MAX_STATS_DAYS).default(DEFAULT_STATS_DAYS),
});

const UtcDay = z.string().refine((v) => {
  const ms = Date.parse(`${v}T00:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(v);
}, 'Expected a date (YYYY-MM-DD)');

/** Either `days`, or both `from` and `to` (UTC days, inclusive). */
const PerformanceQuery = z
  .object({
    days: z.coerce.number().int().min(1).max(MAX_STATS_DAYS).optional(),
    from: UtcDay.optional(),
    to: UtcDay.optional(),
  })
  .superRefine((q, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (!q.from && !q.to) return;
    if (!q.from || !q.to) return fail('"from" and "to" must be sent together');
    if (q.days !== undefined) return fail('Use either "days" or "from" and "to"');
    const span = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 + 1;
    if (span < 1) fail('"from" must not be after "to"');
    if (span > MAX_STATS_DAYS) fail(`The period must not exceed ${MAX_STATS_DAYS} days`);
  });

/**
 * Agent editor Stats tab.
 *   GET /agents/:id/stats?days=30  → AgentStats over [now - days, now] (+ previous window deltas)
 *   GET /agents/performance?days=30 | ?from=&to=  → AgentPerf over all agents
 *   GET /skills/:id/stats?days=30  → SkillStats of the runs whose prompt included the skill
 */
export default async function agentStatsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = createAgentStatsService(container);

  app.get('/skills/:id/stats', { schema: { params: IdParams, querystring: StatsQuery } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.skill(workspaceId, req.params.id, req.query.days);
  });

  app.get('/agents/performance', { schema: { querystring: PerformanceQuery } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    const { days, from, to } = req.query;
    return service.performance(
      workspaceId,
      from && to ? { kind: 'custom', from, to } : { kind: 'rolling', days: days ?? DEFAULT_STATS_DAYS },
    );
  });

  app.get(
    '/agents/:id/stats',
    { schema: { params: IdParams, querystring: StatsQuery } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.get(workspaceId, req.params.id, req.query.days);
    },
  );
}
