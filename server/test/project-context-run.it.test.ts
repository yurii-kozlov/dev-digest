import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { ProjectDocList, Review, RunTrace } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { captureLogs } from './helpers/log-capture.js';
import {
  cleanupTempDirs,
  clonedRepo,
  commitAll,
  git,
  insertPr,
  insertRepo,
  writeFiles,
} from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { resolveRunProjectContext } from '../src/modules/project-context/index.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => ({
  ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
  embeddingsEnabled: false,
  repoIntelEnabled: false,
});

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

d('project context in a review run (Testcontainers pg)', () => {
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

  let seq = 0;
  async function setup(files: Record<string, string>, opts: { logLevel?: string } = {}) {
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const app = await buildApp({
      config: opts.logLevel ? { ...config(), logLevel: opts.logLevel } : config(),
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), llm: { openai: llm } },
    });
    const { origin, clone } = await clonedRepo(files);
    const repo = await insertRepo(pg.handle.db, workspaceId, clone);
    const agentId = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: {
          name: `run-${seq++}`,
          provider: 'openai',
          model: 'gpt-4.1',
          system_prompt: 'review',
          repo_intel: false,
        },
      })
    ).json().id as string;
    return { app, llm, origin, clone, repoId: repo.id, agentId };
  }
  type Ctx = Awaited<ReturnType<typeof setup>>;

  const attach = (c: Ctx, paths: string[]) =>
    c.app.inject({ method: 'PUT', url: `/agents/${c.agentId}/context-docs`, payload: { paths } });

  /** Run a review on a PR (a fresh one by default) and return its saved trace and prompt. */
  async function run(c: Ctx, prId?: string) {
    const pr = prId ?? (await insertPr(pg.handle.db, workspaceId, c.repoId)).id;
    const done = (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr))).length;
    const res = await c.app.inject({ method: 'POST', url: `/pulls/${pr}/review`, payload: { agentId: c.agentId } });
    const runId = res.json().runs[0].run_id as string;
    const runs = await waitForPrRuns(pg.handle.db, pr, { expected: done + 1 });
    const trace = (await c.app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json() as RunTrace;
    const reviewCalls = c.llm.calls.filter(
      (x) => (x.req as { schemaName?: string } | null)?.schemaName === 'Review',
    );
    const messages = (reviewCalls.at(-1)!.req as { messages: { role: string; content: string }[] }).messages;
    return {
      prId: pr,
      status: runs.find((r) => r.id === runId)!.status,
      trace,
      system: messages.find((m) => m.role === 'system')!.content,
      user: messages.find((m) => m.role === 'user')!.content,
    };
  }

  it('AC-11: the prompt carries the attached document text, only as project context', async () => {
    const c = await setup({ 'specs/a.md': 'RULE: api must not import db' });
    await attach(c, ['specs/a.md']);

    const r = await run(c);

    expect(r.status).toBe('done');
    expect(r.user).toContain('## Project context');
    expect(r.user).toContain('RULE: api must not import db');
    expect(r.system).not.toContain('RULE: api must not import db');
    await c.app.close();
  });

  it("AC-11: the PR head's version of a document is not visible to the run", async () => {
    const c = await setup({ 'specs/a.md': 'DEFAULT-BRANCH-RULE' });
    git(c.clone, 'checkout', '-b', 'pr-head');
    await writeFiles(c.clone, { 'specs/a.md': 'PR-HEAD-RULE' });
    commitAll(c.clone, 'pr change');
    git(c.clone, 'checkout', 'main');
    await attach(c, ['specs/a.md']);

    const r = await run(c);

    expect(r.trace.prompt_assembly.specs).toContain('DEFAULT-BRANCH-RULE');
    expect(r.user).not.toContain('PR-HEAD-RULE');
    await c.app.close();
  });

  it('AC-9: a document edited after it was attached reaches the next run with its new text', async () => {
    const c = await setup({ 'specs/a.md': 'FIRST-TEXT' });
    await attach(c, ['specs/a.md']);
    expect((await run(c)).user).toContain('FIRST-TEXT');

    await writeFiles(c.clone, { 'specs/a.md': 'SECOND-TEXT' });
    const r = await run(c);

    expect(r.user).toContain('SECOND-TEXT');
    expect(r.user).not.toContain('FIRST-TEXT');
    await c.app.close();
  });

  it('AC-13: a document deleted after attach is recorded as missing and the run ends done', async () => {
    const c = await setup({ 'specs/a.md': 'kept', 'specs/gone.md': 'GONE-TEXT' });
    await attach(c, ['specs/gone.md', 'specs/a.md']);
    await rm(join(c.clone, 'specs/gone.md'));

    const r = await run(c);

    expect(r.status).toBe('done');
    expect(r.user).not.toContain('GONE-TEXT');
    expect(r.trace.prompt_assembly.specs_detail?.map((x) => [x.path, x.status])).toEqual([
      ['specs/gone.md', 'missing'],
      ['specs/a.md', 'included'],
    ]);
    await c.app.close();
  });

  it('AC-15: the trace lists included paths, per-document detail and tokens matching the catalog (AC-2)', async () => {
    const c = await setup({ 'specs/a.md': 'agent doc', 'docs/s.md': 'skill doc' });
    const skillId = (
      await c.app.inject({
        method: 'POST',
        url: '/skills',
        payload: { name: 'run-skill', description: 'Flag when x', type: 'custom', body: 'b', enabled: true },
      })
    ).json().id as string;
    await c.app.inject({ method: 'PUT', url: `/skills/${skillId}/context-docs`, payload: { paths: ['docs/s.md'] } });
    await c.app.inject({
      method: 'POST',
      url: `/agents/${c.agentId}/skills`,
      payload: { links: [{ skill_id: skillId, enabled: true }] },
    });
    await attach(c, ['specs/a.md']);
    const listed = (
      await c.app.inject({ method: 'GET', url: `/repos/${c.repoId}/context-docs` })
    ).json() as ProjectDocList;
    const tokens = (path: string) => listed.docs.find((x) => x.path === path)!.tokens;

    const r = await run(c);

    expect(r.trace.specs_read).toEqual(['specs/a.md', 'docs/s.md']);
    expect(r.trace.prompt_assembly.specs_detail).toEqual([
      { path: 'specs/a.md', type: 'specs', origin: 'agent', skill_name: null, tokens: tokens('specs/a.md'), status: 'included' },
      { path: 'docs/s.md', type: 'docs', origin: 'skill', skill_name: 'run-skill', tokens: tokens('docs/s.md'), status: 'included' },
    ]);
    expect(r.trace.prompt_assembly.specs_tokens).toBeGreaterThan(0);
    await c.app.close();
  });

  it('NFR-3: project context adds no LLM call', async () => {
    const c = await setup({ 'specs/a.md': 'rule' });
    await run(c);
    const without = c.llm.calls.length;

    await attach(c, ['specs/a.md']);
    await run(c);

    expect(c.llm.calls.length).toBe(without * 2);
    await c.app.close();
  });

  it('NFR-9: an agent without documents gets the same prompt as before and empty trace fields', async () => {
    const c = await setup({ 'specs/a.md': 'rule' });
    const before = await run(c);
    await attach(c, ['specs/a.md']);
    await run(c, before.prId);
    await attach(c, []);

    const after = await run(c, before.prId);

    expect([after.system, after.user]).toEqual([before.system, before.user]);
    expect(after.user).not.toContain('## Project context');
    expect(after.trace.specs_read).toEqual([]);
    expect(after.trace.prompt_assembly.specs_detail ?? null).toBeNull();
    expect(after.trace.prompt_assembly.specs_tokens ?? null).toBeNull();
    await c.app.close();
  });

  it('NFR-7: the run log has one project-context line with counts and skipped paths, and no log holds text (NFR-6)', async () => {
    const c = await setup({ 'specs/a.md': 'SENTINEL-DOC-TEXT' }, { logLevel: 'info' });
    const logs = captureLogs(c.app);
    await attach(c, ['specs/a.md', 'specs/gone.md']);

    const r = await run(c);

    const lines = r.trace.log.filter((l) => l.msg.startsWith('project context:'));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.msg).toContain('1 doc(s) included');
    expect(lines[0]!.msg).toContain('specs/gone.md:missing');
    expect(JSON.stringify(r.trace.log)).not.toContain('SENTINEL-DOC-TEXT');
    expect(logs.text()).not.toContain('SENTINEL-DOC-TEXT');
    await c.app.close();
  });

  it('AC-11: a studio-saved document is included when the repo has no working copy (B-6)', async () => {
    const c = await setup({ 'specs/a.md': 'repo doc' });
    await c.app.inject({
      method: 'POST',
      url: `/repos/${c.repoId}/context-docs`,
      payload: { path: 'specs/studio.md', content: 'STUDIO-ONLY-RULE' },
    });
    await c.app.container.jobs.onIdle();
    await attach(c, ['specs/studio.md', 'specs/a.md']);
    await pg.handle.db.update(t.repos).set({ clonePath: null }).where(eq(t.repos.id, c.repoId));

    const r = await run(c);

    expect(r.status).toBe('done');
    expect(r.user).toContain('STUDIO-ONLY-RULE');
    expect(r.trace.prompt_assembly.specs_detail?.map((x) => x.status)).toEqual(['included', 'missing']);
    await c.app.close();
  });

  it('NFR-2: resolving 20 effective documents of 64 KB takes under 300 ms', async () => {
    const paths = Array.from({ length: 20 }, (_, i) => `specs/big-${i}.md`);
    const text = 'The api module must not import the db module directly.\n'.repeat(1170);
    const c = await setup(Object.fromEntries(paths.map((p) => [p, text])));
    await attach(c, paths);
    // Load the tokenizer outside the measured window.
    c.app.container.tokenizer.count('warm up');

    // Nothing is cached between calls. The fastest of five measures the code, not
    // a cold first call or a busy CI runner; a real slowdown raises all five.
    let fastest = Infinity;
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      const res = await resolveRunProjectContext(c.app.container, {
        workspaceId,
        repoId: c.repoId,
        agentId: c.agentId,
        skills: [],
      });
      fastest = Math.min(fastest, performance.now() - started);
      expect(res.detail).toHaveLength(20);
    }

    expect(fastest).toBeLessThan(300);
    await c.app.close();
  });
});
