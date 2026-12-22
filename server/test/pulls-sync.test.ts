import { describe, it, expect } from 'vitest';
import type { GitHubClient, PrDetail, PrMeta } from '@devdigest/shared';
import { PullSyncService } from '../src/modules/pulls/service.js';
import type {
  PullDiffStats,
  PullLookup,
  PullMissingStats,
  PullRepoRef,
  PullStore,
  StoredPull,
} from '../src/modules/pulls/ports.js';
import { DIFF_STATS_BACKFILL_LIMIT } from '../src/modules/pulls/constants.js';
import { NotFoundError } from '../src/platform/errors.js';

const REPO: PullRepoRef = { id: 'repo-1', owner: 'acme', name: 'api' };

function pr(number: number): PrMeta {
  return {
    id: `gh-${number}`,
    number,
    title: `PR ${number}`,
    author: 'dev',
    branch: `feat-${number}`,
    base: 'main',
    head_sha: `sha${number}`,
    additions: 0,
    deletions: 0,
    files_count: 0,
    status: 'open',
    opened_at: null,
    updated_at: null,
  } as PrMeta;
}

class FakeStore implements PullStore {
  upserts: Array<{ workspaceId: string; repoId: string; numbers: number[] }> = [];
  statsUpdates: Array<{ id: string; stats: PullDiffStats }> = [];
  polled: Array<{ repoId: string; at: Date }> = [];
  missing: PullMissingStats[] = [];
  found: Array<{ workspaceId: string; repoId: string; number: number }> = [];
  byNumber = new Map<number, PrMeta>();
  constructor(private repo: PullRepoRef | undefined = REPO) {}
  async findByNumber(workspaceId: string, repoId: string, number: number) {
    this.found.push({ workspaceId, repoId, number });
    return this.byNumber.get(number);
  }
  async findRepo(_ws: string, repoId: string) {
    return this.repo && this.repo.id === repoId ? this.repo : undefined;
  }
  async upsertFromGitHub(workspaceId: string, repoId: string, pulls: PrMeta[]) {
    this.upserts.push({ workspaceId, repoId, numbers: pulls.map((p) => p.number) });
  }
  async listMissingDiffStats(_repoId: string, limit: number) {
    return this.missing.slice(0, limit);
  }
  async updateDiffStats(id: string, stats: PullDiffStats) {
    this.statsUpdates.push({ id, stats });
  }
  async markPolled(repoId: string, at: Date) {
    this.polled.push({ repoId, at });
  }
  stored = new Map<string, StoredPull>();
  saved: Array<{ prId: string; detail: PrDetail }> = [];
  saveError?: Error;
  async findLookup(_ws: string, prId: string): Promise<PullLookup | undefined> {
    const found = this.stored.get(prId);
    return found && { repo: found.repo, headSha: found.detail.head_sha };
  }
  async findDetail(_ws: string, prId: string) {
    return this.stored.get(prId);
  }
  async saveDetail(prId: string, detail: PrDetail) {
    if (this.saveError) throw this.saveError;
    this.saved.push({ prId, detail });
  }
}

function fakeGitHub(opts: { list?: PrMeta[]; listError?: Error; detailError?: Set<number> } = {}) {
  return {
    listPullRequests: async () => {
      if (opts.listError) throw opts.listError;
      return opts.list ?? [];
    },
    getPullRequest: async (_repo: unknown, n: number) => {
      if (opts.detailError?.has(n)) throw new Error('detail failed');
      return { additions: n, deletions: 1, files_count: 2 };
    },
  } as unknown as GitHubClient;
}

const silentLog = () => {
  const warnings: string[] = [];
  return { warnings, warn: (_obj: object, msg: string) => void warnings.push(msg) };
};

