import { describe, it, expect, vi } from 'vitest';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocIndexer } from '../src/modules/project-context/application/indexer.js';
import type {
  DocFiles,
  IndexStore,
  RepoLookup,
  StudioDoc,
  StudioDocStore,
} from '../src/modules/project-context/application/ports.js';
import { FakeDocFiles } from '../src/adapters/mocks.js';
import { FsDocFileSource } from '../src/adapters/doc-files/index.js';
import { resolveProjectContextGlobs } from '../src/platform/config.js';

/** In-memory index + studio store: the state the indexer leaves behind is what we assert. */
function world() {
  const studio = new Map<string, StudioDoc>();
  const chunks = new Map<string, { hash: string; texts: string[]; embedded: boolean }>();
  const status = { state: 'idle' as 'idle' | 'running' | 'failed', error: null as string | null, files: 0 };
  const writes: string[] = [];
  let repoFails = false;

  const repos: RepoLookup = {
    findRepo: async () => {
      if (repoFails) throw new Error('db down');
      return { id: 'r', owner: 'o', name: 'n', defaultBranch: 'main', clonePath: '/clone' };
    },
  };
  const studioStore = {
    listStudioDocs: async () => [...studio.values()],
  } as unknown as StudioDocStore;
  const index: IndexStore = {
    getIndexStatus: async () => ({
      state: status.state,
      indexed_files: status.files,
      chunks: 0,
      indexed_at: null,
      error: status.error,
    }),
    beginIndexing: async () => {
      if (status.state === 'running') return false;
      status.state = 'running';
      status.error = null;
      return true;
    },
    finishIndexing: async (_repo, r) => {
      writes.push('finish');
      status.state = 'idle';
      status.files = r.indexedFiles;
    },
    failIndexing: async (_repo, error) => {
      writes.push('fail');
      status.state = 'failed';
      status.error = error;
    },
    failAllRunning: async () => 0,
    indexEntries: async () => new Map([...chunks].map(([path, c]) => [path, c.hash])),
    replaceDocChunks: async (_ws, _repo, path, _source, hash, list) => {
      writes.push(`chunks:${path}`);
      chunks.set(path, {
        hash,
        texts: list.map((c) => c.text),
        embedded: list.every((c) => c.embedding !== null),
      });
    },
    removeDocs: async (_repo, paths) => {
      for (const p of paths) chunks.delete(p);
    },
  };

  return {
    repos,
    studioStore,
    index,
    status,
    chunks,
    writes,
    save: (path: string, content: string) =>
      studio.set(path, { path, content, version: `v-${content}`, repoHash: null }),
    breakRepoLookup: () => {
      repoFails = true;
    },
  };
}

/** An embedder whose calls stay pending until the test settles them. */
function gatedEmbedder() {
  const calls: { texts: string[]; resolve: () => void; reject: (e: Error) => void }[] = [];
  return {
    calls,
    embed: (texts: string[]) =>
      new Promise<number[][]>((resolve, reject) => {
        calls.push({ texts, resolve: () => resolve(texts.map(() => [1])), reject });
      }),
  };
}

const instantEmbedder = () => ({ embed: vi.fn(async (texts: string[]) => texts.map(() => [1])) });

type Embedder = { embed(texts: string[]): Promise<number[][]> } | null;

function indexer(
  w: ReturnType<typeof world>,
  embedder: () => Embedder,
  files: DocFiles = new FakeDocFiles(),
) {
  return new DocIndexer({
    repos: w.repos,
    studio: w.studioStore,
    index: w.index,
    files,
    tokens: { count: (s) => s.length },
    isDocPath: resolveProjectContextGlobs(undefined).isDocPath,
    embedder: async () => embedder(),
    log: { info: () => {}, warn: () => {} },
  });
}

const job = { workspaceId: 'ws', repoId: 'r' };
const blocked = (g: ReturnType<typeof gatedEmbedder>, n: number) =>
  vi.waitFor(() => expect(g.calls).toHaveLength(n));

