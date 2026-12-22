/**
 * Onboarding facts collected from a real working copy and a real index
 * (SPEC-06 AC-1, AC-5, AC-11, AC-12, NFR-1, NFR-9).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { realpath } from 'node:fs/promises';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { cleanupTempDirs, insertRepo, tempDir, writeFiles } from './helpers/project-context.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { DepCruiseGraph, type DepGraph } from '../src/adapters/depgraph/index.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = (repoIntelEnabled = true) => ({
  ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
  embeddingsEnabled: false,
  repoIntelEnabled,
  logLevel: 'silent' as const,
});

const FIXTURE = {
  'package.json': JSON.stringify({
    name: 'svc',
    packageManager: 'pnpm@9.0.0',
    main: 'src/server.ts',
    scripts: { dev: 'tsx src/server.ts', build: 'tsc', test: 'vitest' },
    dependencies: { fastify: '^5' },
  }),
  Makefile: 'seed:\n\techo seed\n',
  'README.md': '# svc\n',
  'src/server.ts': [
    "import { helper } from './util';",
    "app.get('/health', helper);",
    "app.post('/items', helper);",
    '',
  ].join('\n'),
  'src/util.ts': '// TODO: cache this\nexport const helper = () => 1;\n',
  'test/util.test.ts': "import { helper } from '../src/util';\nhelper();\n",
  'node_modules/dep/index.js': '// TODO: not ours\n',
};

d('onboarding facts (Testcontainers pg)', () => {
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

  async function setup(
    files: Record<string, string>,
    opts: { repoIntelEnabled?: boolean; depgraph?: DepGraph } = {},
  ) {
    const app = await buildApp({
      config: config(opts.repoIntelEnabled ?? true),
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient({ head: 'head-1' }),
        ...(opts.depgraph ? { depgraph: opts.depgraph } : {}),
      },
    });
    // The real path: the import graph does not follow macOS's /var symlink.
    const clone = await realpath(await tempDir());
    await writeFiles(clone, files);
    const repo = await insertRepo(pg.handle.db, workspaceId, clone);
    const intel = app.container.repoIntel;
    return {
      intel,
      repoId: repo.id,
      index: () => intel.indexRepo(repo.id),
      collect: (maxWaitMs = 30_000) => intel.getOnboardingFacts(repo.id, { maxWaitMs }),
    };
  }

  it('SPEC-06 AC-1: returns stack, structure, routes, scripts and Make targets, with or without an index', async () => {
    const s = await setup(FIXTURE);
    const before = (await s.collect())!;
    await s.index();
    const after = (await s.collect())!;

    for (const facts of [before, after]) {
      expect(facts.stack).toEqual({
        languages: ['TypeScript'],
        frameworks: ['Fastify'],
        packageManagers: ['pnpm'],
      });
      expect(facts.structure).toEqual([
        { path: 'src', sourceFiles: 2 },
        { path: 'test', sourceFiles: 1 },
      ]);
      expect(facts.routes).toEqual([
        { file: 'src/server.ts', route: 'GET /health' },
        { file: 'src/server.ts', route: 'POST /items' },
      ]);
      expect(facts.scripts.map((x) => [x.source, x.name])).toEqual([
        ['package.json', 'dev'],
        ['package.json', 'build'],
        ['package.json', 'test'],
        ['make', 'seed'],
      ]);
      expect(facts.todos).toEqual({
        items: [{ path: 'src/util.ts', line: 1, text: '// TODO: cache this' }],
        total: 1,
      });
    }
  });

  it('SPEC-06 AC-11: the index part is unusable before indexing and usable afterwards', async () => {
    const s = await setup(FIXTURE);
    const before = (await s.collect())!;
    expect(before.index).toMatchObject({ usable: false, filesIndexed: 0, filesTotal: 3 });
    expect(before.rankedFiles).toEqual([]);
    expect(before.commitSha).toBe('head-1');

    await s.index();
    const after = (await s.collect())!;
    expect(after.index).toMatchObject({ usable: true, partial: false, filesIndexed: 3 });
    expect(after.rankedFiles.map((f) => f.path)).toEqual(['src/server.ts', 'src/util.ts']);
    expect(after.rankedFiles[1]).toMatchObject({ importers: 2, importedByTest: true });
  });

  it('SPEC-06 AC-11: with repo-intel switched off the index is unusable and the file facts remain', async () => {
    const on = await setup(FIXTURE);
    await on.index();
    const off = await setup(FIXTURE, { repoIntelEnabled: false });
    const facts = (await off.intel.getOnboardingFacts(on.repoId, { maxWaitMs: 1000 }))!;

    expect(facts.index.usable).toBe(false);
    expect(facts.routes).toHaveLength(2);
  });

  it('SPEC-06 AC-12: a repo with 5 TypeScript and 20 Python files is partial at 5 of 25', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 5; i++) files[`src/m${i}.ts`] = `export const v${i} = ${i};\n`;
    for (let i = 0; i < 20; i++) files[`py/m${i}.py`] = `v = ${i}\n`;
    const s = await setup(files);
    await s.index();

    expect((await s.collect())!.index).toMatchObject({
      usable: true,
      filesIndexed: 5,
      filesTotal: 25,
      partial: true,
    });
  });

  it('SPEC-06 AC-12: a repo without a usable index reports 0 of M', async () => {
    const s = await setup({ 'a.go': 'package main\n', 'b.go': 'package main\n' });
    await s.index();

    expect((await s.collect())!.index).toMatchObject({
      usable: false,
      filesIndexed: 0,
      filesTotal: 2,
      hasTsJsFiles: false,
    });
  });

  it('SPEC-06 NFR-9: two collections of the same commit and index are byte-identical', async () => {
    const s = await setup(FIXTURE);
    await s.index();

    expect(JSON.stringify(await s.collect())).toBe(JSON.stringify(await s.collect()));
  });

  it('SPEC-06 NFR-3: collection waits for a running re-index, or gives up with an unusable index', async () => {
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const running = new Promise<void>((resolve) => (entered = resolve));
    const real = new DepCruiseGraph();
    let hold = false;
    const s = await setup(FIXTURE, {
      depgraph: {
        buildEdges: async (root, files) => {
          if (hold) {
            entered();
            await gate;
          }
          return real.buildEdges(root, files);
        },
      },
    });
    await s.index();
    hold = true;
    const reindex = s.index();
    await running;

    const gaveUp = (await s.collect(50))!;
    expect(gaveUp.index.usable).toBe(false);
    expect(gaveUp.routes).toHaveLength(2);

    const waiting = s.collect();
    release();
    await reindex;
    expect((await waiting)!.index).toMatchObject({ usable: true, filesIndexed: 3 });
  });

  it('SPEC-06 AC-12: 5,001 TypeScript files give 5,000 of 5,001, collected within 10 s (NFR-1)', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i <= 5000; i++) {
      files[`src/f${String(i).padStart(4, '0')}.ts`] = `export const v${i} = ${i};\n`;
    }
    const s = await setup(files);
    await s.index();

    const started = performance.now();
    const facts = (await s.collect())!;
    const elapsed = performance.now() - started;

    expect(facts.index).toMatchObject({
      usable: true,
      filesIndexed: 5000,
      filesTotal: 5001,
      partial: true,
    });
    expect(elapsed).toBeLessThan(10_000);
  }, 300_000);
});
