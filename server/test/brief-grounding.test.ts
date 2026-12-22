/** PR brief grounding (SPEC-08 "Grounding rules", AC-4, AC-5, NFR-7). Pure. */
import { describe, it, expect } from 'vitest';
import { groundBrief, type BriefAnswer } from '../src/modules/brief/domain/grounding.js';
import { changedRanges } from '../src/modules/brief/domain/ranges.js';
import { collectFacts, type BriefSources } from '../src/modules/brief/domain/input.js';
import { buildBriefPrompt } from '../src/modules/brief/domain/prompt.js';

const FILES = [
  {
    path: 'src/a.ts',
    ranges: [
      { start: 12, end: 18 },
      { start: 40, end: 52 },
    ],
  },
  { path: 'src/binary.png', ranges: [] },
];
const CALLERS = [{ file: 'src/caller.ts', line: 30 }];

const risk = (file_refs: string[], over: Partial<BriefAnswer['risks'][number]> = {}) => ({
  kind: 'behaviour',
  title: 'title',
  explanation: 'explanation',
  severity: 'medium' as const,
  file_refs,
  ...over,
});
const focus = (file: string, line: number, reason = 'why') => ({ file, line, reason });
const ground = (answer: Partial<BriefAnswer>) =>
  groundBrief({ summary: 's', risks: [], review_focus: [], ...answer }, FILES, CALLERS);

