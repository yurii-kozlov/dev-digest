/** Public facade of the pr-history module: the only file other modules may import. */
import type { Container } from '../../platform/container.js';
import { PrHistoryService } from './application/history.service.js';

export { PrHistoryService } from './application/history.service.js';
export { buildPrHistory } from './domain/history.js';

/** Build the prior-PRs use case from the composition root. GitHub is resolved lazily (token may be absent). */
export function createPrHistoryService(container: Container): PrHistoryService {
  return new PrHistoryService({
    store: container.prHistoryRepo,
    github: () => container.github(),
  });
}
