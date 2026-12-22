/** "How to run locally" commands: SPEC-06 AC-4, "Run command rules", NFR-5, NFR-8. */
import { describe, it, expect } from 'vitest';
import { buildRunCommands } from '../src/modules/onboarding/domain/run-commands.js';
import type { OnboardingPackage } from '../src/modules/repo-intel/types.js';
import { node, pkg } from './helpers/onboarding.js';

const commandsOf = (...packages: OnboardingPackage[]) =>
  buildRunCommands(packages).commands.map((c) => c.command);

const python = (scripts: string[] = []) => ({ name: null, scripts, dependencies: [] });

describe('run commands per ecosystem', () => {
  it('SPEC-06 AC-4: Node uses the packageManager field, then the lockfile, then npm, and prefers dev over start', () => {
    const scripts = { start: 'node x', dev: 'tsx x' };
    expect(
      commandsOf(
        pkg({
          files: ['package.json', 'yarn.lock'],
          node: node({ packageManager: 'pnpm', scripts }),
        }),
      ),
    ).toEqual(['pnpm install', 'pnpm dev']);
    expect(commandsOf(pkg({ files: ['package.json', 'yarn.lock'], node: node({ scripts }) }))).toEqual(
      ['yarn install', 'yarn dev'],
    );
    expect(commandsOf(pkg({ files: ['package.json', 'pnpm-lock.yaml'], node: node() }))).toEqual([
      'pnpm install',
    ]);
    expect(
      commandsOf(pkg({ files: ['package.json'], node: node({ scripts: { start: 'node x' } }) })),
    ).toEqual(['npm install', 'npm run start']);
  });

  it('SPEC-06 AC-4: Python takes the first install match and prefixes a project script with its tool', () => {
    expect(
      commandsOf(
        pkg({
          files: ['pyproject.toml', 'requirements.txt', 'uv.lock'],
          python: python(['serve', 'api']),
        }),
      ),
    ).toEqual(['uv sync', 'uv run api']);
    expect(
      commandsOf(pkg({ files: ['poetry.lock', 'pyproject.toml'], python: python(['api']) })),
    ).toEqual(['poetry install', 'poetry run api']);
    expect(commandsOf(pkg({ files: ['Pipfile', 'pyproject.toml'], python: python(['api']) }))).toEqual(
      ['pipenv install', 'pipenv run api'],
    );
    expect(commandsOf(pkg({ files: ['manage.py', 'requirements.txt'] }))).toEqual([
      'pip install -r requirements.txt',
      'python manage.py runserver',
    ]);
    expect(commandsOf(pkg({ files: ['pyproject.toml'], python: python(['api']) }))).toEqual([
      'pip install .',
      'api',
    ]);
  });

  it('SPEC-06 AC-4: Go runs the folder main package, else the first cmd by name', () => {
    expect(commandsOf(pkg({ files: ['go.mod'], goMains: ['.', 'cmd/api'] }))).toEqual([
      'go mod download',
      'go run .',
    ]);
    expect(commandsOf(pkg({ files: ['go.mod'], goMains: ['cmd/worker', 'cmd/api'] }))).toEqual([
      'go mod download',
      'go run ./cmd/api',
    ]);
    expect(commandsOf(pkg({ files: ['go.mod'] }))).toEqual(['go mod download']);
  });

  it('SPEC-06 AC-4: a Make target replaces the other commands of its stage only', () => {
    const base = {
      files: ['package.json', 'go.mod', 'Makefile'],
      node: node({ scripts: { dev: 'x' } }),
      goMains: ['.'],
    };
    expect(commandsOf(pkg({ ...base, makeTargets: ['setup', 'run'] }))).toEqual([
      'make setup',
      'make run',
    ]);
    expect(commandsOf(pkg({ ...base, makeTargets: ['install', 'setup'] }))).toEqual([
      'make install',
      'npm run dev',
      'go run .',
    ]);
    expect(commandsOf(pkg({ ...base, makeTargets: ['start', 'dev', 'test'] }))).toEqual([
      'npm install',
      'go mod download',
      'make dev',
    ]);
  });

  it('SPEC-06 AC-4: lists install, environment (with variable names), services not built from the repo, then start', () => {
    const { commands } = buildRunCommands([
      pkg({
        files: ['package.json', '.env.example', 'compose.yaml'],
        node: node({ scripts: { dev: 'x' } }),
        envNames: ['DATABASE_URL', 'API_KEY'],
        composeServices: [
          { name: 'redis', build: false },
          { name: 'api', build: true },
          { name: 'db', build: false },
        ],
      }),
    ]);
    expect(commands.map((c) => c.command)).toEqual([
      'npm install',
      'cp .env.example .env',
      'docker compose up -d db redis',
      'npm run dev',
    ]);
    expect(commands[1]!.comment).toBe('DATABASE_URL, API_KEY');
  });

  it('SPEC-06 AC-4: a Compose file whose services are all built from the repo gives no command', () => {
    expect(
      commandsOf(pkg({ files: ['compose.yaml'], composeServices: [{ name: 'api', build: true }] })),
    ).toEqual([]);
  });

  it('SPEC-06 AC-4: two nested packages without a root manifest carry their folder, ordered by path', () => {
    expect(
      commandsOf(
        pkg({ folder: 'web', files: ['package.json'], node: node({ scripts: { dev: 'x' } }) }),
        pkg({ folder: 'apps/api', files: ['go.mod'], goMains: ['.'] }),
      ),
    ).toEqual([
      '(cd apps/api && go mod download)',
      '(cd apps/api && go run .)',
      '(cd web && npm install)',
      '(cd web && npm run dev)',
    ]);
  });
});

