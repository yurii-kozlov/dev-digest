import type { SmartDiff } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import { buildSmartDiff } from '../domain/smart-diff.js';
import type { SmartDiffStore } from './ports.js';

export class SmartDiffService {
  constructor(private deps: { store: SmartDiffStore }) {}

  async get(workspaceId: string, prId: string): Promise<SmartDiff> {
    const { store } = this.deps;
    if (!(await store.pullExists(workspaceId, prId))) throw new NotFoundError('Pull request not found');
    const [files, findings] = await Promise.all([store.listFiles(prId), store.latestReviewFindings(prId)]);
    return buildSmartDiff(files, findings);
  }
}
