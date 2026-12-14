import type { PrHistoryResponse } from '@devdigest/shared';
import { ConfigError, ExternalServiceError, NotFoundError } from '../../../platform/errors.js';
import { buildPrHistory, HISTORY_LIMITS, pickCommits, pickHistoryFiles } from '../domain/history.js';
import type { HistoryGitHub, HistoryStore } from './ports.js';

/** Run `fn` over `items` with at most `limit` in flight. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const CONCURRENCY = 5;

export class PrHistoryService {
  constructor(private deps: { store: HistoryStore; github: () => Promise<HistoryGitHub> }) {}

  async get(workspaceId: string, prId: string): Promise<PrHistoryResponse> {
    const pull = await this.deps.store.findPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const files = await this.deps.store.listChangedFiles(prId);
    const paths = pickHistoryFiles(files);
    if (paths.length === 0) return { history: [], github_connected: true };

    let gh: HistoryGitHub;
    try {
      gh = await this.deps.github();
    } catch (err) {
      // No token configured: an expected local-first state, not a failure.
      if (err instanceof ConfigError) return { history: [], github_connected: false };
      throw err;
    }

    const repo = { owner: pull.owner, name: pull.name };
    try {
      const shasByFile = await mapLimit(paths, CONCURRENCY, async (path) => ({
        path,
        shas: await gh.listCommitShasForPath(repo, path, HISTORY_LIMITS.commitsPerFile),
      }));
      const commits = [...pickCommits(shasByFile)];
      const hits = await mapLimit(commits, CONCURRENCY, async ([sha, touched]) => ({
        files: touched,
        pulls: await gh.listPullsForCommit(repo, sha),
      }));
      return { history: buildPrHistory(pull.number, files.length, hits), github_connected: true };
    } catch (err) {
      throw new ExternalServiceError('Could not load prior PRs from GitHub', {
        cause: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
