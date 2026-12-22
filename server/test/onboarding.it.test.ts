/**
 * The onboarding endpoints against a real Postgres and a real index, with a stub
 * model (SPEC-06 AC-6 to AC-16, NFR-1 to NFR-4, NFR-10).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { realpath, rm } from 'node:fs/promises';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import type { OnboardingState, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { captureLogs } from './helpers/log-capture.js';
import { cleanupTempDirs, insertRepo, tempDir, writeFiles } from './helpers/project-context.js';
import { answer } from './helpers/onboarding.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import { acquireRepoTurn } from '../src/modules/repo-intel/index-queue.js';
import { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import { INDEXER_VERSION } from '../src/modules/repo-intel/constants.js';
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

/**
 * An OpenAI-compatible endpoint on localhost that returns `contents` in order (the
 * last one repeats) and records each request body. The real provider talks to it,
 * so a repair request is visible.
 */
async function chatEndpoint(contents: string[]) {
  const bodies: Array<{
    model: string;
    max_tokens: number;
    messages: Array<{ content: string }>;
    response_format: unknown;
  }> = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      bodies.push(JSON.parse(raw));
      const content = contents[Math.min(bodies.length, contents.length) - 1];
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    bodies,
    provider: new OpenRouterProvider('test-key', {
      baseURL: `http://127.0.0.1:${port}/v1`,
      maxRetries: 0,
    }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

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

  async function storedRows(repoId: string) {
    return pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
  }

  it('SPEC-06 AC-13: B-7: a working copy folder that is gone answers 409 and stores nothing', async () => {
    const { app, llm } = await start();
    const clone = await realpath(await tempDir());
    const repo = await insertRepo(pg.handle.db, workspaceId, clone);
    await rm(clone, { recursive: true, force: true });

    const responses = [await get(app, repo.id), await post(app, repo.id)];
    await app.container.onboardingJobs.onIdle();

    expect(responses.map((r) => [r.statusCode, r.json().error?.code])).toEqual([
      [409, 'repo_not_cloned'],
      [409, 'repo_not_cloned'],
    ]);
    expect(await storedRows(repo.id)).toEqual([]);
    expect(llm.calls).toHaveLength(0);
  });

  it('SPEC-06 AC-13: B-7: a folder that disappears during a generation stores no skeleton', async () => {
    const { app } = await start();
    const clone = await realpath(await tempDir());
    await writeFiles(clone, FILES);
    const repo = await insertRepo(pg.handle.db, workspaceId, clone);
    // The generation waits for the repo's turn while the folder is removed.
    const release = await acquireRepoTurn(repo.id);
    releases.push(release);
    expect((await post(app, repo.id)).statusCode).toBe(202);

    await rm(clone, { recursive: true, force: true });
    releases.splice(releases.indexOf(release), 1);
    release();
    await app.container.onboardingJobs.onIdle();

    expect(await storedRows(repo.id)).toEqual([]);
  });

  /** A 5,000-file working copy whose index rows are written directly. */
  async function addLargeRepo() {
    const paths = Array.from(
      { length: 5000 },
      (_, i) => `src/feature-${String(i).padStart(4, '0')}/service.ts`,
    );
    const clone = await realpath(await tempDir());
    for (let i = 0; i < paths.length; i += 250) {
      await writeFiles(
        clone,
        Object.fromEntries(
          paths
            .slice(i, i + 250)
            .map((path, n) => [path, `app.get('/items/${i + n}', handler);\n// TODO: tidy\n`]),
        ),
      );
    }
    const repo = await insertRepo(pg.handle.db, workspaceId, clone);
    const index = new RepoIntelRepository(pg.handle.db);
    await index.upsertIndexState({
      repoId: repo.id,
      lastIndexedSha: 'sha-1',
      indexerVersion: INDEXER_VERSION,
      status: 'full',
      filesIndexed: paths.length,
      filesSkipped: 0,
      stats: { graphBuilt: true },
    });
    await index.replaceFileRank(
      repo.id,
      paths.map((filePath, i) => ({
        filePath,
        pagerank: 0,
        hotness: 0,
        rank: 1 - i / 10_000,
        percentile: 50,
      })),
    );
    await index.replaceEdges(
      repo.id,
      paths.slice(1).map((fromFile) => ({ fromFile, toFile: paths[0]! })),
    );
    await index.insertSymbols(
      paths.slice(0, 100).flatMap((path) =>
        Array.from({ length: 5 }, (_, n) => ({
          repoId: repo.id,
          path,
          name: `handler${n}`,
          kind: 'function',
          line: n + 1,
          endLine: n + 1,
          exported: true,
          signature: `export async function handler${n}(input: CreateItemInput): Promise<ItemResult>`,
          contentHash: 'h',
        })),
      ),
    );
    return repo.id;
  }

  it('SPEC-06 NFR-2: 5,000-file facts give one model request plus at most one repair, each within 16,000 input tokens', async () => {
    const tokenizer = new TiktokenTokenizer();
    // Invalid and as long as an answer may be, so the repair request is at its largest.
    const invalid = JSON.stringify({ wrong: 'lorem ipsum dolor sit amet '.repeat(600) });
    const valid = JSON.stringify(answer());
    expect(tokenizer.count(invalid)).toBeGreaterThan(3000);
    const id = await addLargeRepo();

    for (const [contents, requests, source] of [
      // The failing case first: afterwards a failure would keep the AI tour (AC-15).
      [[invalid], 2, 'skeleton'],
      [[invalid, valid], 2, 'ai'],
      [[valid], 1, 'ai'],
    ] as const) {
      const endpoint = await chatEndpoint([...contents]);
      try {
        const app = await buildApp({
          config: config(),
          db: pg.handle.db,
          overrides: { git: new MockGitClient(), llm: { openrouter: endpoint.provider } },
        });
        apps.push(app);

        const after = await generate(app, id);

        expect(endpoint.bodies).toHaveLength(requests);
        expect(after.tour).toMatchObject({ source, index: { files_indexed: 5000 } });
        for (const body of endpoint.bodies) {
          const input =
            body.messages.reduce((sum, m) => sum + tokenizer.count(m.content), 0) +
            tokenizer.count(JSON.stringify(body.response_format));
          expect(input).toBeLessThanOrEqual(16_000);
          expect(body).toMatchObject({ model: 'deepseek/deepseek-v4-flash', max_tokens: 4000 });
        }
      } finally {
        await endpoint.close();
      }
    }
  }, 120_000);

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
