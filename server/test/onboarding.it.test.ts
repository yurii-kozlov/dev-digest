/**
 * The onboarding endpoints against a real Postgres and a real index, with a stub
 * model (SPEC-06 AC-6 to AC-16, NFR-1 to NFR-4, NFR-10).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { realpath } from 'node:fs/promises';
import type { OnboardingState, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { captureLogs } from './helpers/log-capture.js';
import { cleanupTempDirs, insertRepo, tempDir, writeFiles } from './helpers/project-context.js';
import { answer } from './helpers/onboarding.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { ExternalServiceError, InvalidModelOutputError } from '../src/platform/errors.js';
import { TimeoutError } from '../src/platform/resilience.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = (logLevel: 'silent' | 'info' = 'silent') => ({
  ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
  embeddingsEnabled: false,
  repoIntelEnabled: true,
  logLevel,
});

const FILES = {
  'package.json': JSON.stringify({ main: 'src/server.ts', scripts: { dev: 'tsx src/server.ts' } }),
  'README.md': '# svc README_MARKER\n',
  'src/server.ts': "import { helper } from './util';\napp.get('/health', helper);\n",
  'src/util.ts': 'export const helper = () => 1;\n',
};

const KINDS = ['architecture', 'critical_paths', 'run_locally', 'reading_path', 'first_tasks'];

type Behaviour = () => Promise<void>;

/** Counting model stub: `before` can delay or fail a call. */
function model() {
  const calls: Array<StructuredRequest<unknown>> = [];
  const stub = {
    calls,
    before: (async () => {}) as Behaviour,
    provider: {
      id: 'openai' as const,
      listModels: async () => [],
      complete: async () => {
        throw new Error('unused');
      },
      embed: async () => [],
      completeStructured: async <T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
        calls.push(req as StructuredRequest<unknown>);
        await stub.before();
        return {
          data: req.schema.parse(
            answer({ architecture: { body: 'AI_BODY', links: [], diagram: null } }),
          ),
          model: req.model,
          tokensIn: 1234,
          tokensOut: 56,
          costUsd: 0.0042,
          raw: '',
          attempts: 1,
        };
      },
    },
  };
  return stub;
}

/** A call that stays open until `release`. */
function held() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { before: () => gate, release };
}

const fail = (err: Error): Behaviour => async () => {
  throw err;
};

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !condition(); i++) await new Promise((r) => setTimeout(r, 25));
  if (!condition()) throw new Error('condition not met');
}

