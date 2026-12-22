/** Public facade of the pulls module: the only file other modules may import. */
import type { Container } from '../../platform/container.js';
import { PullSyncService } from './service.js';

export { PullSyncService } from './service.js';
export type { RefreshedPrDetail } from './service.js';
export type { PullStore, PullRepoRef, PullLookup, StoredPull, SyncLogger } from './ports.js';

/** Build the PR sync use cases from the composition root. */
export function createPullSyncService(container: Container): PullSyncService {
  return new PullSyncService({ pulls: container.pullsRepo, github: () => container.github() });
}
