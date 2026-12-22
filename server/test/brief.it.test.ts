/** PR brief endpoints against real Postgres with a mock model and GitHub (SPEC-08). */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { toJsonSchema } from '@devdigest/reviewer-core';
import { PrBriefRecord, type PrDetail, type StructuredRequest, type StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { captureLogs } from './helpers/log-capture.js';
import { tempDir, writeFiles, cleanupTempDirs } from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import { InvalidModelOutputError } from '../src/platform/errors.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const UNKNOWN = '00000000-0000-4000-8000-000000000000';

const ANSWER = {
  summary: 'MODEL-SUMMARY',
  risks: [
    { kind: 'behaviour', title: 'MODEL-TITLE', explanation: 'e', severity: 'high', file_refs: ['src/a.ts', 'made/up.ts'] },
  ],
  review_focus: [{ file: 'src/a.ts', line: 900, reason: 'MODEL-REASON' }],
};

type Call = StructuredRequest<unknown>;

/** A model that counts structured calls and behaves as `behave` says. */
class TestLlm extends MockLLMProvider {
  readonly structured: Call[] = [];
  behave: 'answer' | 'fail' | 'stall' | 'invalid' = 'answer';
  gate: Promise<void> | null = null;
  summary = ANSWER.summary;

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.structured.push(req as Call);
    if (this.gate) await this.gate;
    if (this.behave === 'fail') throw new Error('provider down PROVIDER-SECRET');
    if (this.behave === 'stall') return new Promise<never>(() => undefined);
    if (this.behave === 'invalid') {
      throw new InvalidModelOutputError(
        'invalid',
        { model: req.model, tokensIn: 10, tokensOut: 5, costUsd: null },
        { raw: 'RAW-MODEL-TEXT' },
      );
    }
    return {
      data: req.schema.parse({ ...ANSWER, summary: this.summary }),
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: '',
      attempts: 1,
    };
  }
}

const prDetail = (headSha: string): Partial<PrDetail> => ({
  head_sha: headSha,
  title: 'PR-TITLE-TEXT',
  body: 'PR-BODY-TEXT',
  additions: 2,
  deletions: 0,
  files_count: 1,
  files: [{ path: 'src/a.ts', additions: 2, deletions: 0, patch: '@@ -10,2 +10,4 @@\n+PATCH-TEXT' }],
  commits: [{ sha: headSha, message: 'm', author: 'a', committed_at: null }],
});

let seq = 0;

