/**
 * Manual resync — `RepoIntelService.resyncRepo`.
 *
 * Resync = fetch latest from origin (advance the clone), THEN delegate to the
 * incremental indexer. These tests assert the WIRING:
 *   - git.sync is called with the repo's `default_branch` before indexing
 *     (a resync, never a re-clone),
 *   - it degrades (never throws) when there's no clone or the fetch fails.
 *
 * The incremental slice itself is covered by indexer-pipeline.test.ts, so the
 * happy path here takes the cheap `sha_unchanged` branch — it exercises the
 * sync→delegate handoff without re-running the parse.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { graphState } from '../src/modules/repo-intel/domain/graph-state.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { acquireRepoTurn } from '../src/modules/repo-intel/index-queue.js';
import { INDEXER_VERSION } from '../src/modules/repo-intel/constants.js';
import type { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';
import type { Container } from '../src/platform/container.js';

interface Basics {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  clonePath: string | null;
}

/** Build a service with a stubbed repository (no DB) + a MockGitClient. */
function makeService(opts: { basics: Basics | null; state?: IndexState | null; git: MockGitClient }) {
  let state = opts.state ?? null;
  const touched = { n: 0 };
  const repo = {
    getRepoBasics: async () => opts.basics,
    tryGetIndexState: async () => state,
    touchIndexState: async () => {
      touched.n += 1;
      if (state) state = { ...state, updatedAt: new Date() };
    },
  } as unknown as RepoIntelRepository;

  const container = {
    git: opts.git,
    db: {}, // never queried — service.repo is overridden below
    depgraph: { buildEdges: async () => [] },
    tokenizer: { count: (text: string) => Math.ceil(text.length / 4) },
  } as unknown as Container;

  const service = new RepoIntelService(container);
  (service as unknown as { repo: RepoIntelRepository }).repo = repo;
  return { service, touched };
}

function stateAt(sha: string): IndexState {
  return {
    repoId: 'r1',
    status: 'full',
    filesIndexed: 3,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: sha,
    indexerVersion: INDEXER_VERSION,
    updatedAt: new Date(),
  };
}

describe('RepoIntelService.resyncRepo', () => {
  it('fetches the default branch, then delegates to the incremental indexer', async () => {
    const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
    const { service, touched } = makeService({
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'develop', clonePath: '/mock/clone' },
      state: stateAt('sha-1'),
      git,
    });

    const result = await service.resyncRepo('r1');

    // Resync advanced the clone against the repo's own default branch…
    expect(git.syncs).toHaveLength(1);
    expect(git.syncs[0]!.branch).toBe('develop');
    // …and the incremental pass ran (sha unchanged → touched, no error).
    expect(result.reason).toBe('sha_unchanged');
    expect(touched.n).toBe(1);
  });

  it('degrades to no_clone WITHOUT fetching when the repo is not cloned', async () => {
    const git = new MockGitClient({});
    const { service } = makeService({
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main', clonePath: null },
      git,
    });

    const result = await service.resyncRepo('r1');

    expect(result.status).toBe('degraded');
    expect(result.reason).toBe('no_clone');
    expect(git.syncs).toHaveLength(0);
  });

  it('degrades to sync_failed (never throws) when the fetch errors', async () => {
    const git = new MockGitClient({});
    git.sync = async () => {
      throw new Error('network down');
    };
    const { service } = makeService({
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main', clonePath: '/mock/clone' },
      git,
    });

    const result = await service.resyncRepo('r1');

    expect(result.status).toBe('degraded');
    expect(result.reason).toMatch(/^sync_failed:/);
  });
});

/**
 * "Re-index" of an index that cannot be used (plan D3, SPEC-06 AC-11, AC-15):
 * a user resync rebuilds it even without a new commit; automatic refresh never.
 */
