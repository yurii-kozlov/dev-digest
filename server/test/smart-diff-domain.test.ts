import { describe, it, expect } from 'vitest';
import { buildSmartDiff } from '../src/modules/smart-diff/index.js';

const f = (path: string, additions = 1, deletions = 0) => ({ path, additions, deletions });

describe('buildSmartDiff', () => {
  it('orders groups core, tests, wiring, docs, boilerplate regardless of input order', () => {
    const out = buildSmartDiff(
      [f('pnpm-lock.yaml'), f('README.md'), f('src/index.ts'), f('src/a.test.ts'), f('src/a.ts')],
      [],
    );
    expect(out.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });

  it('omits groups with no files', () => {
    const out = buildSmartDiff([f('src/a.ts'), f('yarn.lock')], []);
    expect(out.groups.map((g) => g.role)).toEqual(['core', 'boilerplate']);
  });

  it('returns no groups for a PR without files', () => {
    const out = buildSmartDiff([], []);
    expect(out.groups).toEqual([]);
    expect(out.split_suggestion.total_lines).toBe(0);
  });

  it('sorts files by path inside a group', () => {
    const out = buildSmartDiff([f('src/z.ts'), f('src/a.ts'), f('src/m.ts')], []);
    expect(out.groups[0]!.files.map((x) => x.path)).toEqual(['src/a.ts', 'src/m.ts', 'src/z.ts']);
  });

  it('dedups and sorts finding lines per file', () => {
    const out = buildSmartDiff(
      [f('src/a.ts')],
      [
        { file: 'src/a.ts', start_line: 30 },
        { file: 'src/a.ts', start_line: 4 },
        { file: 'src/a.ts', start_line: 30 },
      ],
    );
    expect(out.groups[0]!.files[0]!.finding_lines).toEqual([4, 30]);
  });

  it('5 findings across 2 files yield exactly 2 files with finding lines', () => {
    const out = buildSmartDiff(
      [f('src/a.ts'), f('src/b.ts'), f('src/c.ts')],
      [
        { file: 'src/a.ts', start_line: 1 },
        { file: 'src/a.ts', start_line: 2 },
        { file: 'src/a.ts', start_line: 3 },
        { file: 'src/b.ts', start_line: 9 },
        { file: 'src/b.ts', start_line: 10 },
      ],
    );
    const files = out.groups.flatMap((g) => g.files);
    expect(files.filter((x) => x.finding_lines.length > 0).map((x) => x.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(files.find((x) => x.path === 'src/c.ts')!.finding_lines).toEqual([]);
  });

  it('ignores findings on files that are not in the PR', () => {
    const out = buildSmartDiff([f('src/a.ts')], [{ file: 'src/ghost.ts', start_line: 1 }]);
    expect(out.groups).toHaveLength(1);
    expect(out.groups[0]!.files).toEqual([{ path: 'src/a.ts', additions: 1, deletions: 0, finding_lines: [] }]);
  });

  it('reports total_lines as the sum of additions and deletions, too_big false and no proposed splits', () => {
    const out = buildSmartDiff([f('src/a.ts', 10, 2), f('README.md', 3, 5)], []);
    expect(out.split_suggestion).toEqual({ too_big: false, total_lines: 20, proposed_splits: [] });
  });
});