describe('PullSyncService', () => {
  it('findRepo throws NotFoundError for a repo outside the workspace', async () => {
    const svc = new PullSyncService({ pulls: new FakeStore(undefined), github: async () => fakeGitHub() });
    await expect(svc.findRepo('ws', 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('getByNumber returns the stored PR, looked up by the resolved repo id and number', async () => {
    const store = new FakeStore();
    store.byNumber.set(7, pr(7));
    const svc = new PullSyncService({ pulls: store, github: async () => fakeGitHub() });
    await expect(svc.getByNumber('ws', REPO.id, 7)).resolves.toEqual(pr(7));
    expect(store.found).toEqual([{ workspaceId: 'ws', repoId: REPO.id, number: 7 }]);
  });

  it('getByNumber throws "Repo not found" for an unknown repo without querying PRs', async () => {
    const store = new FakeStore(undefined);
    const svc = new PullSyncService({ pulls: store, github: async () => fakeGitHub() });
    const err = await svc.getByNumber('ws', 'nope', 7).catch((e) => e);
    expect(err).toBeInstanceOf(NotFoundError);
    expect(err.message).toBe('Repo not found');
    expect(store.found).toHaveLength(0);
  });

  it('getByNumber throws "Pull request not found" when the repo exists but the PR does not', async () => {
    const svc = new PullSyncService({ pulls: new FakeStore(), github: async () => fakeGitHub() });
    const err = await svc.getByNumber('ws', REPO.id, 99).catch((e) => e);
    expect(err).toBeInstanceOf(NotFoundError);
    expect(err.message).toBe('Pull request not found');
  });

  it('poll upserts the GitHub list, stamps last_polled_at and reports the count', async () => {
    const store = new FakeStore();
    const now = new Date('2026-12-01T00:00:00Z');
    const svc = new PullSyncService({ pulls: store, github: async () => fakeGitHub({ list: [pr(1), pr(2)] }) });
    await expect(svc.poll('ws', REPO.id, now)).resolves.toEqual({ synced: 2 });
    expect(store.upserts).toEqual([{ workspaceId: 'ws', repoId: REPO.id, numbers: [1, 2] }]);
    expect(store.polled).toEqual([{ repoId: REPO.id, at: now }]);
  });

  it('poll surfaces a missing GitHub token instead of hiding it', async () => {
    const svc = new PullSyncService({
      pulls: new FakeStore(),
      github: async () => {
        throw new Error('GITHUB_TOKEN is not configured');
      },
    });
    await expect(svc.poll('ws', REPO.id, new Date())).rejects.toThrow('GITHUB_TOKEN');
  });

  it('refreshForList is local-first: no GitHub client → no writes, no throw', async () => {
    const store = new FakeStore();
    store.missing = [{ id: 'p1', number: 1 }];
    const log = silentLog();
    const svc = new PullSyncService({
      pulls: store,
      github: async () => {
        throw new Error('offline');
      },
    });
    await svc.refreshForList('ws', REPO, log);
    expect(store.upserts).toHaveLength(0);
    expect(store.statsUpdates).toHaveLength(0);
    expect(log.warnings).toHaveLength(1);
  });

  it('refreshForList still backfills diff stats when the list sync fails', async () => {
    const store = new FakeStore();
    store.missing = [{ id: 'p7', number: 7 }];
    const svc = new PullSyncService({
      pulls: store,
      github: async () => fakeGitHub({ listError: new Error('rate limited') }),
    });
    await svc.refreshForList('ws', REPO, silentLog());
    expect(store.upserts).toHaveLength(0);
    expect(store.statsUpdates).toEqual([{ id: 'p7', stats: { additions: 7, deletions: 1, filesCount: 2 } }]);
  });

  it('refreshForList caps the backfill and skips PRs whose detail fetch fails', async () => {
    const store = new FakeStore();
    store.missing = Array.from({ length: DIFF_STATS_BACKFILL_LIMIT + 5 }, (_, i) => ({ id: `p${i + 1}`, number: i + 1 }));
    const log = silentLog();
    const svc = new PullSyncService({
      pulls: store,
      github: async () => fakeGitHub({ list: [pr(1)], detailError: new Set([3]) }),
    });
    await svc.refreshForList('ws', REPO, log);
    expect(store.upserts).toHaveLength(1);
    expect(store.statsUpdates).toHaveLength(DIFF_STATS_BACKFILL_LIMIT - 1);
    expect(store.statsUpdates.map((u) => u.id)).not.toContain('p3');
    expect(log.warnings).toEqual(['PR diff-stat backfill skipped']);
  });
});

describe('PullSyncService.refreshDetail', () => {
  const detail = (headSha: string): PrDetail => ({
    ...pr(5),
    id: 'p5',
    head_sha: headSha,
    body: `body of ${headSha}`,
    files: [{ path: `${headSha}.ts`, additions: 1, deletions: 0, patch: null }],
    commits: [{ sha: headSha, message: 'm', author: 'a', committed_at: null }],
  });

  function storeWithPr() {
    const store = new FakeStore();
    store.stored.set('p5', { repo: REPO, detail: detail('old') });
    return store;
  }
  const serving = (fresh: PrDetail) => async () =>
    ({ getPullRequest: async () => fresh }) as unknown as GitHubClient;

  it('saves what GitHub returns and serves it under the stored PR id', async () => {
    const store = storeWithPr();
    const svc = new PullSyncService({ pulls: store, github: serving({ ...detail('new'), id: undefined }) });
    const out = await svc.refreshDetail('ws', 'p5', silentLog());
    expect(out.source).toBe('github');
    expect(out.detail).toMatchObject({ id: 'p5', head_sha: 'new', body: 'body of new' });
    expect(store.saved.map((x) => [x.prId, x.detail.head_sha])).toEqual([['p5', 'new']]);
  });

  it('8/AC-7: without a GitHub token the stored PR is served and nothing is written', async () => {
    const store = storeWithPr();
    const svc = new PullSyncService({
      pulls: store,
      github: async () => {
        throw new Error('GITHUB_TOKEN is not configured');
      },
    });
    const out = await svc.refreshDetail('ws', 'p5', silentLog());
    expect(out).toEqual({ detail: detail('old'), source: 'stored' });
    expect(store.saved).toHaveLength(0);
  });

  it('8/AC-7: a GitHub error serves the stored PR and nothing is written', async () => {
    const store = storeWithPr();
    const svc = new PullSyncService({
      pulls: store,
      github: async () =>
        ({
          getPullRequest: async () => {
            throw new Error('502 from GitHub');
          },
        }) as unknown as GitHubClient,
    });
    const out = await svc.refreshDetail('ws', 'p5', silentLog());
    expect(out).toEqual({ detail: detail('old'), source: 'stored' });
    expect(store.saved).toHaveLength(0);
  });

  it('a failed save serves the stored PR and logs no PR text from the error', async () => {
    const store = storeWithPr();
    store.saveError = new Error('insert failed, params: body of new');
    const logged: unknown[] = [];
    const svc = new PullSyncService({ pulls: store, github: serving(detail('new')) });
    const out = await svc.refreshDetail('ws', 'p5', { warn: (obj, msg) => void logged.push([obj, msg]) });
    expect(out).toEqual({ detail: detail('old'), source: 'stored' });
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain('body of new');
  });

  it('an unknown PR is NotFoundError and GitHub is not asked', async () => {
    let asked = 0;
    const svc = new PullSyncService({
      pulls: new FakeStore(),
      github: async () => {
        asked++;
        return fakeGitHub();
      },
    });
    await expect(svc.refreshDetail('ws', 'nope', silentLog())).rejects.toBeInstanceOf(NotFoundError);
    expect(asked).toBe(0);
  });
});
