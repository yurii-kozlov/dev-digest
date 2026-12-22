import { describe, it, expect } from 'vitest';
import { docTypeOf } from '../src/modules/project-context/domain/doc-type.js';
import { validateDocPath } from '../src/modules/project-context/domain/paths.js';
import { validateDocContent } from '../src/modules/project-context/domain/content.js';
import { coveragePercent, extractCodeRefs } from '../src/modules/project-context/domain/coverage.js';
import { applyBudget, orderEffectiveDocs } from '../src/modules/project-context/domain/effective-docs.js';
import { chunkDoc } from '../src/modules/project-context/domain/chunking.js';
import { resolveProjectContextGlobs } from '../src/platform/config.js';

const { isDocPath } = resolveProjectContextGlobs(undefined);

describe('project context domain rules', () => {
  it('AC-2: the type is the type folder nearest to the file', () => {
    expect(docTypeOf('docs/specs/a.md')).toBe('specs');
    expect(docTypeOf('specs/docs/a.md')).toBe('docs');
    expect(docTypeOf('insights/2026/a.md')).toBe('insights');
  });

  it('AC-6: traversal, absolute, .git, NUL, backslash and non-matching paths are rejected', () => {
    for (const path of [
      '../../etc/passwd',
      'specs/../../x.md',
      '/etc/x.md',
      '.git/hooks/x.md',
      'src/x.md',
      'node_modules/p/docs/a.md',
      'specs/a\0.md',
      'specs\\a.md',
      `specs/${'a'.repeat(510)}.md`,
    ]) {
      expect(validateDocPath(path, isDocPath).ok, path).toBe(false);
    }
    expect(validateDocPath('specs/my rules é.md', isDocPath).ok).toBe(true);
  });

  it('AC-11: NUL bytes, lone surrogates and non-.md paths are invalid_doc_content', () => {
    for (const [path, content] of [
      ['specs/a.md', 'a\0b'],
      ['specs/a.md', 'broken \ud800 pair'],
      ['specs/a.txt', 'fine'],
    ] as const) {
      expect(validateDocContent(path, content), path).toMatchObject({ ok: false, code: 'invalid_doc_content' });
    }
    expect(validateDocContent('specs/a.md', 'emoji pair \ud83d\ude00')).toMatchObject({ ok: true });
  });

  it('NFR-5: content of exactly 256 KB is accepted, one byte more is doc_too_large', () => {
    expect(validateDocContent('specs/a.md', 'a'.repeat(262_144))).toEqual({ ok: true, bytes: 262_144 });
    expect(validateDocContent('specs/a.md', 'a'.repeat(262_145))).toMatchObject({
      ok: false,
      code: 'doc_too_large',
    });
  });

  it('AC-13: coverage is the found share rounded down, and null without code references', () => {
    expect(coveragePercent(3, 4)).toBe(75);
    expect(coveragePercent(2, 3)).toBe(66);
    expect(coveragePercent(0, 0)).toBeNull();
  });

  it('AC-13: code references are the distinct inline spans, with globs reduced to their longest literal part', () => {
    const md = [
      'Use `rateLimit` and `rateLimit` again, see `src/modules/*.ts`.',
      '```ts',
      'const notAReference = `inside_fence`;',
      '```',
    ].join('\n');

    expect(extractCodeRefs(md).sort()).toEqual(['rateLimit', 'src/modules/']);
    expect(extractCodeRefs('No code here.')).toEqual([]);
  });

  it("AC-12: a path on the agent and a skill appears once, at the agent's position; skills follow in order", () => {
    const docs = orderEffectiveDocs(
      ['specs/b.md', 'specs/a.md'],
      [
        { name: 'one', paths: ['specs/a.md', 'docs/c.md'] },
        { name: 'two', paths: ['docs/c.md', 'docs/d.md'] },
      ],
    );

    expect(docs).toEqual([
      { path: 'specs/b.md', origin: 'agent', skillName: null },
      { path: 'specs/a.md', origin: 'agent', skillName: null },
      { path: 'docs/c.md', origin: 'skill', skillName: 'one' },
      { path: 'docs/d.md', origin: 'skill', skillName: 'two' },
    ]);
  });

  it('AC-14: a doc that would exceed the budget is excluded while a later smaller one still fits', () => {
    const result = applyBudget([{ tokens: 60 }, { tokens: 60 }, { tokens: 40 }], 100);

    expect(result.map((r) => r.included)).toEqual([true, false, true]);
  });

  it('NFR-5: chunks split by heading and never exceed 800 tokens, without losing text', () => {
    const count = (s: string) => Math.ceil(s.length / 4);
    const long = Array.from({ length: 400 }, (_, i) => `line ${i} of the rules`).join('\n');
    const chunks = chunkDoc(`# Intro\nshort\n\n## Rules\n${long}\n\n## Wall\n${'x'.repeat(10_000)}`, count);

    expect(chunks.every((c) => c.tokens <= 800)).toBe(true);
    expect(chunks[0]).toMatchObject({ heading: 'Intro', text: '# Intro\nshort' });
    const rules = chunks.filter((c) => c.heading === 'Rules').map((c) => c.text).join('\n');
    expect(rules).toContain('line 0 of the rules');
    expect(rules).toContain('line 399 of the rules');
    const wall = chunks.filter((c) => c.heading === 'Wall').map((c) => c.text).join('');
    expect(wall.match(/x/g)).toHaveLength(10_000);
  });
});