describe('groundBrief', () => {
  it('AC-4: an invented path is removed from a risk, and a risk without a known file is left out', () => {
    const out = ground({
      risks: [risk(['src/invented.ts', 'src/a.ts'], { title: 'kept' }), risk(['src/nope.ts'])],
      review_focus: [focus('src/invented.ts', 12)],
    });
    expect(out.risks.map((r) => [r.title, r.file_refs])).toEqual([['kept', ['src/a.ts']]]);
    expect(out.review_focus).toEqual([]);
    expect(out.dropped).toEqual({ risks: 1, file_refs: 2, review_focus: 1 });
  });

  it('AC-4: a path matches only when identical', () => {
    const out = ground({ risks: [risk(['a.ts', './src/a.ts', 'SRC/A.ts', 'src/a.tsx'])] });
    expect(out.risks).toEqual([]);
  });

  it('AC-4: a caller file outside the PR is known', () => {
    const out = ground({
      risks: [risk(['src/caller.ts'])],
      review_focus: [focus('src/caller.ts', 999)],
    });
    expect(out.risks[0]!.file_refs).toEqual(['src/caller.ts']);
    expect(out.review_focus).toEqual([focus('src/caller.ts', 30)]);
  });

  it('AC-4: a trailing :line or :line-line is removed before matching', () => {
    const out = ground({
      risks: [risk(['src/a.ts:12-18', 'src/a.ts:40', 'src/a.ts'])],
      review_focus: [focus('src/a.ts:12-18', 13)],
    });
    expect(out.risks[0]!.file_refs).toEqual(['src/a.ts']);
    expect(out.review_focus).toEqual([focus('src/a.ts', 13)]);
  });

  it.each([
    [900, 52],
    [1, 12],
    [15, 15],
    [20, 18],
    [39, 40],
    [29, 18],
  ])('AC-5: line %i in ranges 12-18 and 40-52 becomes %i', (line, expected) => {
    const out = ground({ review_focus: [focus('src/a.ts', line)] });
    expect(out.review_focus.map((f) => f.line)).toEqual([expected]);
  });

  it('AC-5: on a tie the lower line wins', () => {
    const out = ground({ review_focus: [focus('src/a.ts', 29)] });
    const tie = groundBrief(
      { summary: '', risks: [], review_focus: [focus('x', 15)] },
      [{ path: 'x', ranges: [{ start: 20, end: 25 }, { start: 5, end: 10 }] }],
      [],
    );
    expect(tie.review_focus[0]!.line).toBe(10);
    expect(out.review_focus[0]!.line).toBe(18);
  });

  it('EC-8: a file without patch text stays in a risk and is left out of the review focus', () => {
    const out = ground({
      risks: [risk(['src/binary.png'])],
      review_focus: [focus('src/binary.png', 1)],
    });
    expect(out.risks[0]!.file_refs).toEqual(['src/binary.png']);
    expect(out.review_focus).toEqual([]);
    expect(out.dropped.review_focus).toBe(1);
  });

  it('EC-10: a hunk that only deletes lines gives the line of the deletion', () => {
    const ranges = changedRanges('@@ -10,3 +9,0 @@\n-a\n-b\n-c');
    expect(ranges).toEqual([{ start: 9, end: 9 }]);
    const out = groundBrief(
      { summary: '', risks: [], review_focus: [focus('d.ts', 400)] },
      [{ path: 'd.ts', ranges }],
      [],
    );
    expect(out.review_focus).toEqual([focus('d.ts', 9)]);
  });

  it('AC-5: a hunk starting at line 0 gives line 1', () => {
    expect(changedRanges('@@ -1 +0,0 @@\n-gone')).toEqual([{ start: 1, end: 1 }]);
  });

  it('keeps the first of items with the same file and line, in the model order', () => {
    const out = ground({
      review_focus: [
        focus('src/a.ts', 45, 'first'),
        focus('src/a.ts', 900, 'clamps to 52'),
        focus('src/a.ts', 52, 'same as the clamped one'),
        focus('src/a.ts', 45, 'duplicate'),
        focus('src/a.ts', 13, 'last'),
      ],
    });
    expect(out.review_focus).toEqual([
      focus('src/a.ts', 45, 'first'),
      focus('src/a.ts', 52, 'clamps to 52'),
      focus('src/a.ts', 13, 'last'),
    ]);
    expect(out.dropped.review_focus).toBe(2);
  });

  it('EC-9: when every item is left out, the lists are empty and the summary stays', () => {
    const out = ground({
      summary: 'still here',
      risks: [risk(['no.ts']), risk([])],
      review_focus: [focus('no.ts', 1)],
    });
    expect(out).toMatchObject({ summary: 'still here', risks: [], review_focus: [] });
    expect(out.dropped).toMatchObject({ risks: 2, review_focus: 1 });
  });

  it('EC-17: a file and a caller cut from the model input are still accepted', () => {
    const sources: BriefSources = {
      number: 1,
      title: 't',
      body: null,
      headSha: 'h',
      source: 'github',
      filesCount: 40,
      files: Array.from({ length: 40 }, (_, i) => ({
        path: `src/f${String(i).padStart(2, '0')}.ts`,
        role: 'core' as const,
        additions: 100 - i,
        deletions: 0,
        patch: '@@ -1,2 +1,2 @@\n+x',
      })),
      commits: [{ sha: 'h' }],
      issue: null,
      intent: null,
      blast: {
        changed_symbols: [],
        summary: 's',
        degraded: false,
        downstream: [
          {
            symbol: 'x',
            endpoints_affected: [],
            crons_affected: [],
            callers: Array.from({ length: 70 }, (_, i) => ({ name: 'n', file: `c/${i}.ts`, line: 5 })),
          },
        ],
      },
      docs: [],
    };
    const facts = collectFacts(sources);
    const prompt = buildBriefPrompt(facts, 1, (s) => s.length);
    expect(prompt.user).not.toContain('src/f39.ts');
    expect(prompt.user).not.toContain('c/69.ts');

    const out = groundBrief(
      {
        summary: '',
        risks: [risk(['src/f39.ts', 'c/69.ts'])],
        review_focus: [focus('src/f39.ts', 2), focus('c/69.ts', 5)],
      },
      facts.files,
      facts.blast.allCallers,
    );
    expect(out.risks[0]!.file_refs).toEqual(['src/f39.ts', 'c/69.ts']);
    expect(out.review_focus).toEqual([focus('src/f39.ts', 2), focus('c/69.ts', 5)]);
  });

  it('NFR-7: an oversized answer is shortened and capped, not rejected', () => {
    const long = 'x'.repeat(2000);
    const out = ground({
      summary: long,
      risks: Array.from({ length: 9 }, (_, i) =>
        risk(['src/a.ts'], { kind: long, title: `${i}${long}`, explanation: long }),
      ),
      review_focus: Array.from({ length: 7 }, (_, i) => focus('src/a.ts', 40 + i, long)),
    });
    expect(out.summary).toHaveLength(600);
    expect(out.risks).toHaveLength(6);
    expect(out.risks.map((r) => r.title[0])).toEqual(['0', '1', '2', '3', '4', '5']);
    expect([out.risks[0]!.kind, out.risks[0]!.title, out.risks[0]!.explanation].map((s) => s.length)).toEqual([
      120, 120, 600,
    ]);
    expect(out.review_focus).toHaveLength(6);
    expect(out.review_focus[0]!.reason).toHaveLength(200);
    expect(out.dropped).toEqual({ risks: 3, file_refs: 0, review_focus: 1 });
  });

  it('NFR-7: the limits apply after grounding, so unknown items do not use up the six places', () => {
    const out = ground({
      risks: [...Array.from({ length: 6 }, () => risk(['no.ts'])), risk(['src/a.ts'])],
      review_focus: [...Array.from({ length: 6 }, () => focus('no.ts', 1)), focus('src/a.ts', 12)],
    });
    expect(out.risks).toHaveLength(1);
    expect(out.review_focus).toHaveLength(1);
  });
});
