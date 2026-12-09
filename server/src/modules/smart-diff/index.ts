/** Public facade of the smart-diff module: the only file other modules may import. */
import type { Container } from '../../platform/container.js';
import { SmartDiffService } from './application/smart-diff.service.js';

export { SmartDiffService } from './application/smart-diff.service.js';
export { classifyFile } from './domain/classify.js';
export { buildSmartDiff } from './domain/smart-diff.js';

/** Build the smart-diff use case from the composition root. */
export function createSmartDiffService(container: Container): SmartDiffService {
  return new SmartDiffService({
    store: {
      pullExists: (workspaceId, prId) => container.smartDiffRepo.pullExists(workspaceId, prId),
      listFiles: (prId) => container.smartDiffRepo.listFiles(prId),
      // The latest-review rule lives with the reviews module that owns those tables.
      latestReviewFindings: (prId) => container.reviewRepo.latestReviewFindingAnchors(prId),
    },
  });
}