d('onboarding tour (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  const releases: Array<() => void> = [];
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterEach(async () => {
    for (const release of releases.splice(0)) release();
    for (const app of apps.splice(0)) {
      await app.container.onboardingJobs.onIdle();
      await app.close();
    }
  });
  afterAll(async () => {
    await pg?.stop();
    await cleanupTempDirs();
  });

  async function start(
    opts: { logLevel?: 'info'; noKey?: boolean; head?: { sha: string } } = {},
  ) {
    const llm = model();
    const head = opts.head ?? { sha: 'sha-1' };
    const git = new MockGitClient();
    git.currentHead = async () => head.sha;
    const app = await buildApp({
      config: config(opts.logLevel),
      db: pg.handle.db,
      overrides: {
        git,
        ...(opts.noKey
          ? { secrets: { get: async () => undefined, set: async () => {} } as never }
          : { llm: { openrouter: llm.provider } }),
      },
    });
    apps.push(app);
    return { app, llm, head };
  }

  async function addRepo(
    app: FastifyInstance,
    files: Record<string, string> = FILES,
    opts: { index?: boolean; workspace?: string } = {},
  ) {
    const clone = await realpath(await tempDir());
    await writeFiles(clone, files);
    const repo = await insertRepo(pg.handle.db, opts.workspace ?? workspaceId, clone);
    if (opts.index ?? true) await app.container.repoIntel.indexRepo(repo.id);
    return repo.id;
  }

  const get = (app: FastifyInstance, id: string) =>
    app.inject({ method: 'GET', url: `/repos/${id}/onboarding` });
  const post = (app: FastifyInstance, id: string) =>
    app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
  const state = async (app: FastifyInstance, id: string) =>
    (await get(app, id)).json() as OnboardingState;

  async function generate(app: FastifyInstance, id: string): Promise<OnboardingState> {
    expect((await post(app, id)).statusCode).toBe(202);
    await app.container.onboardingJobs.onIdle();
    return state(app, id);
  }

  it('SPEC-06 AC-7: the state is none before, generating during and ready after a generation', async () => {
    const { app, llm } = await start();
    const id = await addRepo(app);
    const before = await get(app, id);
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({
      repo_id: id,
      state: 'none',
      tour: null,
      outdated: false,
      last_failure: null,
    });

    const call = held();
    releases.push(call.release);
    llm.before = call.before;
    // SPEC-06 AC-6: 202 answers while the model is still busy.
    const accepted = await post(app, id);
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toMatchObject({ repo_id: id, state: 'generating', tour: null });
    await until(() => llm.calls.length === 1);
    expect(await state(app, id)).toMatchObject({ state: 'generating', tour: null });

    call.release();
    await app.container.onboardingJobs.onIdle();
    expect((await state(app, id)).state).toBe('ready');
  });

  it('SPEC-06 AC-8: stores an AI tour with the five sections in order, read back after a restart', async () => {
    const { app, llm } = await start();
    const id = await addRepo(app);
    const after = await generate(app, id);

    expect(llm.calls).toHaveLength(1);
    expect(after.tour).toMatchObject({
      source: 'ai',
      skeleton_reason: null,
      commit_sha: 'sha-1',
      index: { files_indexed: 2, files_total: 2, partial: false },
      model: 'deepseek/deepseek-v4-flash',
      cost_usd: 0.0042,
    });
    expect(after.tour!.sections.map((s) => s.kind)).toEqual(KINDS);
    expect(after.tour!.sections[0]!.body).toBe('AI_BODY');

    const restarted = await start();
    expect(await state(restarted.app, id)).toEqual(after);
    expect(restarted.llm.calls).toHaveLength(0);
  });

  it('SPEC-06 NFR-3: a second request during a generation gets 202 and makes no second call', async () => {
    const { app, llm } = await start();
    const id = await addRepo(app);
    const call = held();
    releases.push(call.release);
    llm.before = call.before;

    const [one, two] = [await post(app, id), await post(app, id)];
    expect([one.statusCode, two.statusCode]).toEqual([202, 202]);
    expect(two.json().state).toBe('generating');
    await until(() => llm.calls.length > 0);
    call.release();
    await app.container.onboardingJobs.onIdle();
    expect(llm.calls).toHaveLength(1);
  });

  it('SPEC-06 NFR-3: four repos generate at the same time', async () => {
    const { app, llm } = await start();
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(await addRepo(app));
    const call = held();
    releases.push(call.release);
    llm.before = call.before;

    for (const id of ids) await post(app, id);
    await until(() => llm.calls.length === 4);
  });

  it.each([
    ['index_unavailable', FILES, false, 0],
    ['no_supported_files', { 'main.py': '# TODO: x\n', 'requirements.txt': 'flask\n' }, true, 0],
  ])(
    'SPEC-06 AC-11: stores a %s skeleton without a model call',
    async (reason, files, index, calls) => {
      const { app, llm } = await start();
      const id = await addRepo(app, files, { index });
      const after = await generate(app, id);

      expect(llm.calls).toHaveLength(calls);
      expect(after.state).toBe('ready');
      expect(after.tour).toMatchObject({
        source: 'skeleton',
        skeleton_reason: reason,
        model: null,
        cost_usd: null,
      });
      expect(after.tour!.sections.map((s) => s.kind)).toEqual(KINDS);
    },
  );

  it('SPEC-06 AC-11: without a provider key the skeleton says llm_not_configured', async () => {
    const { app } = await start({ noKey: true });
    const id = await addRepo(app);

    expect((await generate(app, id)).tour).toMatchObject({
      source: 'skeleton',
      skeleton_reason: 'llm_not_configured',
    });
  });

  const info = { model: 'm', tokensIn: 1, tokensOut: 1, costUsd: null };

  it.each([
    ['llm_failed', new ExternalServiceError('PROVIDER_MARKER')],
    ['llm_timeout', new TimeoutError(90_000)],
    [
      'llm_invalid_output',
      new InvalidModelOutputError('PROVIDER_MARKER', info, { raw: 'RAW_MARKER' }),
    ],
  ])(
    'SPEC-06 AC-11: a %s call stores a skeleton, keeping provider text out of logs and responses',
    async (reason, error) => {
      const { app, llm } = await start({ logLevel: 'info' });
      const logs = captureLogs(app);
      const id = await addRepo(app);
      llm.before = fail(error);
      const after = await generate(app, id);

      expect(after.tour).toMatchObject({ source: 'skeleton', skeleton_reason: reason });
      const [row] = await pg.handle.db
        .select()
        .from(t.onboarding)
        .where(eq(t.onboarding.repoId, id));
      expect(JSON.stringify([row, after]) + logs.text()).not.toMatch(/RAW_MARKER|PROVIDER_MARKER/);
    },
  );

  it('SPEC-06 NFR-10: logs one record per generation with its fields and no repo text or output', async () => {
    const { app } = await start({ logLevel: 'info' });
    const logs = captureLogs(app);
    const id = await addRepo(app);
    await generate(app, id);

    const records = logs
      .text()
      .split('\n')
      .filter((line) => line.includes('onboarding generation finished'));
    expect(records).toHaveLength(1);
    expect(JSON.parse(records[0]!)).toMatchObject({
      repoId: id,
      source: 'ai',
      reason: null,
      durationMs: expect.any(Number),
      model: 'deepseek/deepseek-v4-flash',
      tokensIn: 1234,
      tokensOut: 56,
      costUsd: 0.0042,
    });
    expect(logs.text()).not.toMatch(/README_MARKER|AI_BODY/);
  });

  it('SPEC-06 AC-15: a failed generation keeps the AI tour with last_failure until one succeeds', async () => {
    const { app, llm } = await start();
    const id = await addRepo(app);
    const first = await generate(app, id);

    llm.before = fail(new ExternalServiceError('down'));
    const failed = await generate(app, id);
    expect(failed.tour).toEqual(first.tour);
    expect(failed.last_failure).toEqual({ reason: 'llm_failed', failed_at: expect.any(String) });

    llm.before = async () => {};
    const again = await generate(app, id);
    expect(again.last_failure).toBeNull();
    expect(again.tour!.source).toBe('ai');
    expect(again.tour!.generated_at).not.toBe(first.tour!.generated_at);
  });

  it('SPEC-06 AC-16: the tour is outdated after a re-index at a new commit', async () => {
    const { app, head } = await start();
    const id = await addRepo(app);
    expect((await generate(app, id)).outdated).toBe(false);

    head.sha = 'sha-2';
    await app.container.repoIntel.indexRepo(id);

    const after = await state(app, id);
    expect(after.outdated).toBe(true);
    expect(after.tour!.commit_sha).toBe('sha-1');
  });

  it('SPEC-06 AC-13: a repo without a working copy answers 409 repo_not_cloned', async () => {
    const { app } = await start();
    const repo = await insertRepo(pg.handle.db, workspaceId, null);

    for (const res of [await get(app, repo.id), await post(app, repo.id)]) {
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('repo_not_cloned');
    }
  });

  it('SPEC-06 NFR-4: a repo of another workspace and an unknown repo answer 404 not_found', async () => {
    const { app, llm } = await start();
    const [other] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: 'other' })
      .returning();
    const foreign = await addRepo(app, FILES, { index: false, workspace: other!.id });
    const uncloned = await insertRepo(pg.handle.db, other!.id, null);

    for (const id of [foreign, uncloned.id, '00000000-0000-0000-0000-000000000000']) {
      for (const res of [await get(app, id), await post(app, id)]) {
        expect(res.statusCode).toBe(404);
        expect(res.json().error.code).toBe('not_found');
      }
    }
    await app.container.onboardingJobs.onIdle();
    expect(llm.calls).toHaveLength(0);
  });

  it('SPEC-06 NFR-3: a restart during a generation leaves the previous tour and no generating state', async () => {
    const { app, llm } = await start();
    const id = await addRepo(app);
    const first = await generate(app, id);
    const call = held();
    releases.push(call.release);
    llm.before = call.before;
    await post(app, id);
    await until(() => llm.calls.length === 2);

    const restarted = await start();
    expect(await state(restarted.app, id)).toMatchObject({ state: 'ready', tour: first.tour });
  });

  it('SPEC-06 NFR-3: deleting the repo during a generation ends quietly', async () => {
    const { app, llm } = await start({ logLevel: 'info' });
    const logs = captureLogs(app);
    const id = await addRepo(app);
    const call = held();
    releases.push(call.release);
    llm.before = call.before;
    await post(app, id);
    await until(() => llm.calls.length === 1);

    const deleted = await app.inject({ method: 'DELETE', url: `/repos/${id}` });
    expect(deleted.statusCode).toBe(200);
    call.release();
    await app.container.onboardingJobs.onIdle();

    expect((await get(app, id)).statusCode).toBe(404);
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, id));
    expect(rows).toEqual([]);
    expect(logs.text()).not.toContain('errorName');
  });

  it('SPEC-06 NFR-1: reading and the 202 answer take at most 300 ms p95', async () => {
    const { app, llm } = await start();
    const id = await addRepo(app);
    await generate(app, id);
    const call = held();
    releases.push(call.release);
    llm.before = call.before;

    const timed = async (run: () => Promise<{ statusCode: number }>, status: number) => {
      const times: number[] = [];
      for (let i = 0; i < 20; i++) {
        const started = performance.now();
        expect((await run()).statusCode).toBe(status);
        times.push(performance.now() - started);
      }
      return times.sort((a, b) => a - b)[18]!;
    };

    expect(await timed(() => get(app, id), 200)).toBeLessThanOrEqual(300);
    expect(await timed(() => post(app, id), 202)).toBeLessThanOrEqual(300);
  });
});
