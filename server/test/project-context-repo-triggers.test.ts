import { describe, it, expect, vi, afterEach } from 'vitest';
import { RepoService } from '../src/modules/repos/service.js';
import { RepoRepository } from '../src/modules/repos/repository.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import type { Container } from '../src/platform/container.js';

/** Which jobs the repo lifecycle schedules. The repository is stubbed; no DB. */
function setup() {
  const events: string[] = [];
  const git = new MockGitClient();
  const clone = git.clone.bind(git);
  git.clone = async (repo, url) => {
    const res = await clone(repo, url);
    events.push('fetched');
    return res;
  };
  const jobs = {
    enqueue: async (_ws: string, kind: string) => {
      events.push(kind);
      return { id: 'j', done: Promise.resolve() };
    },
  };
  const service = new RepoService({ db: {}, git, jobs } as unknown as Container);
  return { service, events };
}

afterEach(() => vi.restoreAllMocks());

describe('doc index triggers from repo jobs', () => {
  it('AC-14: a repo refresh does not enqueue the doc index before the working copy is updated (B-5)', async () => {
    vi.spyOn(RepoRepository.prototype, 'getById').mockResolvedValue({ id: 'r', owner: 'acme', name: 'x' } as never);
    const { service, events } = setup();

    await service.refresh('ws', 'r');

    expect(events).toContain('clone');
    expect(events).not.toContain('project-context-index');
  });

  it('AC-14: the clone job enqueues the doc index after the fetch (B-5)', async () => {
    vi.spyOn(RepoRepository.prototype, 'updateClonePath').mockResolvedValue(undefined as never);
    vi.spyOn(RepoRepository.prototype, 'workspaceIdFor').mockResolvedValue('ws');
    const { service, events } = setup();

    await service.runCloneJob({ repoId: 'r', owner: 'acme', name: 'x', url: 'ignored' });

    expect(events.indexOf('project-context-index')).toBeGreaterThan(events.indexOf('fetched'));
    expect(events).toContain('fetched');
  });
});
