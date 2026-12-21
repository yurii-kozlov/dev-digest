import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { ProjectDocList } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { captureLogs } from './helpers/log-capture.js';
import { cleanupTempDirs, insertRepo, tempDir, writeFiles } from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const JOB = 'project-context-index';

const config = (embeddingsEnabled: boolean) => ({
  ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
  embeddingsEnabled,
  repoIntelEnabled: false,
});

/** The OpenAI provider the real embedder delegates to; can be held or made to fail. */
class ControlledLLM extends MockLLMProvider {
  gate: Promise<void> = Promise.resolve();
  failWith: string | null = null;

  hold(): () => void {
    let release!: () => void;
    this.gate = new Promise<void>((r) => (release = r));
    return release;
  }

  override async embed(texts: string[]): Promise<number[][]> {
    const res = await super.embed(texts);
    await this.gate;
    if (this.failWith) throw new Error(this.failWith);
    return res;
  }

  get embedCalls(): number {
    return this.calls.filter((c) => c.method === 'embed').length;
  }
}

d('project context index (Testcontainers pg)', () => {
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
    await cleanupTempDirs();
  });

  async function setup(opts: { embeddings?: boolean; logLevel?: string } = {}) {
    const llm = new ControlledLLM('openai');
    const cfg = config(opts.embeddings ?? true);
    const app = await buildApp({
      config: opts.logLevel ? { ...cfg, logLevel: opts.logLevel } : cfg,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), llm: { openai: llm } },
    });
    const root = await tempDir();
    await writeFiles(root, { 'specs/a.md': '# A\nSENTINEL-DOC one', 'docs/b.md': '# B\ntwo' });
    const repo = await insertRepo(pg.handle.db, workspaceId, root);
    return { app, llm, root, repoId: repo.id };
  }
  type Ctx = Awaited<ReturnType<typeof setup>>;

  const refresh = (c: Ctx) => c.app.inject({ method: 'POST', url: `/repos/${c.repoId}/context-docs/refresh` });
  const list = async (c: Ctx) =>
    (await c.app.inject({ method: 'GET', url: `/repos/${c.repoId}/context-docs` })).json() as ProjectDocList;
  const chunks = (c: Ctx) => pg.handle.db.select().from(t.codeChunks).where(eq(t.codeChunks.repoId, c.repoId));
  const jobsFor = async (repoId: string) =>
    (await pg.handle.db.select().from(t.jobs).where(and(eq(t.jobs.kind, JOB)))).filter(
      (j) => (j.payload as { repoId: string }).repoId === repoId,
    );

  it('AC-14: refresh answers 202 running before indexing finishes, then idle with counts (B-1)', async () => {
    const c = await setup();
    const release = c.llm.hold();

    const res = await refresh(c);

    expect(res.statusCode).toBe(202);
    expect((res.json() as ProjectDocList).index.state).toBe('running');
    release();
    await c.app.container.jobs.onIdle();
    const { index } = await list(c);
    expect(index).toMatchObject({ state: 'idle', indexed_files: 2, chunks: 2, error: null });
    expect(index.indexed_at).not.toBeNull();
    expect((await chunks(c)).map((x) => [x.path, x.source]).sort()).toEqual([
      ['docs/b.md', 'docs'],
      ['specs/a.md', 'spec'],
    ]);
    await c.app.close();
  });

  it('NFR-6: a refresh while indexing runs returns the running status and starts no second job', async () => {
    const c = await setup();
    const release = c.llm.hold();
    await refresh(c);

    const second = await refresh(c);

    expect(second.statusCode).toBe(202);
    expect((second.json() as ProjectDocList).index.state).toBe('running');
    expect(await jobsFor(c.repoId)).toHaveLength(1);
    release();
    await c.app.container.jobs.onIdle();
    await c.app.close();
  });

  it('AC-15: a failing embedder ends as failed with the cause, documents still listed', async () => {
    const c = await setup();
    c.llm.failWith = 'embedding quota exceeded';

    await refresh(c);
    await c.app.container.jobs.onIdle();

    const body = await list(c);
    expect(body.index).toMatchObject({ state: 'failed', error: 'embedding quota exceeded' });
    expect(body.docs).toHaveLength(2);
    await c.app.close();
  });

  it('NFR-4: with embeddings disabled it makes zero embedding calls and stores chunks without vectors', async () => {
    const c = await setup({ embeddings: false });

    await refresh(c);
    await c.app.container.jobs.onIdle();

    expect(c.llm.embedCalls).toBe(0);
    expect((await list(c)).index.state).toBe('idle');
    const rows = await chunks(c);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.embedding === null)).toBe(true);
    await c.app.close();
  });

  it('NFR-9: a second indexing without changes embeds nothing; a changed document is embedded again', async () => {
    const c = await setup();
    await refresh(c);
    await c.app.container.jobs.onIdle();
    const first = c.llm.embedCalls;

    await refresh(c);
    await c.app.container.jobs.onIdle();
    expect(c.llm.embedCalls).toBe(first);

    await writeFiles(c.root, { 'docs/b.md': '# B\nchanged' });
    await refresh(c);
    await c.app.container.jobs.onIdle();
    expect(c.llm.embedCalls).toBe(first + 1);
    await c.app.close();
  });

  it('AC-14: saving a document re-indexes it in the background', async () => {
    const c = await setup();
    const doc = (
      await c.app.inject({ method: 'GET', url: `/repos/${c.repoId}/context-docs/content?path=docs/b.md` })
    ).json();

    await c.app.inject({
      method: 'PUT',
      url: `/repos/${c.repoId}/context-docs/content`,
      payload: { path: 'docs/b.md', content: 'saved in studio', base_version: doc.version },
    });
    await c.app.container.jobs.onIdle();

    expect((await chunks(c)).filter((x) => x.path === 'docs/b.md').map((x) => x.content)).toEqual([
      'saved in studio',
    ]);
    await c.app.close();
  });

  it('NFR-10: indexing leaves existing code chunks untouched', async () => {
    const c = await setup();
    await pg.handle.db
      .insert(t.codeChunks)
      .values({ workspaceId, repoId: c.repoId, path: 'specs/a.md', content: 'code row', source: 'code' });

    await refresh(c);
    await c.app.container.jobs.onIdle();

    expect((await chunks(c)).filter((x) => x.source === 'code').map((x) => x.content)).toEqual(['code row']);
    await c.app.close();
  });

  it('NFR-2: a run left running by a restart is failed "interrupted by restart" on boot', async () => {
    const repo = await insertRepo(pg.handle.db, workspaceId, await tempDir());
    await pg.handle.db.insert(t.projectContextIndex).values({ repoId: repo.id, workspaceId, state: 'running' });

    const c = await setup();

    const [row] = await pg.handle.db
      .select()
      .from(t.projectContextIndex)
      .where(eq(t.projectContextIndex.repoId, repo.id));
    expect(row).toMatchObject({ state: 'failed', error: 'interrupted by restart' });
    await c.app.close();
  });

  it('NFR-8: indexing logs repo id and counts, never document text', async () => {
    const c = await setup({ logLevel: 'info' });
    const logs = captureLogs(c.app);

    await refresh(c);
    await c.app.container.jobs.onIdle();

    expect(logs.text()).toContain('project doc index finished');
    expect(logs.text()).toContain(c.repoId);
    expect(logs.text()).toContain('durationMs');
    expect(logs.text()).not.toContain('SENTINEL-DOC');
    await c.app.close();
  });

  it('AC-14: repo refresh enqueues the doc index only through the clone job (B-5)', async () => {
    const held = await setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    held.app.container.jobs.register('clone', () => gate);

    await held.app.inject({ method: 'POST', url: `/repos/${held.repoId}/refresh` });
    expect(await jobsFor(held.repoId)).toHaveLength(0);
    release();
    await held.app.container.jobs.onIdle();
    await held.app.close();

    const c = await setup();
    await c.app.inject({ method: 'POST', url: `/repos/${c.repoId}/refresh` });
    await c.app.container.jobs.onIdle();
    expect(await jobsFor(c.repoId)).toHaveLength(1);
    await c.app.close();
  });
});
