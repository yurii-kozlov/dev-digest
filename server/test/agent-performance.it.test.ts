import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { AgentPerf, AgentStats } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const d = (await dockerAvailable()) ? describe : describe.skip;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

d('GET /agents/performance (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  const ids: Record<string, string> = {};
  const get = async (qs = '') => app.inject({ method: 'GET', url: `/agents/performance${qs}` });

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const workspaceId = (await db.select().from(t.workspaces))[0]!.id;
    const prId = (await db.select().from(t.pullRequests))[0]!.id;
    for (const name of ['A', 'B', 'Idle']) {
      const [row] = await db
        .insert(t.agents)
        .values({ workspaceId, name, provider: 'openai', model: 'gpt-4.1', systemPrompt: 'x' })
        .returning();
      ids[name] = row!.id;
    }
    const run = async (
      agentId: string | null, ago: number, cost: number | null, provider: string,
      decided: [accepted: number, dismissed: number] = [0, 0], status = 'done',
    ) => {
      const [row] = await db
        .insert(t.agentRuns)
        .values({
          workspaceId, agentId, prId, provider, model: 'm', status, source: 'local',
          ranAt: new Date(Date.now() - ago), costUsd: cost, durationMs: cost === null ? null : 1000 + ago / HOUR,
        })
        .returning();
      const [review] = await db
        .insert(t.reviews)
        .values({ workspaceId, prId, agentId, runId: row!.id, kind: 'review' })
        .returning();
      const n = decided[0] + decided[1];
      if (n === 0) return;
      await db.insert(t.findings).values(
        Array.from({ length: n }, (_, i) => ({
          reviewId: review!.id, file: 'a.ts', startLine: 1, endLine: 1, severity: 'WARNING', category: 'bug',
          title: 't', rationale: 'r', confidence: 0.9,
          acceptedAt: i < decided[0] ? new Date() : null,
          dismissedAt: i < decided[0] ? null : new Date(),
        })),
      );
    };
    await run(ids.A!, HOUR, 0.1, 'openai', [9, 1]);
    await run(ids.A!, 2 * DAY, null, 'openai', [0, 0], 'failed');
    await run(ids.A!, 5 * DAY, 0.3, 'openrouter');
    await run(ids.B!, 2 * HOUR, 0, 'openrouter', [0, 1]);
    await run(ids.B!, 45 * DAY, 5, 'openai');
    await run(null, 3 * DAY, 0.2, 'openai');
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: { git: new MockGitClient({ diff: '' }), github: new MockGitHubClient() },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it.each([1, 30, 60])('matches every agent Stats for %i days', async (days) => {
    const perf = (await get(`?days=${days}`)).json() as AgentPerf;
    for (const row of perf.agents.filter((a) => a.agent_id)) {
      const stats = (await app.inject({ method: 'GET', url: `/agents/${row.agent_id}/stats?days=${days}` })).json() as AgentStats;
      for (const key of ['runs', 'accepted', 'dismissed', 'accept_rate', 'findings_total'] as const) expect(row[key]).toBe(stats[key]);
      for (const key of ['total_cost_usd', 'avg_cost_usd', 'avg_latency_ms'] as const) {
        if (stats[key] === null) expect(row[key]).toBeNull();
        else expect(row[key]).toBeCloseTo(stats[key]!, 6);
      }
    }
  });

  it('adds up: totals, breakdowns, pooled rate, deleted and idle agents', async () => {
    const perf = (await get()).json() as AgentPerf;
    const total = perf.summary.total_cost_usd!;
    expect(total).toBeCloseTo(0.6, 6);
    for (const list of [perf.cost_by_agent, perf.cost_by_model]) {
      expect(list.reduce((n, x) => n + x.value, 0)).toBeCloseTo(total, 6);
    }
    expect(perf.summary.avg_accept_rate).toBeCloseTo(9 / 11, 6);
    expect(perf.summary.most_active_agent).toMatchObject({ agent_name: 'A', runs: 3 });
    expect(perf.summary.cost_split).toMatchObject({ estimated_runs: 2, unknown_runs: 2, billed_runs: 0, costed_runs: 4 });
    expect(perf.agents.find((a) => a.agent_id === null)).toMatchObject({ agent_name: null, runs: 1 });
    expect(perf.agents.find((a) => a.agent_id === ids.Idle)).toMatchObject({
      runs: 0, total_cost_usd: null, accept_rate: null, avg_latency_ms: null, last_run_at: null,
    });
  });

  it('keeps last_run_at outside the period and counts whole UTC days', async () => {
    const day = new Date(Date.now() - 45 * DAY).toISOString().slice(0, 10);
    const perf = (await get(`?from=${day}&to=${day}`)).json() as AgentPerf;
    expect(perf.summary.runs).toBe(1);
    expect(perf.summary.total_cost_usd).toBeCloseTo(5, 6);
    expect(perf.agents.find((a) => a.agent_id === ids.A)).toMatchObject({ runs: 0 });
    expect(perf.agents.find((a) => a.agent_id === ids.A)!.last_run_at).not.toBeNull();
  });

  it.each([
    '?days=0', '?days=366', '?from=2026-01-01', '?from=2026-02-30&to=2026-03-01', '?from=2026-03-02&to=2026-03-01',
    '?from=2024-01-01&to=2026-01-01', '?days=3&from=2026-01-01&to=2026-01-02', '?from=2999-01-01&to=2999-01-02',
  ])('rejects %s with 422', async (qs) => {
    expect((await get(qs)).statusCode).toBe(422);
  });
});
