import type { BlastRadiusResponse } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import { buildBlastRadius, emptyBlast } from '../domain/blast.js';
import type { BlastIntel, BlastStore } from './ports.js';

export class BlastService {
  constructor(private deps: { store: BlastStore; intel: BlastIntel }) {}

  async get(workspaceId: string, prId: string): Promise<BlastRadiusResponse> {
    const { store, intel } = this.deps;
    const repoId = await store.findPullRepoId(workspaceId, prId);
    if (repoId === null) throw new NotFoundError('Pull request not found');
    const files = await store.listChangedPaths(prId);
    if (files.length === 0) return emptyBlast();
    const [blast, state] = await Promise.all([intel.getBlastRadius(repoId, files), intel.getIndexState(repoId)]);
    return buildBlastRadius(blast, state);
  }
}