describe('DocIndexer', () => {
  it('AC-14: docs stored without vectors are re-embedded once embeddings are enabled, then left alone (B-3)', async () => {
    const w = world();
    w.save('specs/a.md', 'rule');
    const on = instantEmbedder();
    let embedder: Embedder = null;
    const ix = indexer(w, () => embedder);

    await ix.run(job);
    expect(w.chunks.get('specs/a.md')?.embedded).toBe(false);

    embedder = on;
    await ix.run(job);
    expect(w.chunks.get('specs/a.md')?.embedded).toBe(true);

    await ix.run(job);
    expect(on.embed).toHaveBeenCalledTimes(1);
  });

  it('AC-14: a save during a running index triggers a follow-up pass that indexes the new text (B-9)', async () => {
    const w = world();
    w.save('specs/a.md', 'old text');
    const g = gatedEmbedder();
    const ix = indexer(w, () => g);

    const first = ix.run(job);
    await blocked(g, 1);
    w.save('specs/a.md', 'new text');
    await ix.run(job); // the save's job: finds a run in progress
    expect(g.calls).toHaveLength(1);

    g.calls[0]!.resolve();
    await blocked(g, 2);
    g.calls[1]!.resolve();
    await first;

    expect(w.chunks.get('specs/a.md')?.texts).toEqual(['new text']);
    expect(w.status.state).toBe('idle');
  });

  it('AC-15: a run that fails does not re-run by itself; the next run indexes the text saved meanwhile (B-16)', async () => {
    const w = world();
    w.save('specs/a.md', 'old text');
    const g = gatedEmbedder();
    const ix = indexer(w, () => g);

    const first = ix.run(job);
    await blocked(g, 1);
    w.save('specs/a.md', 'new text');
    await ix.run(job);
    g.calls[0]!.reject(new Error('embedding provider unavailable'));
    await first;

    expect(g.calls).toHaveLength(1);
    expect(w.status).toMatchObject({ state: 'failed', error: 'embedding provider unavailable' });

    const next = ix.run(job);
    await blocked(g, 2);
    g.calls[1]!.resolve();
    await next;
    expect(w.chunks.get('specs/a.md')?.texts).toEqual(['new text']);
  });

  it('NFR-2: a refresh-claimed run whose repo lookup throws ends as failed, not running (B-10)', async () => {
    const w = world();
    const ix = indexer(w, () => null);
    w.status.state = 'running';
    w.breakRepoLookup();

    await ix.run({ ...job, claimed: true });

    expect(w.status).toMatchObject({ state: 'failed', error: 'db down' });
  });

  it('NFR-2/NFR-6: an unclaimed run that fails leaves the running run its token, so it finishes (B-25)', async () => {
    const w = world();
    w.save('specs/a.md', 'rule');
    const g = gatedEmbedder();
    const ix = indexer(w, () => g);

    const first = ix.run(job);
    await blocked(g, 1);
    w.breakRepoLookup();
    await ix.run(job);
    expect(w.status.state).toBe('running');

    g.calls[0]!.resolve();
    await first;

    expect(w.writes).toEqual(['chunks:specs/a.md', 'finish']);
    expect(w.status.state).toBe('idle');
  });

  it.each(['resolves', 'rejects'] as const)(
    'NFR-6: a superseded run writes nothing when its pending embedding %s (B-4, B-11)',
    async (outcome) => {
      const w = world();
      w.save('specs/a.md', 'old text');
      const g = gatedEmbedder();
      let embedder: Embedder = g;
      const ix = indexer(w, () => embedder);

      const stale = ix.run(job);
      await blocked(g, 1);
      // A retry (claimed) supersedes the stuck run and completes with newer text.
      w.save('specs/a.md', 'new text');
      embedder = instantEmbedder();
      await ix.run({ ...job, claimed: true });
      const writesAfterNewer = [...w.writes];

      if (outcome === 'resolves') g.calls[0]!.resolve();
      else g.calls[0]!.reject(new Error('late failure'));
      await stale;

      expect(w.writes).toEqual(writesAfterNewer);
      expect(w.chunks.get('specs/a.md')?.texts).toEqual(['new text']);
      expect(w.status.state).toBe('idle');
    },
  );
});

/** chmod 000 does not stop root from reading. */
const isRoot = process.getuid?.() === 0;

describe('DocIndexer pruning', () => {
  const two = () => new FakeDocFiles({ 'specs/a.md': 'a', 'specs/b.md': 'b' });

  it('AC-14: a complete listing prunes a deleted doc (B-32)', async () => {
    const w = world();
    const files = two();
    const ix = indexer(w, () => null, files);
    await ix.run(job);

    delete files.files['specs/b.md'];
    await ix.run(job);

    expect([...w.chunks.keys()]).toEqual(['specs/a.md']);
  });

  it('AC-14/NFR-2: a partial listing removes no chunks and still indexes what was found (B-32)', async () => {
    const w = world();
    const files = two();
    const ix = indexer(w, () => null, files);
    await ix.run(job);
    const remove = vi.spyOn(w.index, 'removeDocs');

    files.files = { 'specs/a.md': 'a changed' };
    files.complete = false;
    await ix.run(job);

    expect(remove).not.toHaveBeenCalled();
    expect(w.chunks.get('specs/a.md')?.texts).toEqual(['a changed']);
    expect(w.chunks.has('specs/b.md')).toBe(true);
    expect(w.status.state).toBe('idle');
  });

  it('NFR-2: an unreadable doc keeps its chunks, a doc read as missing is pruned (B-33)', async () => {
    const w = world();
    const files = two();
    const ix = indexer(w, () => null, files);
    await ix.run(job);

    files.files['specs/a.md'] = { status: 'unreadable' };
    files.files['specs/b.md'] = { status: 'missing' };
    await ix.run(job);

    expect([...w.chunks.keys()]).toEqual(['specs/a.md']);
  });

  it.skipIf(isRoot)('NFR-2: a listing that fails with no output ends the run failed, nothing pruned (B-32)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dd-nolist-'));
    await mkdir(join(root, 'specs'));
    await writeFile(join(root, 'specs/a.md'), 'a');
    await chmod(join(root, 'specs'), 0o000);
    try {
      const w = world();
      await indexer(w, () => null, two()).run(job);
      const remove = vi.spyOn(w.index, 'removeDocs');
      const source = new FsDocFileSource({ currentHead: async () => 'head' }, { warn: () => {} });

      await indexer(w, () => null, source).run(job);

      expect(w.status.state).toBe('failed');
      expect(remove).not.toHaveBeenCalled();
      expect([...w.chunks.keys()].sort()).toEqual(['specs/a.md', 'specs/b.md']);
    } finally {
      await chmod(join(root, 'specs'), 0o700);
      await rm(root, { recursive: true, force: true });
    }
  });
});
