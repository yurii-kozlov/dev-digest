/**
 * repo-intel pipeline — onboarding facts.
 *
 * One sorted walk of the working copy (no symlinks), one read of each source
 * file and manifest, plus the persisted index when it can be used. Everything is
 * read through `readContainedFile`; nothing from the repo is executed, and no
 * env file other than `.env.example` is ever opened.
 */
import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { RepoRef } from '@devdigest/shared';
import { extractEndpoints } from '../../../adapters/codeindex/extract.js';
import { isReadableDir, readContainedFile } from '../../../platform/contained-read.js';
import type { Container } from '../../../platform/container.js';
import { EXCLUDED_DIRS, MAX_FILE_SIZE } from '../constants.js';
import {
  compareText,
  detectStack,
  findTodos,
  isTestPath,
  languageOf,
  listScripts,
  orderRankedFiles,
  selectCriticalPaths,
  summarizeStructure,
} from '../domain/onboarding-facts.js';
import type { RepoIntelRepository } from '../repository.js';
import type {
  OnboardingFacts,
  OnboardingPackage,
  OnboardingRankedFile,
  OnboardingRoute,
  OnboardingTodo,
} from '../types.js';

/** Python environment and cache folders, skipped on top of the indexer's list. */
const PYTHON_DIRS = [
  '.venv',
  'venv',
  '__pycache__',
  '__pypackages__',
  'site-packages',
  '.eggs',
  '.tox',
  '.nox',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
];
const SKIPPED_DIRS: ReadonlySet<string> = new Set([...EXCLUDED_DIRS, ...PYTHON_DIRS]);

/** In the order `docker compose` picks them. */
const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
const MANIFEST_FILES: ReadonlySet<string> = new Set([
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'Pipfile',
  'uv.lock',
  'poetry.lock',
  'manage.py',
  'go.mod',
  'Makefile',
  '.env.example',
  ...COMPOSE_FILES,
]);
/** Recorded next to the manifests; presence only, never read. */
const LOCKFILES: ReadonlySet<string> = new Set([
  'pnpm-lock.yaml',
  'yarn.lock',
  'package-lock.json',
]);

const MAX_PACKAGE_DEPTH = 2;
const MAX_MANIFEST_BYTES = 256 * 1024;
const README_EXCERPT_BYTES = 8 * 1024;
const READ_BATCH = 64;
const MAX_TODOS = 5;
/** Signatures are read for the top of the reading path only. */
const SIGNATURE_FILES = 50;
const SIGNATURES_PER_FILE = 5;

interface Tree {
  /** Every source file, repo-relative, sorted. */
  sources: string[];
  /** Top-level folders that are not hidden or skipped. */
  topFolders: string[];
  /** File names per package folder ('' = root), sorted. */
  packageFiles: Map<string, string[]>;
  rootFiles: string[];
}

async function walkTree(root: string): Promise<Tree> {
  const tree: Tree = { sources: [], topFolders: [], packageFiles: new Map(), rootFiles: [] };

  const visit = async (folder: string, depth: number): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(join(root, folder), { withFileTypes: true });
    } catch {
      return; // unreadable folder: skip it, keep the rest
    }
    entries.sort((a, b) => compareText(a.name, b.name));
    const names: string[] = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.has(entry.name)) continue;
        if (depth === 0 && !entry.name.startsWith('.')) tree.topFolders.push(entry.name);
        await visit(path, depth + 1);
      } else if (entry.isFile()) {
        names.push(entry.name);
        if (languageOf(entry.name)) tree.sources.push(path);
      }
    }
    if (depth === 0) tree.rootFiles = names;
    if (depth <= MAX_PACKAGE_DEPTH && names.some((n) => MANIFEST_FILES.has(n))) {
      const listed = names.filter((n) => MANIFEST_FILES.has(n) || LOCKFILES.has(n));
      tree.packageFiles.set(folder, listed);
    }
  };

  await visit('', 0);
  tree.sources.sort(compareText);
  return tree;
}

