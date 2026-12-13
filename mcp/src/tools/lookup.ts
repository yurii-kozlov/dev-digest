import type { PrMeta, Repo } from '@devdigest/shared';
import { ApiError } from '../api/errors.js';
import { UserError } from '../domain/errors.js';
import { matchRepo } from '../domain/resolve.js';
import type { Api } from '../api/client.js';

export function prNotFound(repo: string, n: number): UserError {
  return new UserError(
    `PR #${n} not found in ${repo} (only open and recently closed PRs are imported). Check the number.`,
  );
}

export async function resolveRepo(api: Api, input: string): Promise<Repo> {
  return matchRepo(await api.listRepos(), input);
}

function withId(pr: PrMeta): PrMeta & { id: string } {
  if (!pr.id) throw new ApiError('bad_response', `PR #${pr.number} came back without an id.`);
  return { ...pr, id: pr.id };
}

/** DB-only lookup of an imported PR; optionally syncs from GitHub once when it is unknown. */
export async function resolvePr(
  api: Api,
  repo: Repo,
  n: number,
  opts: { syncIfMissing: boolean },
): Promise<PrMeta & { id: string }> {
  try {
    return withId(await api.getPullByNumber(repo.id, n));
  } catch (e) {
    if (!(e instanceof ApiError) || e.kind !== 'not_found') throw e;
  }
  if (opts.syncIfMissing) {
    const synced = (await api.syncPulls(repo.id)).find((p) => p.number === n);
    if (synced) return withId(synced);
  }
  throw prNotFound(repo.full_name, n);
}
