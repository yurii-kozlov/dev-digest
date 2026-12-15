/** Public facade of the blast module: the only file other modules may import. */
import type { Container } from '../../platform/container.js';
import { BlastService } from './application/blast.service.js';

export { BlastService } from './application/blast.service.js';
export { buildBlastRadius } from './domain/blast.js';

/** Build the blast use case from the composition root. */
export function createBlastService(container: Container): BlastService {
  return new BlastService({
    store: container.blastRepo,
    // The repo-intel facade is its module's public surface; blast only reads through it.
    intel: container.repoIntel,
  });
}
