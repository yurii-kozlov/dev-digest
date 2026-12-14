import { describe, it, expect } from 'vitest';
import { PrHistoryService } from '../src/modules/pr-history/application/history.service.js';
import type { HistoryGitHub, HistoryStore } from '../src/modules/pr-history/application/ports.js';
import { ConfigError, ExternalServiceError, NotFoundError } from '../src/platform/errors.js';

const store = (over: Partial<HistoryStore> = {}): HistoryStore => ({
  async findPull() {
    return { owner: 'acme', name: 'api', number: 7 };
  },
  async listChangedFiles() {
    return [
      { path: 'src/a.ts', additions: 5, deletions: 1 },
      { path: 'src/b.ts', additions: 1, deletions: 0 },
    ];
  },
  ...over,
});

function fakeGitHub(): HistoryGitHub & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async listCommitShasForPath(repo, path, limit) {
      calls.push(`commits ${repo.owner}/${repo.name} ${path} ${limit}`);
      return path === 'src/a.ts' ? ['c1', 'c2'] : ['c1'];
    },
    async listPullsForCommit(_repo, sha) {
      calls.push(`pulls ${sha}`);
      if (sha === 'c1') return [{ number: 3, title: 'Add a', author: 'kim', merged_at: '2026-10-01T00:00:00Z' }];
      return [{ number: 7, title: 'this PR', author: 'me', merged_at: null }];
    },
  };
}

describe('PrHistoryService', () => {
  it('resolves commits per changed file, then their PRs, and returns merged prior PRs with overlap', async () => {
    const gh = fakeGitHub();
    const svc = new PrHistoryService({ store: store(), github: async () => gh });
    const out = await svc.get('ws', 'pr');
    expect(out.github_connected).toBe(true);
    expect(out.history).toEqual([
      expect.objectContaining({ pr_number: 3, files_overlap: ['src/a.ts', 'src/b.ts'] }),
    ]);
    expect(gh.calls.filter((c) => c.startsWith('commits'))).toEqual([
      'commits acme/api src/a.ts 10',
      'commits acme/api src/b.ts 10',
    ]);
    // c1 is shared by both files but resolved once
    expect(gh.calls.filter((c) => c === 'pulls c1')).toHaveLength(1);
  });

  it('throws NotFoundError for an unknown PR without touching GitHub', async () => {
    let resolved = false;
    const svc = new PrHistoryService({
      store: store({ findPull: async () => null }),
      github: async () => {
        resolved = true;
        return fakeGitHub();
      },
    });
    await expect(svc.get('ws', 'nope')).rejects.toBeInstanceOf(NotFoundError);
    expect(resolved).toBe(false);
  });

  it('reports github_connected: false instead of failing when no token is configured', async () => {
    const svc = new PrHistoryService({
      store: store(),
      github: async () => {
        throw new ConfigError('GITHUB_TOKEN is not configured');
      },
    });
    await expect(svc.get('ws', 'pr')).resolves.toEqual({ history: [], github_connected: false });
  });

  it('wraps GitHub API failures in ExternalServiceError', async () => {
    const gh = fakeGitHub();
    gh.listPullsForCommit = async () => {
      throw new Error('rate limited');
    };
    const svc = new PrHistoryService({ store: store(), github: async () => gh });
    await expect(svc.get('ws', 'pr')).rejects.toBeInstanceOf(ExternalServiceError);
  });

  it('returns an empty history without calling GitHub when the PR has no files', async () => {
    const gh = fakeGitHub();
    const svc = new PrHistoryService({ store: store({ listChangedFiles: async () => [] }), github: async () => gh });
    await expect(svc.get('ws', 'pr')).resolves.toEqual({ history: [], github_connected: true });
    expect(gh.calls).toEqual([]);
  });
});