describe('resync rebuild of an unusable index', () => {
  let clone = '';
  beforeEach(async () => {
    clone = await mkdtemp(join(tmpdir(), 'dd-resync-'));
    await mkdir(join(clone, 'src'));
    await writeFile(join(clone, 'src/a.ts'), 'export const a = 1;\n');
  });
  afterEach(async () => {
    await rm(clone, { recursive: true, force: true });
  });

  type Status = IndexState['status'];
  interface Row {
    status: Status;
    stats: Record<string, unknown>;
    sha?: string;
  }

  /** In-memory index row; the graph state is derived as the real repository does. */
  function setup(row: Row, opts: { graphFails?: boolean; head?: string; diff?: string[] } = {}) {
    const rebuilds = { n: 0 };
    let current: IndexState = {
      ...stateAt(row.sha ?? 'sha-1'),
      status: row.status,
      graph: graphState(row.status, row.stats),
    };
    const repo = {
      getRepoBasics: async () => ({
        id: 'r1',
        owner: 'acme',
        name: 'app',
        defaultBranch: 'main',
        clonePath: clone,
      }),
      tryGetIndexState: async () => current,
      touchIndexState: async () => {},
      advanceSha: async (_id: string, sha: string) => {
        current = { ...current, lastIndexedSha: sha };
      },
      deleteAllForRepo: async () => {
        rebuilds.n += 1;
      },
      upsertIndexState: async (next: {
        status: Status;
        lastIndexedSha: string;
        stats: Record<string, unknown>;
      }) => {
        current = {
          ...current,
          status: next.status,
          lastIndexedSha: next.lastIndexedSha,
          graph: graphState(next.status, next.stats),
        };
      },
      insertSymbols: async () => {},
      insertReferences: async () => {},
      replaceEdges: async () => {},
      resolveReferences: async () => {},
      replaceFileRank: async () => {},
      replaceFileFacts: async () => {},
      getRepoMapCandidates: async () => [],
      deleteRepoMapCache: async () => {},
      putRepoMapCache: async () => {},
    } as unknown as RepoIntelRepository;

    const git = new MockGitClient({ head: opts.head ?? 'sha-1', diffNameOnly: opts.diff ?? [] });
    const container = {
      git,
      db: {},
      depgraph: {
        buildEdges: async () => {
          if (opts.graphFails) throw new Error('cruise failed');
          return [];
        },
      },
      tokenizer: { count: (text: string) => Math.ceil(text.length / 4) },
    } as unknown as Container;
    const service = new RepoIntelService(container);
    (service as unknown as { repo: RepoIntelRepository }).repo = repo;
    return { service, rebuilds, git, state: () => current };
  }

  const older = { status: 'full' as const, stats: { edgesWritten: 0 } };
  const failed = { status: 'partial' as const, stats: { graphFailed: 'x' } };

  it('SPEC-06 AC-11: files that import nothing are rebuilt once for an older index, then never again', async () => {
    const { service, rebuilds, state } = setup(older);

    await service.resyncRepo('r1');
    expect(rebuilds.n).toBe(1);
    expect(state()).toMatchObject({ status: 'full', graph: 'built' });

    expect((await service.resyncRepo('r1')).reason).toBe('sha_unchanged');
    expect(rebuilds.n).toBe(1);
  });

  it('SPEC-06 AC-15: a graph that keeps failing is rebuilt once per click and reports partial', async () => {
    const { service, rebuilds, state } = setup(failed, { graphFails: true });

    await service.resyncRepo('r1');
    await service.resyncRepo('r1');

    expect(rebuilds.n).toBe(2);
    expect(state()).toMatchObject({ status: 'partial', graph: 'failed' });
  });

  it('SPEC-06 AC-11: a row written before the clone finished (no commit) gets one full index', async () => {
    const { service, rebuilds, state } = setup({
      status: 'degraded',
      stats: { reason: 'no_clone' },
      sha: '',
    });

    await service.resyncRepo('r1');

    expect(rebuilds.n).toBe(1);
    expect(state()).toMatchObject({ status: 'full', graph: 'built', lastIndexedSha: 'sha-1' });
  });

  it('SPEC-06 AC-11: a new commit without supported changes still rebuilds an unusable index', async () => {
    const { service, rebuilds } = setup(failed, { head: 'sha-2', diff: ['README.md'] });

    await service.resyncRepo('r1');

    expect(rebuilds.n).toBe(1);
  });

  it('SPEC-06 AC-11: automatic refresh never rebuilds', async () => {
    for (const row of [older, failed, { status: 'degraded' as const, stats: {} }]) {
      const { service, rebuilds } = setup(row);
      expect((await service.refreshIndex('r1')).reason).toBe('sha_unchanged');
      expect(rebuilds.n).toBe(0);
    }
  });

  it('SPEC-06 NFR-3: two re-index requests that wait for the repo run one rebuild', async () => {
    const { service, rebuilds } = setup(failed, { graphFails: true });
    const release = await acquireRepoTurn('r1');

    const both = [service.resyncRepo('r1'), service.resyncRepo('r1')];
    release();
    await Promise.all(both);

    expect(rebuilds.n).toBe(1);
  });

  it('SPEC-06 NFR-3: B-4: a re-index requested after a push during a running one indexes that commit', async () => {
    const { service, state, git } = setup({ status: 'full', stats: { graphBuilt: true } }, {
      diff: ['README.md'],
    });
    let origin = 'sha-2';
    let workingCopy = 'sha-1';
    let open!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const running = new Promise<void>((resolve) => (entered = resolve));
    let syncs = 0;
    git.sync = async () => {
      workingCopy = origin;
      if (++syncs === 1) {
        entered();
        await gate;
      }
      return { head: workingCopy };
    };
    git.currentHead = async () => workingCopy;

    const first = service.resyncRepo('r1');
    await running;
    origin = 'sha-3';
    const second = service.resyncRepo('r1');
    open();
    await Promise.all([first, second]);

    expect(state().lastIndexedSha).toBe('sha-3');
  });
});
