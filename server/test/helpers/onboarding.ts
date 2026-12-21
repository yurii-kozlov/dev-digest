import type { ModelAnswer } from '../../src/modules/onboarding/domain/merge.js';
import type {
  OnboardingFacts,
  OnboardingPackage,
  OnboardingRankedFile,
} from '../../src/modules/repo-intel/types.js';

/** Builders for onboarding facts and model answers. Data only, no behaviour. */

export function pkg(over: Partial<OnboardingPackage> = {}): OnboardingPackage {
  return {
    folder: '',
    files: [],
    node: null,
    python: null,
    goMains: [],
    makeTargets: [],
    composeServices: null,
    envNames: null,
    ...over,
  };
}

export function node(
  over: Partial<NonNullable<OnboardingPackage['node']>> = {},
): NonNullable<OnboardingPackage['node']> {
  return {
    name: null,
    main: null,
    bin: [],
    packageManager: null,
    scripts: {},
    dependencies: [],
    devDependencies: [],
    ...over,
  };
}

export function ranked(path: string, over: Partial<OnboardingRankedFile> = {}): OnboardingRankedFile {
  return {
    path,
    rank: 0.1,
    importers: 0,
    importedByTest: false,
    routes: [],
    entryPoint: false,
    signatures: [],
    ...over,
  };
}

export function facts(over: Partial<OnboardingFacts> = {}): OnboardingFacts {
  return {
    commitSha: 'sha-1',
    index: { usable: true, filesIndexed: 2, filesTotal: 2, partial: false, hasTsJsFiles: true },
    stack: { languages: ['TypeScript'], frameworks: ['Fastify'], packageManagers: ['pnpm'] },
    structure: [{ path: 'src', sourceFiles: 2 }],
    routes: [{ file: 'src/server.ts', route: 'GET /health' }],
    scripts: [{ folder: '', source: 'package.json', name: 'dev', command: 'tsx src/server.ts' }],
    packages: [
      pkg({
        files: ['package.json', 'pnpm-lock.yaml'],
        node: node({ scripts: { dev: 'tsx src/server.ts' } }),
      }),
    ],
    rankedFiles: [
      ranked('src/server.ts', { entryPoint: true, rank: 0.2 }),
      ranked('src/util.ts', { importers: 1, rank: 0.8 }),
    ],
    criticalPaths: [
      { path: 'src/server.ts', reason: 'entry point' },
      { path: 'src/util.ts', reason: 'imported by 1 file' },
    ],
    todos: { items: [{ path: 'src/util.ts', line: 3, text: '// TODO: cache this' }], total: 1 },
    readme: 'A small service.',
    ...over,
  };
}

export function answer(over: Partial<ModelAnswer> = {}): ModelAnswer {
  const section = (body: string) => ({ body, notes: [] });
  return {
    architecture: { body: 'It is a small HTTP service.', links: [], diagram: null },
    critical_paths: section('Start with these.'),
    run_locally: section('The server starts on a local port.'),
    reading_path: section('Read in order.'),
    first_tasks: section('Good places to start.'),
    ...over,
  };
}
