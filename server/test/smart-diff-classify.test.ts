import { describe, it, expect } from 'vitest';
import type { SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from '../src/modules/smart-diff/index.js';

type Row = [path: string, role: SmartDiffRole];

describe('classifyFile', () => {
  describe('boilerplate', () => {
    it.each<Row>([
      ['pnpm-lock.yaml', 'boilerplate'],
      ['package-lock.json', 'boilerplate'],
      ['yarn.lock', 'boilerplate'],
      ['Cargo.lock', 'boilerplate'],
      ['dist/index.js', 'boilerplate'],
      ['client/dist/app.js', 'boilerplate'],
      ['src/x.generated.ts', 'boilerplate'],
      ['a.min.js', 'boilerplate'],
      // R3: directory patterns match ANY path segment, so a nested build/ dir is boilerplate too.
      ['src/build/x.ts', 'boilerplate'],
      // ORDERING CASE 1: boilerplate is checked BEFORE tests. `__tests__/` alone would be "tests",
      // but a snapshot is generated output, so it must stay boilerplate. Swapping the rules flips this.
      ['__tests__/__snapshots__/x.snap', 'boilerplate'],
    ])('%s -> %s', (path, role) => {
      expect(classifyFile(path)).toBe(role);
    });
  });

  describe('tests', () => {
    it.each<Row>([
      ['src/a.test.ts', 'tests'],
      ['a.test.tsx', 'tests'],
      ['server/test/x.it.test.ts', 'tests'],
      ['a.spec.ts', 'tests'],
      ['src/tests/x.ts', 'tests'],
      ['e2e/flows/a.ts', 'tests'],
      // ORDERING CASE 3 (conscious decision): tests is checked BEFORE docs, so a README that lives
      // under e2e/ stays "tests" even though README* is otherwise docs. Kept under the given order.
      ['e2e/README.md', 'tests'],
    ])('%s -> %s', (path, role) => {
      expect(classifyFile(path)).toBe(role);
    });
  });

  describe('wiring', () => {
    it.each<Row>([
      ['src/index.ts', 'wiring'],
      ['vitest.config.ts', 'wiring'],
      ['tsconfig.build.json', 'wiring'],
      ['.eslintrc.cjs', 'wiring'],
      ['.env.example', 'wiring'],
      ['docker-compose.yml', 'wiring'],
      ['.github/workflows/ci.yml', 'wiring'],
      // ORDERING CASE 2: wiring is checked BEFORE docs. A .md under .claude/ is agent config, not
      // documentation, so it must be wiring. Swapping wiring/docs flips this to "docs".
      ['.claude/skills/security/SKILL.md', 'wiring'],
    ])('%s -> %s', (path, role) => {
      expect(classifyFile(path)).toBe(role);
    });
  });

  describe('docs', () => {
    it.each<Row>([
      ['docs/x.ts', 'docs'],
      ['README.md', 'docs'],
      ['readme.txt', 'docs'],
      ['CHANGELOG.md', 'docs'],
      ['LICENSE', 'docs'],
      ['server/docs/a.md', 'docs'],
    ])('%s -> %s', (path, role) => {
      expect(classifyFile(path)).toBe(role);
    });
  });

  describe('core', () => {
    it.each<Row>([
      ['src/modules/reviews/service.ts', 'core'],
      // leading ./ is stripped before matching
      ['./src/a.ts', 'core'],
    ])('%s -> %s', (path, role) => {
      expect(classifyFile(path)).toBe(role);
    });

    it('strips a leading ./ before matching directory rules', () => {
      expect(classifyFile('./dist/a.js')).toBe('boilerplate');
    });
  });
});