describe('package manager of a nested package', () => {
  /** The command without the subshell around it, so these tests pin the tool only. */
  const toolsOf = (...packages: OnboardingPackage[]) =>
    commandsOf(...packages).map((c) => c.replace(/^\((.*)\)$/, '$1'));
  const nodeAt = (folder: string, lockfile?: string, packageManager: string | null = null) =>
    pkg({
      folder,
      files: ['package.json', ...(lockfile ? [lockfile] : [])],
      node: node({ packageManager }),
    });

  it('SPEC-06 AC-4: B-2: a nested package without a field or lockfile uses the root package manager', () => {
    expect(toolsOf(nodeAt('', 'pnpm-lock.yaml'), nodeAt('server'))).toEqual([
      'pnpm install',
      'cd server && pnpm install',
    ]);
    expect(toolsOf(nodeAt('', undefined, 'yarn'), nodeAt('server'))).toEqual([
      'yarn install',
      'cd server && yarn install',
    ]);
  });

  it('SPEC-06 AC-4: B-2: the nearest ancestor with a package manager wins, past folders without one', () => {
    expect(
      toolsOf(nodeAt('', 'pnpm-lock.yaml'), nodeAt('apps', 'yarn.lock'), nodeAt('apps/web')),
    ).toEqual(['pnpm install', 'cd apps && yarn install', 'cd apps/web && yarn install']);
    expect(
      toolsOf(
        nodeAt('', 'pnpm-lock.yaml'),
        pkg({ folder: 'apps', files: ['go.mod'] }),
        nodeAt('apps/web'),
      ),
    ).toEqual(['pnpm install', 'cd apps && go mod download', 'cd apps/web && pnpm install']);
  });

  it('SPEC-06 AC-4: B-2: an own field or lockfile wins, and a sibling folder is not an ancestor', () => {
    expect(
      toolsOf(
        nodeAt('', 'pnpm-lock.yaml'),
        nodeAt('a', 'package-lock.json'),
        nodeAt('b', undefined, 'yarn'),
        nodeAt('c'),
      ),
    ).toEqual([
      'pnpm install',
      'cd a && npm install',
      'cd b && yarn install',
      'cd c && pnpm install',
    ]);
    expect(toolsOf(nodeAt('web', 'yarn.lock'), nodeAt('web-admin'))).toEqual([
      'cd web && yarn install',
      'cd web-admin && npm install',
    ]);
  });
});

describe('nested commands', () => {
  it("SPEC-06 AC-4: B-3: a nested command runs in a subshell and leaves the caller's folder alone", () => {
    expect(
      commandsOf(
        pkg({ files: ['package.json'], node: node() }),
        pkg({
          folder: 'server',
          files: ['package.json', 'pnpm-lock.yaml', '.env.example'],
          node: node({ scripts: { dev: 'x' } }),
          envNames: [],
        }),
      ),
    ).toEqual([
      'npm install',
      '(cd server && pnpm install)',
      '(cd server && cp .env.example .env)',
      '(cd server && pnpm dev)',
    ]);
  });
});

describe('unsafe names', () => {
  it('SPEC-06 NFR-5: a command with a shell metacharacter or a leading dash in a name is left out', () => {
    expect(
      commandsOf(pkg({ files: ['pyproject.toml'], python: python(['dev; rm -rf ~']) })),
    ).toEqual(['pip install .']);
    expect(commandsOf(pkg({ files: ['pyproject.toml'], python: python(['-rf']) }))).toEqual([
      'pip install .',
    ]);
    expect(commandsOf(pkg({ files: ['go.mod'], goMains: ['cmd/$(id)'] }))).toEqual([
      'go mod download',
    ]);
    expect(
      commandsOf(
        pkg({ files: ['compose.yaml'], composeServices: [{ name: 'db && id', build: false }] }),
      ),
    ).toEqual([]);
    expect(
      commandsOf(
        pkg({ files: ['compose.yaml'], composeServices: [{ name: '--build', build: false }] }),
      ),
    ).toEqual([]);
  });

  it('SPEC-06 NFR-5: a package in an unsafe folder gives no command', () => {
    for (const folder of ['my app', '-x', 'a;b', 'apps/$(id)']) {
      expect(commandsOf(pkg({ folder, files: ['package.json'], node: node() }))).toEqual([]);
    }
  });
});

describe('command limit', () => {
  const sevenPackages = ['', 'a', 'b', 'c', 'd', 'e', 'f'].map((folder) =>
    pkg({ folder, files: ['package.json'], node: node({ scripts: { dev: 'x' } }) }),
  );

  it('SPEC-06 NFR-8: 7 packages give 12 commands, root first, and count the ones left out', () => {
    const { commands, omitted } = buildRunCommands([...sevenPackages].reverse());
    expect(commands).toHaveLength(12);
    expect(commands[0]!.command).toBe('npm install');
    expect(commands[11]!.command).toBe('(cd e && npm run dev)');
    expect(omitted).toBe(2);
  });

  it('SPEC-06 AC-4: the first package that does not fit and every later one are left out whole', () => {
    const two = (folder: string) =>
      pkg({ folder, files: ['package.json'], node: node({ scripts: { dev: 'x' } }) });
    const three = pkg({
      folder: 'f',
      files: ['package.json', '.env.example'],
      node: node({ scripts: { dev: 'x' } }),
      envNames: [],
    });
    const one = pkg({ folder: 'g', files: ['go.mod'] });
    const { commands, omitted } = buildRunCommands([
      ...['a', 'b', 'c', 'd', 'e'].map(two),
      three,
      one,
    ]);
    expect(commands).toHaveLength(10);
    expect(omitted).toBe(4);
  });
});