d('PR brief endpoints (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await cleanupTempDirs();
    await pg?.stop();
  });

  async function setup(opts: { env?: Record<string, string>; github?: Partial<PrDetail> } = {}) {
    const openai = new TestLlm('openai');
    const openrouter = new TestLlm('openai');
    const github = { detail: opts.github ?? prDetail('sha-1') };
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent', ...opts.env } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { github: new MockGitHubClient(github), llm: { openai, openrouter } },
    });
    return { app, openai, openrouter, github };
  }
  type App = Awaited<ReturnType<typeof setup>>['app'];

  async function setupPr(ws = workspaceId, clonePath: string | null = null) {
    const name = `brief-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}`, clonePath })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 5,
        title: 'PR-TITLE-TEXT',
        author: 'a',
        branch: 'feat',
        base: 'main',
        headSha: 'sha-1',
        body: 'PR-BODY-TEXT',
        additions: 2,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    return pr!;
  }

  const get = (app: App, id: string) => app.inject({ method: 'GET', url: `/pulls/${id}/brief` });
  const post = (app: App, id: string) => app.inject({ method: 'POST', url: `/pulls/${id}/brief` });
  const rows = (prId: string) => pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));

  it('AC-6, AC-1: GET is null, POST generates a grounded record, GET returns it without a model call', async () => {
    const { app, openai } = await setup();
    const pr = await setupPr();

    const before = await get(app, pr.id);
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ brief: null });
    expect(openai.structured).toHaveLength(0);

    const res = await post(app, pr.id);
    expect(res.statusCode).toBe(200);
    const record = PrBriefRecord.parse(res.json());
    expect(record).toMatchObject({
      pr_id: pr.id,
      head_sha: 'sha-1',
      stale: false,
      summary: 'MODEL-SUMMARY',
      risks: { risks: [{ file_refs: ['src/a.ts'] }] },
      review_focus: [{ file: 'src/a.ts', line: 13 }],
    });
    expect(openai.structured).toHaveLength(1);

    expect((await get(app, pr.id)).json()).toEqual({ brief: record });
    expect(openai.structured).toHaveLength(1);
    await app.close();
  });

  it('NFR-2: the one request has a repair limit, a 2,000-token answer and an abort signal', async () => {
    const { app, openai } = await setup();
    const pr = await setupPr();
    await post(app, pr.id);
    expect(openai.structured).toHaveLength(1);
    expect(openai.structured[0]).toMatchObject({ maxRetries: 1, maxTokens: 2000, maxRepairChars: 2000 });
    expect(openai.structured[0]!.signal).toBeInstanceOf(AbortSignal);
    await app.close();
  });

  it('AC-3: uses the risk_brief default, or the workspace override', async () => {
    const { app, openai, openrouter } = await setup();
    const pr = await setupPr();

    await post(app, pr.id);
    expect(openai.structured.map((c) => c.model)).toEqual(['gpt-4.1']);
    expect(openrouter.structured).toHaveLength(0);

    const put = await app.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { risk_brief: { provider: 'openrouter', model: 'vendor/chosen' } } },
    });
    expect(put.statusCode).toBe(200);
    const res = await post(app, pr.id);
    expect(openrouter.structured.map((c) => c.model)).toEqual(['vendor/chosen']);
    expect(openai.structured).toHaveLength(1);
    expect(res.json()).toMatchObject({ provider: 'openrouter', model: 'vendor/chosen' });

    await pg.handle.db.delete(t.settings).where(eq(t.settings.key, 'feature_models'));
    await app.close();
  });

  it('AC-7: a second generation replaces the stored brief', async () => {
    const { app, openai } = await setup();
    const pr = await setupPr();
    await post(app, pr.id);
    openai.summary = 'SECOND';
    await post(app, pr.id);

    expect(await rows(pr.id)).toHaveLength(1);
    expect((await get(app, pr.id)).json().brief.summary).toBe('SECOND');
    await app.close();
  });

  it('AC-7, AC-8: a generation takes the new commit and files, and a later head commit makes it stale', async () => {
    const { app, github } = await setup({ github: prDetail('sha-2') });
    const pr = await setupPr();

    const record = (await post(app, pr.id)).json();
    expect(record).toMatchObject({ head_sha: 'sha-2', stale: false });
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, pr.id));
    expect(files.map((f) => f.path)).toEqual(['src/a.ts']);

    github.detail = prDetail('sha-3');
    expect((await app.inject({ method: 'GET', url: `/pulls/${pr.id}` })).statusCode).toBe(200);
    expect((await get(app, pr.id)).json().brief).toMatchObject({ head_sha: 'sha-2', stale: true });
    await app.close();
  });

  it('B-4: the own-repo issue is used however many links come before it in the description', async () => {
    const links = Array.from({ length: 5 }, (_, i) => `https://example.com/doc-${i}`).join(' ');
    const { app, openai } = await setup({
      github: { ...prDetail('sha-1'), body: `${links}\n\nCloses #12` },
    });
    const pr = await setupPr();
    const [repo] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.id, pr.repoId));

    const res = await post(app, pr.id);
    expect(res.statusCode).toBe(200);
    const inputs = PrBriefRecord.parse(res.json()).inputs;
    expect(inputs.find((i) => i.input === 'linked_issue')).toMatchObject({
      status: 'included',
      refs: [`${repo!.fullName}#12`],
    });
    expect(openai.structured[0]!.messages.map((m) => m.content).join('\n')).toContain('Issue #12');
    await app.close();
  });

  it('B-5: a detail older than the synced PR does not replace it, and its brief is stale', async () => {
    const pushed = '2026-12-02T00:00:00.000Z';
    const { app, github } = await setup({
      github: { ...prDetail('sha-a'), updated_at: '2026-12-01T00:00:00.000Z' },
    });
    const pr = await setupPr();
    // What the store holds once the PR list sync has seen the push (commit B).
    await pg.handle.db
      .update(t.pullRequests)
      .set({ headSha: 'sha-b', body: 'BODY-B', updatedAt: new Date(pushed) })
      .where(eq(t.pullRequests.id, pr.id));
    await pg.handle.db.insert(t.prFiles).values({ prId: pr.id, path: 'b.ts', additions: 1, deletions: 0 });
    await pg.handle.db.insert(t.prCommits).values({ prId: pr.id, sha: 'sha-b', message: 'm', author: 'a' });
    expect(github.detail.head_sha).toBe('sha-a');

    const res = await post(app, pr.id);
    expect(res.statusCode).toBe(200);

    const [row] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, pr.id));
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, pr.id));
    const commits = await pg.handle.db.select().from(t.prCommits).where(eq(t.prCommits.prId, pr.id));
    expect({
      headSha: row!.headSha,
      body: row!.body,
      files: files.map((f) => f.path),
      commits: commits.map((c) => c.sha),
      briefStale: res.json().stale,
      readBackStale: (await get(app, pr.id)).json().brief.stale,
    }).toEqual({
      headSha: 'sha-b',
      body: 'BODY-B',
      files: ['b.ts'],
      commits: ['sha-b'],
      briefStale: true,
      readBackStale: true,
    });
    await app.close();
  });

  it.each(['fail', 'invalid', 'stall'] as const)(
    'AC-10, AC-11: a %s model is 502 without model text, and the stored brief stays',
    async (behave) => {
      const { app, openai } = await setup();
      const pr = await setupPr();
      await post(app, pr.id);
      const [stored] = await rows(pr.id);

      openai.behave = behave;
      // Only the 60 s generation deadline is shortened; every other timer is real.
      const real = globalThis.setTimeout;
      const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) =>
        real(fn, ms === 60_000 ? 2_000 : ms)) as typeof setTimeout);
      try {
        const res = await post(app, pr.id);
        expect(res.statusCode).toBe(502);
        expect(res.json().error.code).toBe('external_service_error');
        expect(res.json().error.details).toBeUndefined();
        expect(res.body).not.toMatch(/RAW-MODEL-TEXT|PROVIDER-SECRET/);
      } finally {
        spy.mockRestore();
      }
      expect(await rows(pr.id)).toEqual([stored]);
      await app.close();
    },
  );

  it('AC-12: without a provider key the answer is 500 config_error and nothing is stored', async () => {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { github: new MockGitHubClient(), secrets: new MockSecretsProvider({}) },
    });
    const pr = await setupPr();
    const res = await post(app, pr.id);
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('config_error');
    expect(await rows(pr.id)).toHaveLength(0);
    await app.close();
  });

  it('NFR-3: two parallel requests make one model call and get the same record', async () => {
    const { app, openai } = await setup();
    const pr = await setupPr();
    let release!: () => void;
    openai.gate = new Promise<void>((r) => (release = r));

    const first = post(app, pr.id);
    const second = post(app, pr.id);
    const both = Promise.all([first, second]);
    await vi.waitFor(() => expect(openai.structured).toHaveLength(1), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 200));
    release();

    const [a, b] = await both;
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(a.json()).toEqual(b.json());
    expect(openai.structured).toHaveLength(1);
    await app.close();
  });

  it('NFR-3: a generation cut off by a restart keeps the stored brief and blocks no later request', async () => {
    const before = await setup();
    const pr = await setupPr();
    await post(before.app, pr.id);
    const [stored] = await rows(pr.id);
    before.openai.behave = 'stall';
    void post(before.app, pr.id);
    await vi.waitFor(() => expect(before.openai.structured).toHaveLength(2), { timeout: 5000 });
    expect(await rows(pr.id)).toEqual([stored]);

    const after = await setup();
    after.openai.summary = 'AFTER-RESTART';
    const res = await post(after.app, pr.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().summary).toBe('AFTER-RESTART');
    await after.app.close();
  });

  it('NFR-4: GET and POST answer 404 for an unknown PR and for another workspace', async () => {
    const { app, openai } = await setup();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const foreign = await setupPr(other!.id);
    for (const id of [UNKNOWN, foreign.id]) {
      for (const res of [await get(app, id), await post(app, id)]) {
        expect(res.statusCode).toBe(404);
        expect(res.json().error.code).toBe('not_found');
      }
    }
    expect(openai.structured).toHaveLength(0);
    await app.close();
  });

  it('a stored value that does not match the contract counts as no brief', async () => {
    const { app } = await setup();
    const pr = await setupPr();
    await pg.handle.db.insert(t.prBrief).values({ prId: pr.id, json: { summary: 'from an old shape' } });
    const res = await get(app, pr.id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null });
    await app.close();
  });

  it('NFR-1: GET on the seeded PR takes at most 300 ms p95', async () => {
    const { app } = await setup();
    const [seeded] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.number, 482));
    await pg.handle.db.insert(t.prBrief).values({
      prId: seeded!.id,
      json: {
        pr_id: seeded!.id,
        head_sha: seeded!.headSha,
        generated_at: '2026-12-22T10:00:00.000Z',
        stale: false,
        intent: null,
        blast: null,
        summary: 'seeded',
        risks: { risks: [] },
        review_focus: [],
        history: null,
        inputs: [],
        provider: 'openai',
        model: 'gpt-4.1',
        tokens_in: 1,
        tokens_out: 1,
        cost_usd: null,
      },
    });
    const times: number[] = [];
    for (let i = 0; i < 40; i++) {
      const started = performance.now();
      const res = await get(app, seeded!.id);
      times.push(performance.now() - started);
      expect(res.json().brief.summary).toBe('seeded');
    }
    times.sort((a, b) => a - b);
    expect(times[Math.ceil(times.length * 0.95) - 1]).toBeLessThanOrEqual(300);
    await app.close();
  });

  it('NFR-8: logs one input and one result record per generation, with no PR, document or model text', async () => {
    const { app, openai } = await setup({ env: { LOG_LEVEL: 'info' } });
    const logs = captureLogs(app);
    const pr = await setupPr();
    await post(app, pr.id);
    openai.behave = 'invalid';
    await post(app, pr.id);

    const text = logs.text();
    const lines = text.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.filter((l) => l.event === 'prompt.assembled')).toHaveLength(2);
    const results = lines.filter((l) => String(l.msg).startsWith('brief: generation'));
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      prId: pr.id,
      commit: 'sha-1',
      provider: 'openai',
      model: 'gpt-4.1',
      requests: 1,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      durationMs: expect.any(Number),
      cause: null,
    });
    expect(results[1]).toMatchObject({ requests: 2, cause: 'invalid_output' });
    expect(text).not.toMatch(/PR-TITLE-TEXT|PR-BODY-TEXT|PATCH-TEXT|MODEL-SUMMARY|MODEL-TITLE|MODEL-REASON|RAW-MODEL-TEXT/);
    await app.close();
  });

  it('a failed write is 500 internal_error and neither the body nor the logs hold stored text', async () => {
    const { app } = await setup({ env: { LOG_LEVEL: 'info' } });
    const logs = captureLogs(app);
    const pr = await setupPr();
    await pg.handle.db.execute(sql`
      CREATE OR REPLACE FUNCTION brief_write_fails() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'write refused'; END $$ LANGUAGE plpgsql`);
    await pg.handle.db.execute(
      sql`CREATE TRIGGER brief_write_fails BEFORE INSERT ON pr_brief FOR EACH ROW EXECUTE FUNCTION brief_write_fails()`,
    );
    try {
      const res = await post(app, pr.id);
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({
        error: { code: 'internal_error', message: 'The brief could not be generated' },
      });
    } finally {
      await pg.handle.db.execute(sql`DROP TRIGGER brief_write_fails ON pr_brief`);
    }
    expect(logs.text()).toContain('brief: generation failed');
    expect(logs.text()).not.toMatch(/MODEL-SUMMARY|MODEL-TITLE|PR-BODY-TEXT/);
    await app.close();
  });

  it('NFR-9: the eleventh generation request within a minute is 429', async () => {
    // The limiter is off under NODE_ENV=test.
    const { app } = await setup({ env: { NODE_ENV: 'development' } });
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await post(app, UNKNOWN)).statusCode);
    expect(codes).toEqual([...Array<number>(10).fill(404), 429]);
    await app.close();
  });

  // Last: the documents are attached to an agent of the shared workspace.
  it('NFR-2: with 300 files and 20 documents the first request stays within 8,000 tokens', async () => {
    const root = await tempDir();
    const paths = Array.from({ length: 20 }, (_, i) => `specs/d${String(i).padStart(2, '0')}.md`);
    await writeFiles(root, Object.fromEntries(paths.map((p) => [p, `${p} rule text. `.repeat(150)])));
    const files = Array.from({ length: 300 }, (_, i) => ({
      path: `src/module-${i}/file.ts`,
      additions: 300 - i,
      deletions: 0,
      patch: '@@ -1,2 +1,3 @@\n+x',
    }));
    const { app, openai } = await setup({ github: { ...prDetail('sha-1'), files, files_count: 300 } });
    const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.enabled, true));
    await pg.handle.db
      .insert(t.agentContextDocs)
      .values(paths.map((path, position) => ({ agentId: agent!.id, workspaceId, path, position })));
    const pr = await setupPr(workspaceId, root);

    const res = await post(app, pr.id);
    expect(res.statusCode).toBe(200);
    expect(openai.structured).toHaveLength(1);

    const req = openai.structured[0]!;
    const tokens = new TiktokenTokenizer();
    const schema = JSON.stringify(toJsonSchema(req.schema, req.schemaName).schema);
    const total = req.messages.reduce((n, m) => n + tokens.count(m.content), tokens.count(schema));
    expect(total).toBeLessThanOrEqual(8000);

    const specs = res.json().inputs.find((i: { input: string }) => i.input === 'specs');
    expect(specs).toMatchObject({ status: 'partial', reason: 'over_budget' });
    expect([...specs.refs, ...specs.omitted_refs]).toEqual(paths);
    await app.close();
  });
});