/** The working copy still exists and can be listed. */
export function hasWorkingCopy(clonePath: string): Promise<boolean> {
  return isReadableDir(clonePath);
}

const SERVER_FRAMEWORK_IMPORT =
  /(?:\bfrom|\brequire\s*\(|\bimport\s*\()\s*['"](?:fastify(?:-[^'"]+)?|@fastify\/[^'"]+|express)['"]/;
const API_VERB_CALL = /\bapi\.(?=(?:get|post|put|patch|delete|options|head)\s*[<(])/gi;

/**
 * Routes this file registers. Stricter than `extractEndpoints` alone, which also
 * reports API client calls (`api.get`) and settings reads (`app.get('port')`).
 */
function serverRoutes(content: string): string[] {
  const source = SERVER_FRAMEWORK_IMPORT.test(content)
    ? content
    : content.replace(API_VERB_CALL, 'client.');
  return extractEndpoints(source).filter((route) => route.split(' ')[1]?.startsWith('/'));
}

interface SourceFacts {
  routes: OnboardingRoute[];
  todos: { items: OnboardingTodo[]; total: number };
  /** Folders that hold a Go `package main`. */
  goMainFolders: Set<string>;
}

async function scanSources(root: string, sources: string[]): Promise<SourceFacts> {
  const facts: SourceFacts = {
    routes: [],
    todos: { items: [], total: 0 },
    goMainFolders: new Set(),
  };
  for (let start = 0; start < sources.length; start += READ_BATCH) {
    const batch = sources.slice(start, start + READ_BATCH);
    // Read in parallel, consume in path order.
    const contents = await Promise.all(
      batch.map((path) => readContainedFile(root, path, { maxBytes: MAX_FILE_SIZE })),
    );
    batch.forEach((path, i) => {
      const content = contents[i];
      if (content === null || content === undefined) return;
      for (const todo of findTodos(path, content)) {
        facts.todos.total += 1;
        if (facts.todos.items.length < MAX_TODOS) facts.todos.items.push({ path, ...todo });
      }
      if (!isTestPath(path)) {
        for (const route of serverRoutes(content)) facts.routes.push({ file: path, route });
      }
      if (path.endsWith('.go') && !isTestPath(path) && /^package main\b/m.test(content)) {
        const slash = path.lastIndexOf('/');
        facts.goMainFolders.add(slash < 0 ? '' : path.slice(0, slash));
      }
    });
  }
  return facts;
}

function goMainsOf(folder: string, mainFolders: ReadonlySet<string>): string[] {
  const cmd = folder ? `${folder}/cmd/` : 'cmd/';
  const commands = [...mainFolders]
    .filter((f) => f.startsWith(cmd) && !f.slice(cmd.length).includes('/'))
    .map((f) => `cmd/${f.slice(cmd.length)}`)
    .sort(compareText);
  return mainFolders.has(folder) ? ['.', ...commands] : commands;
}

async function readPackage(
  container: Container,
  root: string,
  folder: string,
  files: string[],
  mainFolders: ReadonlySet<string>,
): Promise<OnboardingPackage> {
  const { manifests } = container;
  const read = async (name: string | undefined): Promise<string | null> => {
    if (!name || !files.includes(name)) return null;
    const path = folder ? `${folder}/${name}` : name;
    return readContainedFile(root, path, { maxBytes: MAX_MANIFEST_BYTES });
  };

  const packageJson = await read('package.json');
  const pyproject = await read('pyproject.toml');
  const makefile = await read('Makefile');
  const compose = await read(COMPOSE_FILES.find((name) => files.includes(name)));
  const envExample = await read('.env.example');

  return {
    folder,
    files,
    node: packageJson === null ? null : manifests.parsePackageJson(packageJson),
    python: pyproject === null ? null : manifests.parsePyproject(pyproject),
    goMains: files.includes('go.mod') ? goMainsOf(folder, mainFolders) : [],
    makeTargets: makefile === null ? [] : manifests.parseMakeTargets(makefile),
    composeServices: compose === null ? null : (manifests.parseCompose(compose)?.services ?? null),
    envNames: envExample === null ? null : manifests.parseEnvNames(envExample),
  };
}

async function readReadme(root: string, rootFiles: string[]): Promise<string | null> {
  const names = rootFiles.filter((n) => /^readme(\.(md|markdown|rst|txt))?$/i.test(n));
  const name = names.includes('README.md') ? 'README.md' : names[0];
  if (!name) return null;
  const content = await readContainedFile(root, name);
  if (content === null) return null;
  // Cut by bytes; drop the replacement character of a split last code point.
  return Buffer.from(content)
    .subarray(0, README_EXCERPT_BYTES)
    .toString('utf8')
    .replace(/\uFFFD+$/, '');
}

interface IndexFacts {
  commitSha: string;
  rankedFiles: OnboardingRankedFile[];
  indexedCount: number;
}

/** The persisted index, or `null` when it cannot be used (status, graph, ranks). */
async function readIndex(
  repository: RepoIntelRepository,
  repoId: string,
  sources: string[],
  packages: OnboardingPackage[],
  routes: OnboardingRoute[],
): Promise<IndexFacts | null> {
  const state = await repository.tryGetIndexState(repoId);
  if (!state || (state.status !== 'full' && state.status !== 'partial')) return null;
  if (state.graph !== 'built') return null;

  const inWorkingCopy = new Set(sources);
  const ranked = (await repository.getRankedFiles(repoId)).filter((r) => inWorkingCopy.has(r.path));
  if (ranked.length === 0) return null;

  const edges = await repository.getEdges(repoId);
  const rankedFiles = orderRankedFiles({ ranked, edges, packages, routes });

  const top = rankedFiles.slice(0, SIGNATURE_FILES);
  const signatures = await repository.getExportedSignatures(
    repoId,
    top.map((f) => f.path),
  );
  for (const file of top) {
    file.signatures = signatures
      .filter((s) => s.path === file.path)
      .slice(0, SIGNATURES_PER_FILE)
      .map((s) => s.signature);
  }
  return { commitSha: state.lastIndexedSha, rankedFiles, indexedCount: ranked.length };
}

async function currentHead(container: Container, ref: RepoRef): Promise<string> {
  try {
    return await container.git.currentHead(ref);
  } catch {
    return '';
  }
}

export async function collectOnboardingFacts(
  container: Container,
  repository: RepoIntelRepository,
  input: { repoId: string; ref: RepoRef; clonePath: string; useIndex: boolean },
): Promise<OnboardingFacts> {
  const { repoId, ref, clonePath, useIndex } = input;
  const tree = await walkTree(clonePath);
  const scanned = await scanSources(clonePath, tree.sources);

  const packages: OnboardingPackage[] = [];
  for (const folder of [...tree.packageFiles.keys()].sort(compareText)) {
    packages.push(
      await readPackage(
        container,
        clonePath,
        folder,
        tree.packageFiles.get(folder)!,
        scanned.goMainFolders,
      ),
    );
  }

  const index = useIndex
    ? await readIndex(repository, repoId, tree.sources, packages, scanned.routes)
    : null;
  const filesIndexed = index?.indexedCount ?? 0;
  const rankedFiles = index?.rankedFiles ?? [];

  return {
    commitSha: index?.commitSha ?? (await currentHead(container, ref)),
    index: {
      usable: index !== null,
      filesIndexed,
      filesTotal: tree.sources.length,
      partial: filesIndexed < tree.sources.length,
      hasTsJsFiles: tree.sources.some((path) => {
        const language = languageOf(path);
        return language === 'TypeScript' || language === 'JavaScript';
      }),
    },
    stack: detectStack(tree.sources, packages),
    structure: summarizeStructure(tree.topFolders, tree.sources),
    routes: scanned.routes,
    scripts: listScripts(packages),
    packages,
    rankedFiles,
    criticalPaths: selectCriticalPaths(rankedFiles),
    todos: scanned.todos,
    readme: await readReadme(clonePath, tree.rootFiles),
  };
}
