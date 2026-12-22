/** Manifest text → typed facts: SPEC-06 AC-1, AC-4, NFR-5, NFR-7. */
import { describe, it, expect } from 'vitest';
import { LibManifestParser } from '../src/adapters/manifests/index.js';

const parser = new LibManifestParser();

describe('package.json', () => {
  it('SPEC-06 AC-1: reads scripts, entry fields, dependencies and the package manager without its version', () => {
    expect(
      parser.parsePackageJson(
        JSON.stringify({
          name: 'app',
          main: 'src/index.ts',
          bin: { app: 'bin/app.js' },
          scripts: { dev: 'tsx x', bad: 3 },
          packageManager: 'pnpm@9.1.0',
          dependencies: { fastify: '^5' },
          devDependencies: { vitest: '^2' },
        }),
      ),
    ).toEqual({
      name: 'app',
      main: 'src/index.ts',
      bin: ['bin/app.js'],
      scripts: { dev: 'tsx x' },
      packageManager: 'pnpm',
      dependencies: ['fastify'],
      devDependencies: ['vitest'],
    });
  });

  it('SPEC-06 NFR-5: an unknown packageManager counts as missing', () => {
    const parsed = parser.parsePackageJson('{"packageManager":"evil;rm@1"}');
    expect(parsed!.packageManager).toBeNull();
  });
});

describe('pyproject.toml', () => {
  it('SPEC-06 AC-4: reads project scripts and dependency names', () => {
    const parsed = parser.parsePyproject(
      [
        '[project]',
        'name = "svc"',
        'dependencies = ["django[bcrypt]>=4; python_version > \'3\'", "fastapi"]',
        '[project.scripts]',
        'serve = "svc:main"',
        '[tool.poetry.dependencies]',
        'python = "^3.12"',
        'flask = "*"',
      ].join('\n'),
    );
    expect(parsed).toEqual({
      name: 'svc',
      scripts: ['serve'],
      dependencies: ['django', 'fastapi', 'flask'],
    });
  });
});

describe('Makefile', () => {
  it('SPEC-06 NFR-5: returns literal targets only, never assignments, patterns, special or computed names', () => {
    const targets = parser.parseMakeTargets(
      [
        'CC := gcc',
        'FLAGS ::= -O2',
        '.PHONY: install',
        'install: deps',
        '\techo not: a-target',
        'dev run:',
        '%.o: %.c',
        '$(shell id): x',
        'define BLOCK',
        'hidden: x',
        'endef',
      ].join('\n'),
    );
    expect(targets).toEqual(['install', 'dev', 'run']);
  });
});

describe('Compose', () => {
  it('SPEC-06 AC-4: marks services built from the repo, including a build inherited by a merge key', () => {
    const parsed = parser.parseCompose(
      [
        'x-base: &base',
        '  build: .',
        'services:',
        '  api:',
        '    <<: *base',
        '  db:',
        '    image: postgres',
      ].join('\n'),
    );
    expect(parsed!.services).toEqual([
      { name: 'api', build: true },
      { name: 'db', build: false },
    ]);
  });
});

describe('env example', () => {
  it('SPEC-06 NFR-7: returns variable names only, and nothing from inside a multi-line value', () => {
    const names = parser.parseEnvNames(
      [
        '# comment',
        'KEY=secret-value',
        'PEM="-----BEGIN',
        'FAKE=inside-the-value',
        'END-----"',
        'PORT=',
        'not a variable',
      ].join('\n'),
    );
    expect(names).toEqual(['KEY', 'PEM', 'PORT']);
  });
});

describe('malformed input', () => {
  it('SPEC-06 AC-1: returns null or nothing and never throws', () => {
    expect(parser.parsePackageJson('{oops')).toBeNull();
    expect(parser.parsePackageJson('[1,2]')).toBeNull();
    expect(parser.parsePyproject('[project\nname=')).toBeNull();
    expect(parser.parseCompose('a: [unclosed')).toBeNull();
    expect(parser.parseCompose('just text')).toBeNull();
    expect(parser.parseCompose('services: 3')).toBeNull();
    expect(parser.parseMakeTargets('\u0000\u0001')).toEqual([]);
  });

  it('SPEC-06 AC-1: an alias bomb does not expand', () => {
    const bomb = [
      'a: &a [x,x,x,x,x,x,x,x,x]',
      'b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]',
      'c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]',
      'd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]',
      'services:',
      '  x: *d',
    ].join('\n');
    expect(parser.parseCompose(bomb)).toBeNull();
  });
});
