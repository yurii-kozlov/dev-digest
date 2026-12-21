/**
 * The "How to run locally" commands (SPEC-06 AC-4, "Run command rules"). Built
 * from manifest facts only; no command of the analysed repo is run. A command
 * that would carry an unsafe name is left out (NFR-5).
 */
import type { OnboardingPackage } from '../../repo-intel/index.js';
import { compareText, MAX_COMMANDS } from './limits.js';

export interface RunCommand {
  command: string;
  /** The variable names for the environment command, else ''. */
  comment: string;
}

export interface RunCommands {
  commands: RunCommand[];
  /** Commands left out by the limit. */
  omitted: number;
}

const SAFE_NAME = /^[A-Za-z0-9._:/@-]+$/;

/** A script, target, service, file or folder name that may appear in a command. */
function isSafeName(name: string): boolean {
  return SAFE_NAME.test(name) && !name.startsWith('-');
}

function isSafeFolder(folder: string): boolean {
  return folder === '' || folder.split('/').every(isSafeName);
}

function first<T>(candidates: ReadonlyArray<T>, present: (candidate: T) => boolean): T | null {
  return candidates.find(present) ?? null;
}

// ---- Node ------------------------------------------------------------------

function nodePackageManager(pkg: OnboardingPackage): string {
  const lockfile = first(
    [
      ['pnpm-lock.yaml', 'pnpm'],
      ['yarn.lock', 'yarn'],
      ['package-lock.json', 'npm'],
    ] as const,
    ([file]) => pkg.files.includes(file),
  );
  return pkg.node?.packageManager ?? lockfile?.[1] ?? 'npm';
}

function nodeInstall(pkg: OnboardingPackage): string | null {
  return pkg.node ? `${nodePackageManager(pkg)} install` : null;
}

function nodeStart(pkg: OnboardingPackage): string | null {
  const scripts = pkg.node?.scripts;
  if (!scripts) return null;
  const script = first(['dev', 'start'], (name) => Object.hasOwn(scripts, name));
  if (!script) return null;
  const pm = nodePackageManager(pkg);
  return pm === 'pnpm' || pm === 'yarn' ? `${pm} ${script}` : `${pm} run ${script}`;
}

// ---- Python ----------------------------------------------------------------

const PYTHON_INSTALL = [
  { file: 'uv.lock', command: 'uv sync', runner: 'uv run ' },
  { file: 'poetry.lock', command: 'poetry install', runner: 'poetry run ' },
  { file: 'Pipfile', command: 'pipenv install', runner: 'pipenv run ' },
  { file: 'requirements.txt', command: 'pip install -r requirements.txt', runner: '' },
  { file: 'pyproject.toml', command: 'pip install .', runner: '' },
] as const;

function pythonInstall(pkg: OnboardingPackage) {
  return first(PYTHON_INSTALL, ({ file }) => pkg.files.includes(file));
}

function pythonStart(pkg: OnboardingPackage): string | null {
  const runner = pythonInstall(pkg)?.runner ?? '';
  if (pkg.files.includes('manage.py')) return `${runner}python manage.py runserver`;
  const script = [...(pkg.python?.scripts ?? [])].sort(compareText)[0];
  return script !== undefined && isSafeName(script) ? `${runner}${script}` : null;
}

// ---- Go --------------------------------------------------------------------

function goStart(pkg: OnboardingPackage): string | null {
  if (!pkg.files.includes('go.mod')) return null;
  if (pkg.goMains.includes('.')) return 'go run .';
  const main = [...pkg.goMains].sort(compareText)[0];
  return main !== undefined && isSafeName(main) ? `go run ./${main}` : null;
}

// ---- Make, environment, services -------------------------------------------

function makeCommand(pkg: OnboardingPackage, targets: readonly string[]): string | null {
  const target = first(targets, (name) => pkg.makeTargets.includes(name));
  return target ? `make ${target}` : null;
}

function environment(pkg: OnboardingPackage): RunCommand | null {
  if (!pkg.files.includes('.env.example')) return null;
  return { command: 'cp .env.example .env', comment: (pkg.envNames ?? []).join(', ') };
}

/** `up -d` of the services that are not built from the repo, by name. */
function services(pkg: OnboardingPackage): string | null {
  const names = (pkg.composeServices ?? [])
    .filter((service) => !service.build)
    .map((service) => service.name)
    .sort(compareText);
  // Without a name, `up -d` would build and start every service.
  if (names.length === 0 || !names.every(isSafeName)) return null;
  return `docker compose up -d ${names.join(' ')}`;
}

// ---- Assembly --------------------------------------------------------------

/** One package's commands: install, environment, services, start. */
function packageCommands(pkg: OnboardingPackage): RunCommand[] {
  if (!isSafeFolder(pkg.folder)) return [];
  const plain = (commands: Array<string | null>): RunCommand[] =>
    commands.flatMap((command) => (command ? [{ command, comment: '' }] : []));

  // A Make target replaces the other ecosystems' commands of the same stage.
  const makeInstall = makeCommand(pkg, ['install', 'setup']);
  const makeStart = makeCommand(pkg, ['dev', 'run', 'start']);
  const install = makeInstall
    ? [makeInstall]
    : [
        nodeInstall(pkg),
        pythonInstall(pkg)?.command ?? null,
        pkg.files.includes('go.mod') ? 'go mod download' : null,
      ];
  const start = makeStart ? [makeStart] : [nodeStart(pkg), pythonStart(pkg), goStart(pkg)];
  const env = environment(pkg);

  const commands = [
    ...plain(install),
    ...(env ? [env] : []),
    ...plain([services(pkg)]),
    ...plain(start),
  ];
  if (!pkg.folder) return commands;
  return commands.map((c) => ({ ...c, command: `cd ${pkg.folder} && ${c.command}` }));
}

/** Root first, then folders by path; the limit is filled by whole packages. */
export function buildRunCommands(packages: OnboardingPackage[]): RunCommands {
  const commands: RunCommand[] = [];
  let omitted = 0;
  for (const pkg of [...packages].sort((a, b) => compareText(a.folder, b.folder))) {
    const own = packageCommands(pkg);
    if (omitted > 0 || commands.length + own.length > MAX_COMMANDS) omitted += own.length;
    else commands.push(...own);
  }
  return { commands, omitted };
}
