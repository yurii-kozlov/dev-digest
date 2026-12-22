import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCatalogService, createDocIndexer } from '../src/modules/project-context/index.js';
import { FsDocFileSource, type DocFileSource } from '../src/adapters/doc-files/index.js';
import { FakeDocFiles, MockLLMProvider } from '../src/adapters/mocks.js';
import { resolveProjectContextGlobs } from '../src/platform/config.js';
import type { Container } from '../src/platform/container.js';
import type { StudioDoc } from '../src/modules/project-context/application/ports.js';

/** The catalog use cases wired by the module facade over a fake container: no DB, no Docker. */
function world(docFiles: DocFileSource, clonePath = '/clone') {
  const folders: string[] = [];
  const llm = new MockLLMProvider();
  const resolveLlm = vi.fn(async () => llm);
  const embed = vi.fn(async (texts: string[]) => texts.map(() => [1]));
  const store = {
    findRepo: async () => ({ id: 'r', owner: 'o', name: 'n', defaultBranch: 'main', clonePath }),
    listStudioDocs: async () => [],
    listFolders: async () => [],
    insertFolder: async (_ws: string, _repo: string, path: string) => {
      folders.push(path);
    },
    usedByAgentsCounts: async () => new Map<string, number>(),
    getIndexStatus: async () => ({
      state: 'idle' as const,
      indexed_files: 0,
      chunks: 0,
      indexed_at: null,
      error: null,
    }),
    beginIndexing: async () => true,
    indexEntries: async () => new Map<string, string>(),
    replaceDocChunks: async () => {},
    removeDocs: async () => {},
    finishIndexing: vi.fn(async () => {}),
    failIndexing: async () => {},
  };
  const projectContext = resolveProjectContextGlobs(undefined);
  const container = {
    projectContextRepo: store,
    docFiles,
    tokenizer: { count: (s: string) => s.length },
    config: { projectContext, embeddingsEnabled: true },
    jobs: { enqueue: async () => {} },
    llm: resolveLlm,
    embedder: async () => ({ embed }),
  } as unknown as Container;
  return {
    catalog: createCatalogService(container),
    indexer: createDocIndexer(container, { info: () => {}, warn: () => {} }),
    store,
    folders,
    llm,
    resolveLlm,
    embed,
  };
}

const log = { info: () => {} };

describe('CatalogService', () => {
  it.each([
    ['is unavailable', async () => null],
    [
      'fails',
      async () => {
        throw new Error('rg failed');
      },
    ],
  ])('AC-13: coverage is null, not 0, when the code search %s (B-29)', async (_case, search) => {
    const files = new FakeDocFiles({ 'specs/a.md': '`alphaFn`' });
    files.findLiterals = search as () => Promise<never>;

    const res = await world(files).catalog.list('ws', 'r');

    expect(res.docs.map((d) => d.coverage)).toEqual([null]);
  });

  it('AC-1: more than 1,000 matching docs are cut to 1,000 entries and marked truncated (PV-4-4)', async () => {
    const files = new FakeDocFiles(
      Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`specs/d${i}.md`, 'x'])),
    );

    const res = await world(files).catalog.list('ws', 'r');

    expect(res.truncated).toBe(true);
    expect(res.docs).toHaveLength(1000);
  });

  it('NFR-9: listing, coverage and indexing make no chat-completion calls (PV-4-5)', async () => {
    const w = world(
      new FakeDocFiles({ 'specs/a.md': '`alphaFn`', 'src/code.ts': 'alphaFn();' }),
    );

    const res = await w.catalog.list('ws', 'r');
    await w.indexer.run({ workspaceId: 'ws', repoId: 'r' });

    expect(res.docs.map((d) => d.coverage)).toEqual([100]);
    expect(w.store.finishIndexing).toHaveBeenCalledOnce();
    expect(w.embed).toHaveBeenCalled();
    expect(w.resolveLlm).not.toHaveBeenCalled();
    expect(w.llm.calls).toEqual([]);
  });

  it('AC-16: saving a doc whose repo file changed keeps upstream_changed true (B-34)', async () => {
    const files = new FakeDocFiles({ 'specs/a.md': 'upstream v1' });
    const w = world(files);
    let stored: StudioDoc | undefined;
    Object.assign(w.store, {
      getStudioDoc: async () => stored,
      listStudioDocs: async () => (stored ? [stored] : []),
      insertStudioDoc: async (_ws: string, _repo: string, doc: StudioDoc) => {
        stored = doc;
        return true;
      },
      updateStudioDoc: async (_ws: string, _repo: string, doc: StudioDoc) => {
        stored = doc;
        return true;
      },
    });
    const save = (content: string, base_version: string) =>
      w.catalog.save('ws', 'r', { path: 'specs/a.md', content, base_version }, log);

    const first = await save('studio v1', (await w.catalog.content('ws', 'r', 'specs/a.md')).version);
    expect(first.upstream_changed).toBe(false);
    files.files['specs/a.md'] = 'upstream v2';
    const second = await save('studio v2', first.version);

    expect(second.upstream_changed).toBe(true);
    expect((await w.catalog.list('ws', 'r')).docs.map((d) => d.upstream_changed)).toEqual([true]);
  });

  describe('createFolder', () => {
    let base: string;
    let root: string;

    beforeAll(async () => {
      base = await mkdtemp(join(tmpdir(), 'dd-folder-'));
      root = join(base, 'clone');
      await mkdir(join(base, 'outside'));
      await mkdir(join(root, 'specs/inner'), { recursive: true });
      await symlink(join(base, 'outside'), join(root, 'specs/out'));
    });
    afterAll(async () => {
      await rm(base, { recursive: true, force: true });
    });

    const files = new FsDocFileSource({ currentHead: async () => 'head' });

    it.each(['specs/out', 'specs/out/new', 'specs/out/new/deeper'])(
      'AC-6: %s resolves outside the working copy and is invalid_doc_path (PV-4-2)',
      async (path) => {
        const w = world(files, root);

        await expect(w.catalog.createFolder('ws', 'r', path, log)).rejects.toMatchObject({
          code: 'invalid_doc_path',
          statusCode: 422,
        });
        expect(w.folders).toEqual([]);
      },
    );

    it.each(['specs/inner', 'specs/brand/new'])('AC-6: %s inside the working copy is created', async (path) => {
      const w = world(files, root);

      await w.catalog.createFolder('ws', 'r', path, log);

      expect(w.folders).toEqual([path]);
    });
  });
});
