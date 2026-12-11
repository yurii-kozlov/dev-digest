import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { IntentClassification, Review } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const SK = 'sk-abcdefghijklmnopqrstuvwx';
const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  DIFFBODYMARKER: 1,
   redisUrl: x,`;

const INTENT: IntentClassification = {
  summary: 'Add rate limiting',
  in_scope: ['rate limiter'],
  out_of_scope: ['auth'],
  risk_areas: ['latency'],
  confidence: 'high',
  missing_context: [],
};

const REVIEW: Review = {
  verdict: 'comment',
  summary: 'ok',
  score: 90,
  findings: [],
};

let seq = 0;

d('M3 intent (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const llm = () =>
    new MockLLMProvider('openai', { structuredBySchema: { IntentClassification: INTENT, Review: REVIEW } });

  const appWith = (provider = llm(), github = new MockGitHubClient(), logLevel = 'silent') =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: logLevel } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github,
        // the intent feature defaults to openrouter; route both providers to one recorder
        llm: { openai: provider, openrouter: provider },
      },
    });

  async function setupPr(body = 'Add rate limiting.', ws = workspaceId) {
    const name = `intent-api-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 5,
        title: 'Add rate limiting',
        author: 'a',
        branch: 'feat',
        base: 'main',
        headSha: 'sha-1',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body,
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/config.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  DIFFBODYMARKER: 1,\n   redisUrl: x,',
    });
    return pr!;
  }

  it('GET returns null before classify; POST classifies, persists and returns the stored created_at', async () => {
    const app = await appWith();
    const pr = await setupPr();

    const empty = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/intent` });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ intent: null });

    const post = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/intent/classify` });
    expect(post.statusCode).toBe(200);
    const created = post.json();
    expect(created).toMatchObject({ pr_id: pr.id, summary: 'Add rate limiting', head_sha: 'sha-1', stale: false });

    const [row] = await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, pr.id));
    expect(row!.intent).toBe('Add rate limiting');
    expect(row!.headSha).toBe('sha-1');
    expect(new Date(created.created_at).getTime()).toBe(row!.createdAt.getTime());

    const got = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/intent` })).json();
    expect(got.intent).toEqual(created);

    // re-classify replaces the single row
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/intent/classify` });
    expect(await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, pr.id))).toHaveLength(1);
    await app.close();
  });

  it('GET reports stale once the PR head sha moves', async () => {
    const app = await appWith();
    const pr = await setupPr();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/intent/classify` });
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'sha-2' }).where(eq(t.pullRequests.id, pr.id));
    const got = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/intent` })).json();
    expect(got.intent).toMatchObject({ head_sha: 'sha-1', stale: true });
    await app.close();
  });

  it('returns 404 for an unknown PR and for a PR of another workspace', async () => {
    const app = await appWith();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const foreign = await setupPr('x', other!.id);
    const unknown = '00000000-0000-4000-8000-000000000000';
    for (const id of [unknown, foreign.id]) {
      expect((await app.inject({ method: 'GET', url: `/pulls/${id}/intent` })).statusCode).toBe(404);
      expect((await app.inject({ method: 'POST', url: `/pulls/${id}/intent/classify` })).statusCode).toBe(404);
    }
    await app.close();
  });

  it('a review run makes two structured calls (intent, then review), persists pr_intent and logs no content', async () => {
    const provider = llm();
    const app = await appWith(provider, new MockGitHubClient(), 'info');
    const logged: unknown[] = [];
    const fake: Record<string, unknown> = {};
    for (const lvl of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
      fake[lvl] = (obj: unknown) => void logged.push(obj);
    }
    fake.child = () => fake;
    fake.level = 'info';
    vi.spyOn(app.log, 'child').mockReturnValue(fake as never);

    const pr = await setupPr(`Add rate limiting. Secret ${SK} https://jira.x.io/browse/A-1?token=URLSECRET`);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Intent Rev', provider: 'openai', model: 'gpt-4.1', system_prompt: 'rev' },
      })
    ).json();
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    expect(res.statusCode).toBe(200);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const structured = provider.calls.filter((c) => c.method === 'completeStructured');
    const names = structured.map((c) => (c.req as { schemaName: string }).schemaName);
    expect(names.slice(0, 2)).toEqual(['IntentClassification', 'Review']);

    const [row] = await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, pr.id));
    expect(row!.intent).toBe('Add rate limiting');

    // the review prompt carries the stated intent
    const reviewReq = structured[1]!.req as { messages: { content: string }[] };
    expect(reviewReq.messages.some((m) => m.content.includes('Stated intent'))).toBe(true);

    // logs: both prompt events share one correlationId, carry model + sections, and leak nothing
    const events = logged.filter((o) => (o as { event?: string })?.event === 'prompt.assembled') as {
      call: string;
      correlationId: string;
      model: string;
      sections: { name: string; source: string; chars: number; tokensEst: number }[];
    }[];
    expect(events.map((e) => e.call).sort()).toEqual(['intent_classifier', 'review']);
    expect(new Set(events.map((e) => e.correlationId)).size).toBe(1);
    expect(events[0]!.correlationId).toBeTruthy();
    for (const e of events) {
      expect(e.model).toBeTruthy();
      expect(e.sections.length).toBeGreaterThan(0);
      for (const s of e.sections) {
        expect(s).toMatchObject({ name: expect.any(String), source: expect.any(String), chars: expect.any(Number), tokensEst: expect.any(Number) });
      }
    }
    const json = JSON.stringify(logged);
    for (const needle of [SK, 'URLSECRET', 'DIFFBODYMARKER', 'Add rate limiting. Secret']) {
      expect(json).not.toContain(needle);
    }
    vi.restoreAllMocks();
    await app.close();
  });

  it('a review still runs (without intent) when the intent call fails', async () => {
    const provider = new MockLLMProvider('openai', {
      structuredBySchema: { IntentClassification: { bad: true }, Review: REVIEW },
    });
    const app = await appWith(provider);
    const pr = await setupPr();
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'NoIntent', provider: 'openai', model: 'gpt-4.1', system_prompt: 'rev' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })).json();
    expect(reviews).toHaveLength(1);
    expect(await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, pr.id))).toHaveLength(0);
    await app.close();
  });
});
