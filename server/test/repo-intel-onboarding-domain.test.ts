/** Reading-path order and critical paths: SPEC-06 AC-2, AC-3, NFR-9. */
import { describe, it, expect } from 'vitest';
import {
  detectStack,
  orderRankedFiles,
  selectCriticalPaths,
  type RankedFilesInput,
} from '../src/modules/repo-intel/domain/onboarding-facts.js';
import { node, pkg } from './helpers/onboarding.js';

const order = (input: Partial<RankedFilesInput>) =>
  orderRankedFiles({ ranked: [], edges: [], packages: [], routes: [], ...input });

describe('reading path order', () => {
  it('SPEC-06 AC-2: puts an entry point before a higher-ranked helper and breaks equal ranks by path', () => {
    const files = order({
      ranked: [
        { path: 'src/util.ts', rank: 0.9 },
        { path: 'src/b.ts', rank: 0.2 },
        { path: 'src/a.ts', rank: 0.2 },
        { path: 'src/server.ts', rank: 0.01 },
        { path: 'src/server.test.ts', rank: 0.99 },
      ],
      packages: [pkg({ node: node({ main: './src/server.ts' }) })],
    });
    expect(files.map((f) => f.path)).toEqual([
      'src/server.ts',
      'src/util.ts',
      'src/a.ts',
      'src/b.ts',
    ]);
  });

  it('SPEC-06 AC-2: takes entry points from main, bin and the start and dev scripts of nested packages', () => {
    const files = order({
      ranked: [
        { path: 'api/src/main.ts', rank: 0.1 },
        { path: 'api/bin/cli.js', rank: 0.1 },
        { path: 'api/src/dev.ts', rank: 0.1 },
        { path: 'api/src/start.ts', rank: 0.1 },
        { path: 'api/src/seed.ts', rank: 0.5 },
      ],
      packages: [
        pkg({
          folder: 'api',
          node: node({
            main: 'src/main.ts',
            bin: ['./bin/cli.js'],
            scripts: {
              dev: 'tsx watch src/dev.ts',
              start: 'node --enable-source-maps src/start.ts',
              seed: 'tsx src/seed.ts',
            },
          }),
        }),
      ],
    });
    expect(files.filter((f) => f.entryPoint).map((f) => f.path)).toEqual([
      'api/bin/cli.js',
      'api/src/dev.ts',
      'api/src/main.ts',
      'api/src/start.ts',
    ]);
    expect(files.at(-1)!.path).toBe('api/src/seed.ts');
  });

  it('SPEC-06 AC-2: falls back to rank order when the manifest names only a build output', () => {
    const files = order({
      ranked: [
        { path: 'src/a.ts', rank: 0.1 },
        { path: 'src/b.ts', rank: 0.7 },
      ],
      packages: [pkg({ node: node({ main: 'dist/index.js' }) })],
    });
    expect(files.map((f) => [f.path, f.entryPoint])).toEqual([
      ['src/b.ts', false],
      ['src/a.ts', false],
    ]);
  });

  it('SPEC-06 AC-2: leaves out tests (a root test folder too), declarations, configs and migrations', () => {
    const out = [
      'test/setup.ts',
      'tests/x.ts',
      'src/__tests__/y.ts',
      'src/a.spec.tsx',
      'src/types.d.ts',
      'vite.config.ts',
      'eslint.config.mjs',
      '.eslintrc.cjs',
      'src/db/migrations/001.ts',
    ];
    const files = order({
      ranked: [...out, 'src/latest.ts', 'src/config.ts'].map((path) => ({ path, rank: 0.5 })),
    });
    expect(files.map((f) => f.path)).toEqual(['src/config.ts', 'src/latest.ts']);
  });

  it('SPEC-06 NFR-9: shuffled input gives the same result', () => {
    const input: RankedFilesInput = {
      ranked: [
        { path: 'a.ts', rank: 0.3 },
        { path: 'b.ts', rank: 0.3 },
        { path: 'c.ts', rank: 0.4 },
      ],
      edges: [
        { fromFile: 'a.ts', toFile: 'c.ts' },
        { fromFile: 'b.ts', toFile: 'c.ts' },
      ],
      packages: [],
      routes: [
        { file: 'a.ts', route: 'POST /b' },
        { file: 'a.ts', route: 'GET /a' },
      ],
    };
    const shuffled: RankedFilesInput = {
      ranked: [...input.ranked].reverse(),
      edges: [...input.edges].reverse(),
      packages: [],
      routes: [...input.routes].reverse(),
    };
    expect(JSON.stringify(orderRankedFiles(shuffled))).toBe(JSON.stringify(orderRankedFiles(input)));
  });
});

describe('critical paths', () => {
  it('SPEC-06 AC-3: lists the entry point first, then by rank, each with its computed reason', () => {
    const files = order({
      ranked: [
        { path: 'src/server.ts', rank: 0.05 },
        { path: 'src/db.ts', rank: 0.8 },
        { path: 'src/routes.ts', rank: 0.3 },
        { path: 'src/orphan.ts', rank: 0.9 },
        { path: 'src/log.ts', rank: 0.2 },
        { path: 'test/db.test.ts', rank: 0.1 },
      ],
      edges: [
        { fromFile: 'src/server.ts', toFile: 'src/db.ts' },
        { fromFile: 'src/routes.ts', toFile: 'src/db.ts' },
        { fromFile: 'src/server.ts', toFile: 'src/log.ts' },
      ],
      routes: [
        { file: 'src/routes.ts', route: 'GET /a' },
        { file: 'src/routes.ts', route: 'POST /a' },
      ],
      packages: [pkg({ node: node({ main: 'src/server.ts' }) })],
    });
    expect(selectCriticalPaths(files)).toEqual([
      { path: 'src/server.ts', reason: 'entry point' },
      { path: 'src/db.ts', reason: 'imported by 2 files' },
      { path: 'src/routes.ts', reason: '2 HTTP routes' },
      { path: 'src/log.ts', reason: 'imported by 1 file' },
    ]);
  });
});

describe('stack of a workspace', () => {
  it('SPEC-06 AC-1: B-2: does not list npm for a nested package that inherits pnpm', () => {
    const stack = detectStack(
      [],
      [
        pkg({ files: ['package.json', 'pnpm-lock.yaml'], node: node() }),
        pkg({ folder: 'server', files: ['package.json'], node: node() }),
      ],
    );
    expect(stack.packageManagers).toEqual(['pnpm']);
  });
});
