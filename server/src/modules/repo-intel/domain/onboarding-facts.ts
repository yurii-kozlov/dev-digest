/**
 * Pure rules behind the onboarding facts (SPEC-06 AC-1 to AC-3). No I/O: the
 * result depends only on the input, and input order does not matter.
 */
import type {
  OnboardingCriticalPath,
  OnboardingPackage,
  OnboardingRankedFile,
  OnboardingRoute,
  OnboardingScript,
  OnboardingStack,
  OnboardingStructureEntry,
} from '../types.js';

/** Code-unit order: the same on every machine, unlike `localeCompare`. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---- Path kinds ------------------------------------------------------------

const SOURCE_LANGUAGES: ReadonlyArray<[string, RegExp]> = [
  ['TypeScript', /\.(tsx?|mts|cts)$/i],
  ['JavaScript', /\.(jsx?|mjs|cjs)$/i],
  ['Python', /\.py$/i],
  ['Go', /\.go$/i],
];

export function languageOf(path: string): string | null {
  return SOURCE_LANGUAGES.find(([, re]) => re.test(path))?.[0] ?? null;
}

const TEST_FOLDERS: ReadonlySet<string> = new Set([
  'test',
  'tests',
  '__tests__',
  '__mocks__',
  '__fixtures__',
]);

/** Test code, at any depth, a root `test/` folder included. */
export function isTestPath(path: string): boolean {
  const segments = path.toLowerCase().split('/');
  const name = segments.pop()!;
  return (
    segments.some((s) => TEST_FOLDERS.has(s)) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(name) ||
    /_test\.(go|py)$/.test(name) ||
    /^(test_.*|conftest)\.py$/.test(name)
  );
}

/** Files left out of the reading path: tests, declarations, configs, migrations. */
export function isLeftOutOfReadingPath(path: string): boolean {
  const lower = path.toLowerCase();
  const name = lower.slice(lower.lastIndexOf('/') + 1);
  return (
    isTestPath(path) ||
    lower.split('/').slice(0, -1).includes('migrations') ||
    /\.d\.[cm]?ts$/.test(name) ||
    /\.config\.[cm]?[jt]s$/.test(name) ||
    /^\.(eslintrc|prettierrc)/.test(name) ||
    /^(vitest|jest)\.(setup|workspace)\./.test(name)
  );
}

// ---- Entry points ----------------------------------------------------------

/** `folder` + a manifest path → repo-relative, or null when it leaves the repo. */
function repoPath(folder: string, file: string): string | null {
  const out: string[] = [];
  for (const segment of `${folder}/${file}`.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (out.pop() === undefined) return null;
    } else out.push(segment);
  }
  return out.join('/');
}

