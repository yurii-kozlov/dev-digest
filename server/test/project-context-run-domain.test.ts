import { describe, it, expect } from 'vitest';
import { RunContextService, type RunContextDeps } from '../src/modules/project-context/application/run-context.service.js';
import { FakeDocFiles } from '../src/adapters/mocks.js';
import { resolveProjectContextGlobs } from '../src/platform/config.js';

/**
 * The run's project-context resolution with fakes. One token = one character,
 * so budget fixtures are exact.
 */
function service(opts: {
  agent?: string[];
  skills?: Record<string, string[]>;
  files?: ConstructorParameters<typeof FakeDocFiles>[0];
  studio?: Record<string, string>;
  clonePath?: string | null;
}) {
  const deps: RunContextDeps = {
    repos: {
      findRepo: async () => ({
        id: 'r',
        owner: 'o',
        name: 'n',
        defaultBranch: 'main',
        clonePath: opts.clonePath === undefined ? '/clone' : opts.clonePath,
      }),
    },
    studio: {
      getStudioDoc: async (_ws, _repo, path) => {
        const content = opts.studio?.[path];
        return content === undefined ? undefined : { path, content, version: 'v', repoHash: null };
      },
    },
    links: {
      agentLinks: async () => opts.agent ?? [],
      linksForSkills: async (_ws, ids) => new Map(ids.map((id) => [id, opts.skills?.[id] ?? []])),
    },
    files: new FakeDocFiles(opts.files ?? {}),
    tokens: { count: (s) => s.length },
    isDocPath: resolveProjectContextGlobs(undefined).isDocPath,
  };
  return new RunContextService(deps);
}

const skills = [
  { id: 's1', name: 'first' },
  { id: 's2', name: 'second' },
];

describe('RunContextService', () => {
  it("AC-12: agent docs come first, then each skill's in skill order, each path once", async () => {
    const res = await service({
      agent: ['specs/b.md', 'specs/a.md'],
      skills: { s1: ['specs/a.md', 'docs/c.md'], s2: ['docs/d.md', 'docs/c.md'] },
      files: { 'specs/a.md': 'A', 'specs/b.md': 'B', 'docs/c.md': 'C', 'docs/d.md': 'D' },
    }).resolve('ws', 'r', 'agent', skills);

    expect(res.specsRead).toEqual(['specs/b.md', 'specs/a.md', 'docs/c.md', 'docs/d.md']);
    expect(res.docs.map((d) => d.content)).toEqual(['B', 'A', 'C', 'D']);
    expect(res.detail.map((d) => [d.origin, d.skill_name])).toEqual([
      ['agent', null],
      ['agent', null],
      ['skill', 'first'],
      ['skill', 'second'],
    ]);
  });

  it('AC-14: a doc that would exceed 16,000 tokens is over_budget and left out of the prompt', async () => {
    const res = await service({
      agent: ['specs/a.md', 'specs/b.md', 'specs/c.md'],
      files: { 'specs/a.md': 'a'.repeat(9_000), 'specs/b.md': 'b'.repeat(9_000), 'specs/c.md': 'c'.repeat(100) },
    }).resolve('ws', 'r', 'agent', []);

    expect(res.detail.map((d) => [d.path, d.status])).toEqual([
      ['specs/a.md', 'included'],
      ['specs/b.md', 'over_budget'],
      ['specs/c.md', 'included'],
    ]);
    expect(res.specsRead).toEqual(['specs/a.md', 'specs/c.md']);
    expect(res.tokens).toBe(9_100);
  });

  it('AC-13: each unreadable doc is recorded with its status and the run context still resolves', async () => {
    const res = await service({
      agent: ['specs/ok.md', 'specs/gone.md', 'specs/big.md', 'specs/bin.md', 'specs/link.md', 'src/x.md'],
      files: {
        'specs/ok.md': 'fine',
        'specs/big.md': { status: 'too_large', bytes: 400_000 },
        'specs/bin.md': { status: 'unreadable' },
        'specs/link.md': { status: 'invalid_path' },
        'src/x.md': 'outside the globs',
      },
    }).resolve('ws', 'r', 'agent', []);

    expect(res.detail.map((d) => d.status)).toEqual([
      'included',
      'missing',
      'too_large',
      'unreadable',
      'invalid_path',
      'invalid_path',
    ]);
    expect(res.docs).toEqual([{ path: 'specs/ok.md', type: 'specs', content: 'fine' }]);
  });

  it('NFR-7: the log line counts included docs and tokens and names skipped paths, without any text', async () => {
    const res = await service({
      agent: ['specs/ok.md', 'specs/gone.md'],
      files: { 'specs/ok.md': 'SECRET-TEXT' },
    }).resolve('ws', 'r', 'agent', []);

    expect(res.logLine).toContain('1 doc(s) included, 11 token(s)');
    expect(res.logLine).toContain('specs/gone.md:missing');
    expect(res.logLine).not.toContain('SECRET-TEXT');
  });

  it('AC-11: studio-saved text wins, and is included even when the repo has no working copy (B-6)', async () => {
    const res = await service({
      agent: ['specs/studio.md', 'specs/repo.md'],
      studio: { 'specs/studio.md': 'from studio' },
      files: { 'specs/studio.md': 'from repo', 'specs/repo.md': 'repo only' },
      clonePath: null,
    }).resolve('ws', 'r', 'agent', []);

    expect(res.docs.map((d) => d.content)).toEqual(['from studio']);
    expect(res.detail.map((d) => d.status)).toEqual(['included', 'missing']);
  });

  it('NFR-9: an agent without effective docs adds nothing to the prompt or the trace', async () => {
    const res = await service({}).resolve('ws', 'r', 'agent', skills);

    expect(res).toEqual({ docs: [], detail: [], specsRead: [], tokens: 0, logLine: '' });
  });
});
