import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { ProjectDoc, ProjectDocContent, ProjectDocList } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { captureLogs } from './helpers/log-capture.js';
import {
  cleanupTempDirs,
  clonedRepo,
  commitAll,
  git,
  insertRepo,
  tempDir,
  writeFiles,
} from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { FsDocFileSource } from '../src/adapters/doc-files/index.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import type { ContainerOverrides } from '../src/platform/container.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => ({
  ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
  embeddingsEnabled: false,
  repoIntelEnabled: false,
});

d('project context catalog (Testcontainers pg)', () => {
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

  const makeApp = (overrides: ContainerOverrides = {}, logLevel?: string) =>
    buildApp({
      config: logLevel ? { ...config(), logLevel } : config(),
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), ...overrides },
    });
  type App = Awaited<ReturnType<typeof makeApp>>;

  async function repoWith(files: Record<string, string | Buffer>) {
    const root = await tempDir();
    await writeFiles(root, files);
    const repo = await insertRepo(pg.handle.db, workspaceId, root);
    return { root, id: repo.id };
  }

  const listUrl = (id: string) => `/repos/${id}/context-docs`;
  const contentUrl = (id: string, path: string) =>
    `/repos/${id}/context-docs/content?path=${encodeURIComponent(path)}`;

  const list = async (app: App, id: string) =>
    (await app.inject({ method: 'GET', url: listUrl(id) })).json() as ProjectDocList;
  const read = async (app: App, id: string, path: string) =>
    (await app.inject({ method: 'GET', url: contentUrl(id, path) })).json() as ProjectDocContent;
  const save = (app: App, id: string, path: string, content: string, base: string) =>
    app.inject({
      method: 'PUT',
      url: `/repos/${id}/context-docs/content`,
      payload: { path, content, base_version: base },
    });
  const create = (app: App, id: string, path: string, content: string) =>
    app.inject({ method: 'POST', url: listUrl(id), payload: { path, content } });
  const docOf = (l: ProjectDocList, path: string): ProjectDoc | undefined =>
    l.docs.find((x) => x.path === path);

  it('AC-1: lists only the matching documents sorted by path, with folders, budget and index status', async () => {
    const app = await makeApp();
    const repo = await repoWith({
      'specs/a.md': 'alpha rules',
      'docs/b.md': 'beta',
      'pkg/insights/c.md': 'gamma',
      'README.md': 'not a doc',
      'src/x.ts': 'code',
    });

    const res = await app.inject({ method: 'GET', url: listUrl(repo.id) });

    expect(res.statusCode).toBe(200);
    const body = res.json() as ProjectDocList;
    expect(body.docs.map((x) => [x.path, x.type, x.origin])).toEqual([
      ['docs/b.md', 'docs', 'repo'],
      ['pkg/insights/c.md', 'insights', 'repo'],
      ['specs/a.md', 'specs', 'repo'],
    ]);
    expect(body.folders).toEqual(['docs', 'pkg/insights', 'specs']);
    expect(body).toMatchObject({ budget_tokens: 16_000, truncated: false, branch: 'main' });
    expect(body.index.state).toBe('idle');
    await app.close();
  });

  it('AC-2: size is the byte length and tokens equal the tokenizer count', async () => {
    const app = await makeApp();
    const text = 'Public endpoints must be rate limited. Ünicode too.';
    const repo = await repoWith({ 'specs/a.md': text });

    const doc = docOf(await list(app, repo.id), 'specs/a.md')!;

    expect(doc.size_bytes).toBe(Buffer.byteLength(text));
    expect(doc.tokens).toBe(new TiktokenTokenizer().count(text));
    await app.close();
  });

  it('AC-4: the content endpoint returns the full text and its version', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': '# Title\nbody\n' });

    const res = await app.inject({ method: 'GET', url: contentUrl(repo.id, 'specs/a.md') });

    expect(res.statusCode).toBe(200);
    expect(res.json().content).toBe('# Title\nbody\n');
    expect(res.json().version).toBe(docOf(await list(app, repo.id), 'specs/a.md')!.version);
    await app.close();
  });

  it('AC-5: used_by_agents counts direct and enabled-skill attachments only', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/used.md': 'x' });
    const agent = async (name: string) =>
      (
        await app.inject({
          method: 'POST',
          url: '/agents',
          payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
        })
      ).json().id as string;
    const skill = async (name: string, enabled: boolean) => {
      const id = (
        await app.inject({
          method: 'POST',
          url: '/skills',
          payload: { name, description: 'Flag when x', type: 'custom', body: 'b', enabled },
        })
      ).json().id as string;
      await app.inject({ method: 'PUT', url: `/skills/${id}/context-docs`, payload: { paths: ['specs/used.md'] } });
      return id;
    };
    const link = (agentId: string, skillId: string, enabled: boolean) =>
      app.inject({
        method: 'POST',
        url: `/agents/${agentId}/skills`,
        payload: { links: [{ skill_id: skillId, enabled }] },
      });
    const on = await skill('used-on', true);
    const off = await skill('used-off', false);
    const direct = await agent('used-direct');
    await app.inject({ method: 'PUT', url: `/agents/${direct}/context-docs`, payload: { paths: ['specs/used.md'] } });
    await link(await agent('used-via-skill'), on, true);
    await link(await agent('used-disabled-skill'), off, true);
    await link(await agent('used-disabled-link'), on, false);

    expect(docOf(await list(app, repo.id), 'specs/used.md')!.used_by_agents).toBe(2);
    await app.close();
  });

  it('AC-6: traversal, .git and escaping-symlink paths are 422 invalid_doc_path and write nothing', async () => {
    const app = await makeApp();
    const outside = await tempDir();
    await writeFiles(outside, { 'secret.md': 'secret' });
    const repo = await repoWith({ 'specs/a.md': 'a', '.git/config': '[core]' });
    await symlink(join(outside, 'secret.md'), join(repo.root, 'specs/escape.md'));

    for (const path of ['../../etc/passwd', '.git/config', 'specs/escape.md']) {
      for (const res of [
        await app.inject({ method: 'GET', url: contentUrl(repo.id, path) }),
        await save(app, repo.id, path, 'new', 'v'),
        await create(app, repo.id, path, 'new'),
      ]) {
        expect(res.statusCode, path).toBe(422);
        expect(res.json().error.code, path).toBe('invalid_doc_path');
      }
    }
    const folder = await app.inject({
      method: 'POST',
      url: `/repos/${repo.id}/context-folders`,
      payload: { path: 'src/new' },
    });
    expect(folder.json().error.code).toBe('invalid_doc_path');
    expect(await pg.handle.db.select().from(t.projectDocsStudio).where(eq(t.projectDocsStudio.repoId, repo.id))).toEqual([]);
    await app.close();
  });

  it('AC-7: a saved text is what list and content return afterwards', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': 'old' });
    const before = await read(app, repo.id, 'specs/a.md');

    const res = await save(app, repo.id, 'specs/a.md', 'new and longer', before.version);

    expect(res.statusCode).toBe(200);
    expect((await read(app, repo.id, 'specs/a.md')).content).toBe('new and longer');
    expect(docOf(await list(app, repo.id), 'specs/a.md')).toMatchObject({ origin: 'studio', size_bytes: 14 });
    await app.close();
  });

  it('AC-8: a second save from the same base version is 409 doc_conflict and keeps the current text', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': 'old' });
    const base = (await read(app, repo.id, 'specs/a.md')).version;

    expect((await save(app, repo.id, 'specs/a.md', 'first', base)).statusCode).toBe(200);
    const second = await save(app, repo.id, 'specs/a.md', 'second', base);

    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('doc_conflict');
    expect((await read(app, repo.id, 'specs/a.md')).content).toBe('first');
    await app.close();
  });

  it('NFR-6: a repeated identical save keeps the same text and version', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': 'old' });
    const base = (await read(app, repo.id, 'specs/a.md')).version;

    const first = (await save(app, repo.id, 'specs/a.md', 'same', base)).json() as ProjectDocContent;
    const again = await save(app, repo.id, 'specs/a.md', 'same', first.version);

    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ content: 'same', version: first.version });
    await app.close();
  });

  it('AC-9: a studio save survives a repo sync and leaves git status clean', async () => {
    const app = await makeApp();
    const { origin, clone } = await clonedRepo({ 'specs/a.md': 'upstream v1', 'src/x.ts': '1' });
    const repo = await insertRepo(pg.handle.db, workspaceId, clone);
    const base = (await read(app, repo.id, 'specs/a.md')).version;
    await save(app, repo.id, 'specs/a.md', 'studio text', base);

    await writeFiles(origin, { 'src/x.ts': '2' });
    commitAll(origin, 'code change');
    git(clone, 'fetch', 'origin', 'main');
    git(clone, 'reset', '--hard', 'origin/main');

    expect((await read(app, repo.id, 'specs/a.md')).content).toBe('studio text');
    expect(git(clone, 'status', '--porcelain')).toBe('');
    await app.close();
  });

  it('AC-16: upstream_changed turns true only once the repo file changes after the studio save', async () => {
    const app = await makeApp();
    const { origin, clone } = await clonedRepo({ 'specs/a.md': 'upstream v1' });
    const repo = await insertRepo(pg.handle.db, workspaceId, clone);
    const base = (await read(app, repo.id, 'specs/a.md')).version;
    await save(app, repo.id, 'specs/a.md', 'studio text', base);
    expect(docOf(await list(app, repo.id), 'specs/a.md')!.upstream_changed).toBe(false);

    await writeFiles(origin, { 'specs/a.md': 'upstream v2' });
    commitAll(origin, 'doc change');
    git(clone, 'fetch', 'origin', 'main');
    git(clone, 'reset', '--hard', 'origin/main');

    expect(docOf(await list(app, repo.id), 'specs/a.md')!.upstream_changed).toBe(true);
    expect((await read(app, repo.id, 'specs/a.md')).content).toBe('studio text');
    await app.close();
  });

  it('AC-10: creating a document returns 201 and lists it as a studio document', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': 'a' });

    const res = await create(app, repo.id, 'specs/new.md', 'brand new');

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ path: 'specs/new.md', content: 'brand new', origin: 'studio' });
    expect(docOf(await list(app, repo.id), 'specs/new.md')).toBeDefined();
    await app.close();
  });

  it('NFR-6: creating over an existing repo or studio document is 409 doc_exists, nothing overwritten', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': 'from repo' });
    await create(app, repo.id, 'specs/new.md', 'first');

    for (const [path, kept] of [
      ['specs/a.md', 'from repo'],
      ['specs/new.md', 'first'],
    ] as const) {
      const res = await create(app, repo.id, path, 'overwrite');
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('doc_exists');
      expect((await read(app, repo.id, path)).content).toBe(kept);
    }
    await app.close();
  });

  it('AC-11: PNG bytes as content are 422 invalid_doc_content and nothing is stored', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': 'a' });

    const res = await create(app, repo.id, 'specs/image.md', '\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\rIHDR');

    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('invalid_doc_content');
    expect(docOf(await list(app, repo.id), 'specs/image.md')).toBeUndefined();
    await app.close();
  });

  it('AC-12: a created folder is listed while it holds no document', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/a.md': 'a' });

    const res = await app.inject({
      method: 'POST',
      url: `/repos/${repo.id}/context-folders`,
      payload: { path: 'specs/empty' },
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ path: 'specs/empty' });
    expect((await list(app, repo.id)).folders).toContain('specs/empty');
    await app.close();
  });

  it('NFR-5: an oversize repo file is listed with its real size but its content and larger writes are doc_too_large', async () => {
    const app = await makeApp();
    const repo = await repoWith({ 'specs/big.md': 'a'.repeat(300 * 1024) });

    expect(docOf(await list(app, repo.id), 'specs/big.md')).toMatchObject({ size_bytes: 300 * 1024, tokens: 0 });
    for (const res of [
      await app.inject({ method: 'GET', url: contentUrl(repo.id, 'specs/big.md') }),
      await create(app, repo.id, 'specs/huge.md', 'a'.repeat(262_145)),
    ]) {
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('doc_too_large');
    }
    await app.close();
  });

  it('AC-13: coverage is the share of code references found outside the documents, null without any', async () => {
    const app = await makeApp();
    const repo = await repoWith({
      'specs/a.md': '`alphaFn` `betaFn` `gammaFn` `missingFn`',
      'specs/b.md': 'no code here, but missingFn is mentioned',
      'src/code.ts': 'alphaFn(); betaFn(); gammaFn();',
    });

    const body = await list(app, repo.id);

    expect(docOf(body, 'specs/a.md')!.coverage).toBe(75);
    expect(docOf(body, 'specs/b.md')!.coverage).toBeNull();
    await app.close();
  });

  it('NFR-2: a failing coverage search does not break list, content or save (B-2)', async () => {
    class BrokenSearch extends FsDocFileSource {
      override async findLiterals(): Promise<Set<string>> {
        throw new Error('rg failed');
      }
    }
    const app = await makeApp({ docFiles: new BrokenSearch(new MockGitClient()) });
    const repo = await repoWith({ 'specs/a.md': '`someRef`' });

    const listed = await app.inject({ method: 'GET', url: listUrl(repo.id) });
    const content = await app.inject({ method: 'GET', url: contentUrl(repo.id, 'specs/a.md') });
    const saved = await save(app, repo.id, 'specs/a.md', '`otherRef`', content.json().version);

    expect([listed.statusCode, content.statusCode, saved.statusCode]).toEqual([200, 200, 200]);
    await app.close();
  });

  it('NFR-3: every catalog endpoint answers 404 for a repo of another workspace', async () => {
    const app = await makeApp();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-catalog' }).returning();
    const root = await tempDir();
    await writeFiles(root, { 'specs/a.md': 'a' });
    const repo = await insertRepo(pg.handle.db, other!.id, root);

    for (const res of await everyEndpoint(app, repo.id)) {
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_found');
    }
    await app.close();
  });

  it('NFR-6: every catalog endpoint answers 409 repo_not_cloned without a working copy', async () => {
    const app = await makeApp();
    const gone = await insertRepo(pg.handle.db, workspaceId, null);

    for (const res of await everyEndpoint(app, gone.id)) {
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('repo_not_cloned');
    }
    await app.close();
  });

  async function everyEndpoint(app: App, id: string) {
    return [
      await app.inject({ method: 'GET', url: listUrl(id) }),
      await app.inject({ method: 'GET', url: contentUrl(id, 'specs/a.md') }),
      await save(app, id, 'specs/a.md', 'x', 'v'),
      await create(app, id, 'specs/b.md', 'x'),
      await app.inject({ method: 'POST', url: `/repos/${id}/context-folders`, payload: { path: 'specs/f' } }),
      await app.inject({ method: 'POST', url: `/repos/${id}/context-docs/refresh` }),
    ];
  }

  it('NFR-8: writes are logged with path and action, never with document text', async () => {
    const app = await makeApp({}, 'info');
    const logs = captureLogs(app);
    const repo = await repoWith({ 'specs/a.md': 'SENTINEL-REPO-TEXT' });
    const base = (await read(app, repo.id, 'specs/a.md')).version;

    await save(app, repo.id, 'specs/a.md', 'SENTINEL-SAVED-TEXT', base);
    await create(app, repo.id, 'specs/b.md', 'SENTINEL-CREATED-TEXT');
    await app.container.jobs.onIdle();

    expect(logs.text()).toContain('project doc saved');
    expect(logs.text()).toContain('project doc created');
    expect(logs.text()).toContain('specs/b.md');
    expect(logs.text()).not.toContain('SENTINEL');
    await app.close();
  });
});
