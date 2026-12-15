import { describe, it, expect } from 'vitest';
import { buildPrHistory, pickCommits, pickHistoryFiles } from '../src/modules/pr-history/domain/history.js';

const pr = (number: number, merged_at: string | null, title = `PR ${number}`) => ({
  number,
  title,
  author: 'dev',
  merged_at,
});

describe('pickHistoryFiles', () => {
  it('queries the highest-churn files first, ties by path, capped', () => {
    const files = [
      { path: 'b.ts', additions: 1, deletions: 0 },
      { path: 'a.ts', additions: 1, deletions: 0 },
      { path: 'big.ts', additions: 40, deletions: 10 },
    ];
    expect(pickHistoryFiles(files, 2)).toEqual(['big.ts', 'a.ts']);
  });
});

describe('pickCommits', () => {
  it('takes commits round-robin across files, merges shared SHAs and caps unique commits', () => {
    const out = pickCommits(
      [
        { path: 'a.ts', shas: ['s1', 's2', 's3'] },
        { path: 'b.ts', shas: ['s1', 's4'] },
      ],
      3,
    );
    expect([...out.keys()]).toEqual(['s1', 's2', 's4']);
    expect(out.get('s1')).toEqual(['a.ts', 'b.ts']);
  });
});

describe('buildPrHistory', () => {
  it('keeps merged PRs other than the current one, with the files they overlap', () => {
    const out = buildPrHistory(7, 3, [
      { files: ['a.ts'], pulls: [pr(4, '2026-11-01T00:00:00Z'), pr(7, '2026-12-01T00:00:00Z')] },
      { files: ['b.ts'], pulls: [pr(4, '2026-11-01T00:00:00Z')] },
      { files: ['a.ts'], pulls: [pr(5, null)] },
    ]);
    expect(out).toEqual([
      {
        pr_number: 4,
        title: 'PR 4',
        merged_at: '2026-11-01T00:00:00Z',
        author: 'dev',
        files_overlap: ['a.ts', 'b.ts'],
        notes: 'touched 2 of the 3 changed files',
      },
    ]);
  });

  it('ranks by overlap, then most recent, and caps the list', () => {
    const out = buildPrHistory(
      99,
      1,
      [
        { files: ['a.ts'], pulls: [pr(1, '2026-01-01T00:00:00Z'), pr(2, '2026-06-01T00:00:00Z')] },
        { files: ['a.ts', 'b.ts'], pulls: [pr(3, '2025-01-01T00:00:00Z')] },
      ],
      2,
    );
    expect(out.map((h) => h.pr_number)).toEqual([3, 2]);
    expect(out[1]!.notes).toBe('touched 1 of the 1 changed file');
  });

  it('returns nothing when no commit belongs to a merged PR', () => {
    expect(buildPrHistory(1, 1, [{ files: ['a.ts'], pulls: [] }])).toEqual([]);
  });
});
