import { describe, it, expect } from 'vitest';
import { SmartDiffService } from '../src/modules/smart-diff/index.js';
import type { SmartDiffStore } from '../src/modules/smart-diff/application/ports.js';
import { NotFoundError } from '../src/platform/errors.js';

class FakeStore implements SmartDiffStore {
  exists = true;
  calls: string[] = [];
  async pullExists(workspaceId: string, prId: string) {
    this.calls.push(`exists:${workspaceId}:${prId}`);
    return this.exists;
  }
  async listFiles() {
    this.calls.push('files');
    return [
      { path: 'src/a.ts', additions: 2, deletions: 1 },
      { path: 'README.md', additions: 1, deletions: 0 },
    ];
  }
  async latestReviewFindings() {
    this.calls.push('findings');
    return [{ file: 'src/a.ts', start_line: 7 }];
  }
}

describe('SmartDiffService', () => {
  it('throws NotFoundError and reads nothing else when the PR is not in the workspace', async () => {
    const store = new FakeStore();
    store.exists = false;
    await expect(new SmartDiffService({ store }).get('ws-1', 'pr-1')).rejects.toBeInstanceOf(NotFoundError);
    expect(store.calls).toEqual(['exists:ws-1:pr-1']);
  });

  it('groups the stored files and marks the latest review finding lines', async () => {
    const out = await new SmartDiffService({ store: new FakeStore() }).get('ws-1', 'pr-1');
    expect(out.groups.map((g) => [g.role, g.files.map((x) => [x.path, x.finding_lines])])).toEqual([
      ['core', [['src/a.ts', [7]]]],
      ['docs', [['README.md', []]]],
    ]);
    expect(out.split_suggestion.total_lines).toBe(4);
  });
});
