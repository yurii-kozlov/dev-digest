/**
 * The documents of all enabled agents for the PR brief (SPEC-08 "Model input",
 * AC-2, EC-4), through the facade with a fake container.
 */
import { describe, it, expect } from 'vitest';
import { resolveAttachedDocs, type AttachedDocsAgent } from '../src/modules/project-context/index.js';
import { FakeDocFiles } from '../src/adapters/mocks.js';
import { resolveProjectContextGlobs } from '../src/platform/config.js';
import type { Container } from '../src/platform/container.js';

function container(opts: {
  agents?: Record<string, string[]>;
  skills?: Record<string, string[]>;
  files?: ConstructorParameters<typeof FakeDocFiles>[0];
  studio?: Record<string, string>;
  clonePath?: string | null;
  linkError?: Error;
}): Container {
  return {
    projectContextRepo: {
      findRepo: async () => ({
        id: 'r',
        owner: 'o',
        name: 'n',
        defaultBranch: 'main',
        clonePath: opts.clonePath === undefined ? '/clone' : opts.clonePath,
      }),
      getStudioDoc: async (_ws: string, _repo: string, path: string) => {
        const content = opts.studio?.[path];
        return content === undefined ? undefined : { path, content, version: 'v', repoHash: null };
      },
      agentLinks: async (_ws: string, id: string) => {
        if (opts.linkError) throw opts.linkError;
        return opts.agents?.[id] ?? [];
      },
      linksForSkills: async (_ws: string, ids: string[]) =>
        new Map(ids.map((id) => [id, opts.skills?.[id] ?? []])),
    },
    docFiles: new FakeDocFiles(opts.files ?? {}),
    tokenizer: { count: (s: string) => s.length },
    config: { projectContext: resolveProjectContextGlobs(undefined) },
  } as unknown as Container;
}

const agent = (id: string, name: string, skills: string[] = []): AttachedDocsAgent => ({
  id,
  name,
  skills: skills.map((s) => ({ id: s, name: s })),
});

const resolve = (c: Container, agents: AttachedDocsAgent[]) =>
  resolveAttachedDocs(c, { workspaceId: 'ws', repoId: 'r', agents });

describe('resolveAttachedDocs', () => {
  it('AC-2: agents by name, their own documents before skill documents, each path once', async () => {
    const c = container({
      agents: { z: ['specs/z.md', 'specs/shared.md'], a: ['specs/a.md'] },
      skills: { s1: ['specs/shared.md', 'docs/skill.md', 'specs/a.md'] },
      files: { 'specs/a.md': 'A', 'specs/z.md': 'Z', 'specs/shared.md': 'S', 'docs/skill.md': 'K' },
    });

    const docs = await resolve(c, [agent('z', 'Zed'), agent('a', 'Alpha', ['s1'])]);

    expect(docs).toEqual(
      [
        ['specs/a.md', 'A'],
        ['specs/shared.md', 'S'],
        ['docs/skill.md', 'K'],
        ['specs/z.md', 'Z'],
      ].map(([path, content]) => ({ path, content, status: 'included', tokens: 1 })),
    );
  });

  it('AC-2: no budget is applied to the collected documents', async () => {
    const c = container({
      agents: { a: ['specs/big.md', 'specs/big2.md'] },
      files: { 'specs/big.md': 'x'.repeat(20_000), 'specs/big2.md': 'y'.repeat(20_000) },
    });
    const docs = await resolve(c, [agent('a', 'A')]);
    expect(docs.map((d) => [d.status, d.tokens])).toEqual([
      ['included', 20_000],
      ['included', 20_000],
    ]);
  });

  it('EC-4: agents without attached documents give an empty list', async () => {
    expect(await resolve(container({}), [agent('a', 'A', ['s1'])])).toEqual([]);
    expect(await resolve(container({}), [])).toEqual([]);
  });

  it('AC-9: a document that cannot be read is listed with its status and no content', async () => {
    const c = container({
      agents: { a: ['specs/ok.md', 'specs/broken.md', 'specs/gone.md'] },
      files: { 'specs/ok.md': 'ok', 'specs/broken.md': { status: 'unreadable' } },
    });
    const docs = await resolve(c, [agent('a', 'A')]);
    expect(docs.map((d) => [d.path, d.status, d.content])).toEqual([
      ['specs/ok.md', 'included', 'ok'],
      ['specs/broken.md', 'unreadable', ''],
      ['specs/gone.md', 'missing', ''],
    ]);
  });

  it('AC-2: a repo that is not cloned still supplies the studio document', async () => {
    const c = container({
      agents: { a: ['specs/studio.md', 'specs/repo.md'] },
      studio: { 'specs/studio.md': 'from the studio' },
      files: { 'specs/repo.md': 'never read' },
      clonePath: null,
    });
    const docs = await resolve(c, [agent('a', 'A')]);
    expect(docs.map((d) => [d.path, d.status, d.content])).toEqual([
      ['specs/studio.md', 'included', 'from the studio'],
      ['specs/repo.md', 'missing', ''],
    ]);
  });

  it('AC-9: a failed link lookup throws instead of returning "no documents"', async () => {
    const c = container({ linkError: new Error('db down') });
    await expect(resolve(c, [agent('a', 'A')])).rejects.toThrow('db down');
  });
});