/** Source file names named in a script such as `tsx watch src/server.ts`. */
function scriptFiles(script: string): string[] {
  return script
    .split(/[\s;&|()]+/)
    .map((token) => token.replace(/^['"]|['"]$/g, ''))
    .filter((token) => !token.startsWith('-') && /\.([cm]?[jt]s|[jt]sx)$/i.test(token));
}

/** `main`, `bin` and the files of the start/dev scripts, kept only when indexed. */
export function findEntryPoints(
  packages: OnboardingPackage[],
  indexed: ReadonlySet<string>,
): Set<string> {
  const entries = new Set<string>();
  for (const { folder, node } of packages) {
    if (!node) continue;
    const named = [
      ...(node.main ? [node.main] : []),
      ...node.bin,
      ...['start', 'dev'].flatMap((name) => scriptFiles(node.scripts[name] ?? '')),
    ];
    for (const file of named) {
      const path = repoPath(folder, file);
      if (path && indexed.has(path)) entries.add(path);
    }
  }
  return entries;
}

// ---- Reading path and critical paths ---------------------------------------

export interface RankedFilesInput {
  /** Indexed files that exist in the working copy, with their rank. */
  ranked: Array<{ path: string; rank: number }>;
  /** `fromFile` imports `toFile`. */
  edges: Array<{ fromFile: string; toFile: string }>;
  packages: OnboardingPackage[];
  routes: OnboardingRoute[];
}

/** Entry points first, then the other files; each group by rank, then path. */
export function orderRankedFiles(input: RankedFilesInput): OnboardingRankedFile[] {
  const entries = findEntryPoints(input.packages, new Set(input.ranked.map((r) => r.path)));

  const importers = new Map<string, Set<string>>();
  for (const { fromFile, toFile } of input.edges) {
    const from = importers.get(toFile) ?? new Set<string>();
    from.add(fromFile);
    importers.set(toFile, from);
  }

  const routes = new Map<string, string[]>();
  for (const { file, route } of input.routes) {
    routes.set(file, [...(routes.get(file) ?? []), route]);
  }

  return input.ranked
    .filter((r) => !isLeftOutOfReadingPath(r.path))
    .map(({ path, rank }): OnboardingRankedFile => {
      const from = [...(importers.get(path) ?? [])];
      return {
        path,
        rank,
        importers: from.length,
        importedByTest: from.some(isTestPath),
        routes: [...(routes.get(path) ?? [])].sort(compareText),
        entryPoint: entries.has(path),
        signatures: [],
      };
    })
    .sort(
      (a, b) =>
        Number(b.entryPoint) - Number(a.entryPoint) ||
        b.rank - a.rank ||
        compareText(a.path, b.path),
    );
}

function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function criticalReason(file: OnboardingRankedFile): string | null {
  if (file.entryPoint) return 'entry point';
  if (file.importers > 0) return `imported by ${counted(file.importers, 'file', 'files')}`;
  if (file.routes.length > 0) return counted(file.routes.length, 'HTTP route', 'HTTP routes');
  return null;
}

/** Entry points, then the highest-ranked files that have a reason to be listed. */
export function selectCriticalPaths(files: OnboardingRankedFile[]): OnboardingCriticalPath[] {
  return files.flatMap((file) => {
    const reason = criticalReason(file);
    return reason ? [{ path: file.path, reason }] : [];
  });
}

// ---- Stack, structure, scripts ---------------------------------------------

const NODE_FRAMEWORKS: ReadonlyArray<[string, string]> = [
  ['next', 'Next.js'],
  ['react', 'React'],
  ['vue', 'Vue'],
  ['nuxt', 'Nuxt'],
  ['svelte', 'Svelte'],
  ['@angular/core', 'Angular'],
  ['@nestjs/core', 'NestJS'],
  ['fastify', 'Fastify'],
  ['express', 'Express'],
  ['koa', 'Koa'],
  ['hono', 'Hono'],
];

const PYTHON_FRAMEWORKS: ReadonlyArray<[string, string]> = [
  ['django', 'Django'],
  ['flask', 'Flask'],
  ['fastapi', 'FastAPI'],
];

const NODE_LOCKFILES: ReadonlyArray<[string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
];

const PYTHON_TOOLS: ReadonlyArray<[string, string]> = [
  ['uv.lock', 'uv'],
  ['poetry.lock', 'poetry'],
  ['Pipfile', 'pipenv'],
  ['requirements.txt', 'pip'],
  ['pyproject.toml', 'pip'],
];

function packageManagersOf(pkg: OnboardingPackage): string[] {
  const has = (file: string) => pkg.files.includes(file);
  const out: string[] = [];
  if (pkg.node) {
    const lock = NODE_LOCKFILES.find(([file]) => has(file));
    out.push(pkg.node.packageManager ?? lock?.[1] ?? 'npm');
  }
  const python = PYTHON_TOOLS.find(([file]) => has(file));
  if (python) out.push(python[1]);
  if (has('go.mod')) out.push('go modules');
  return out;
}

function frameworksOf(pkg: OnboardingPackage): string[] {
  const node = new Set([...(pkg.node?.dependencies ?? []), ...(pkg.node?.devDependencies ?? [])]);
  const python = new Set((pkg.python?.dependencies ?? []).map((d) => d.toLowerCase()));
  return [
    ...NODE_FRAMEWORKS.filter(([dep]) => node.has(dep)).map(([, name]) => name),
    ...PYTHON_FRAMEWORKS.filter(([dep]) => python.has(dep)).map(([, name]) => name),
  ];
}

/** Languages by source file count; frameworks and package managers by name. */
export function detectStack(sourcePaths: string[], packages: OnboardingPackage[]): OnboardingStack {
  const counts = new Map<string, number>();
  for (const path of sourcePaths) {
    const language = languageOf(path);
    if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  return {
    languages: [...counts]
      .sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]))
      .map(([language]) => language),
    frameworks: [...new Set(packages.flatMap(frameworksOf))].sort(compareText),
    packageManagers: [...new Set(packages.flatMap(packageManagersOf))].sort(compareText),
  };
}

/** Source file counts per top-level folder; '.' counts the files in the root. */
export function summarizeStructure(
  topFolders: string[],
  sourcePaths: string[],
): OnboardingStructureEntry[] {
  const counts = new Map(topFolders.map((folder) => [folder, 0]));
  for (const path of sourcePaths) {
    const slash = path.indexOf('/');
    const top = slash < 0 ? '.' : path.slice(0, slash);
    counts.set(top, (counts.get(top) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => compareText(a[0], b[0]))
    .map(([path, sourceFiles]) => ({ path, sourceFiles }));
}

/** Package scripts and Make targets, package by package, in manifest order. */
export function listScripts(packages: OnboardingPackage[]): OnboardingScript[] {
  return packages.flatMap(({ folder, node, makeTargets }): OnboardingScript[] => [
    ...Object.entries(node?.scripts ?? {}).map(([name, command]) => ({
      folder,
      source: 'package.json' as const,
      name,
      command,
    })),
    ...makeTargets.map((name) => ({ folder, source: 'make' as const, name, command: null })),
  ]);
}

// ---- TODO comments ---------------------------------------------------------

const TODO_TEXT_MAX_CHARS = 200;

/** The comment part of a line, skipping comment markers inside quotes. */
function commentOf(line: string, python: boolean): string | null {
  // A continuation line of a block comment.
  if (!python && /^\s*\*/.test(line)) return line.trim();
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (python ? c === '#' : c === '/' && (line[i + 1] === '/' || line[i + 1] === '*')) {
      return line.slice(i);
    }
  }
  return null;
}

/** TODO and FIXME comments of one source file, by line. */
export function findTodos(path: string, content: string): Array<{ line: number; text: string }> {
  if (!content.includes('TODO') && !content.includes('FIXME')) return [];
  const python = languageOf(path) === 'Python';
  const out: Array<{ line: number; text: string }> = [];
  content.split('\n').forEach((raw, i) => {
    const comment = commentOf(raw, python);
    if (!comment || !/\b(TODO|FIXME)\b/.test(comment)) return;
    const text = comment.replace(/\*\/.*$/, '').trim().slice(0, TODO_TEXT_MAX_CHARS);
    out.push({ line: i + 1, text });
  });
  return out;
}
