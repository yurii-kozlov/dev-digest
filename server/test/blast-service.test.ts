import { describe, it, expect } from 'vitest';
import { BlastService } from '../src/modules/blast/index.js';
import type { BlastIntel, BlastStore } from '../src/modules/blast/application/ports.js';
import type { BlastSource, IndexStateLite } from '../src/modules/blast/domain/blast.js';
import { NotFoundError } from '../src/platform/errors.js';

class FakeStore implements BlastStore {
  repoId: string | null = 'repo-1';
  paths = ['src/a.ts', 'src/b.ts'];
  async findPullRepoId() {
    return this.repoId;
  }
  async listChangedPaths() {
    return this.paths;
  }
}

/** Only the two read methods exist: calling any indexing method would throw a TypeError. */
class FakeIntel implements BlastIntel {
  blastCalls: Array<{ repoId: string; files: string[] }> = [];
  stateCalls = 0;
  source: BlastSource = {
    changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
    callers: [{ file: 'src/x.ts', symbol: 'use', viaSymbol: 'alpha', line: 3, rank: 0.4 }],
  };
  state: IndexStateLite = { status: 'full' };
  async getBlastRadius(repoId: string, files: string[]) {
    this.blastCalls.push({ repoId, files });
    return this.source;
  }
  async getIndexState() {
    this.stateCalls++;
    return this.state;
  }
}

describe('BlastService', () => {
  it('calls getBlastRadius exactly once with the PR repo id and changed paths and maps the result', async () => {
    const intel = new FakeIntel();
    const out = await new BlastService({ store: new FakeStore(), intel }).get('ws-1', 'pr-1');
    expect(intel.blastCalls).toEqual([{ repoId: 'repo-1', files: ['src/a.ts', 'src/b.ts'] }]);
    expect(out.downstream[0]).toMatchObject({ symbol: 'alpha', callers: [{ name: 'use', file: 'src/x.ts', line: 3 }] });
    expect(out.degraded).toBe(false);
  });

  it('applies the index state (partial → index_partial)', async () => {
    const intel = new FakeIntel();
    intel.state = { status: 'partial' };
    const out = await new BlastService({ store: new FakeStore(), intel }).get('ws-1', 'pr-1');
    expect(out).toMatchObject({ degraded: true, reason: 'index_partial' });
  });

  it('throws NotFoundError and never touches repo-intel for an unknown PR', async () => {
    const store = new FakeStore();
    store.repoId = null;
    const intel = new FakeIntel();
    await expect(new BlastService({ store, intel }).get('ws-1', 'nope')).rejects.toBeInstanceOf(NotFoundError);
    expect(intel.blastCalls).toEqual([]);
    expect(intel.stateCalls).toBe(0);
  });

  it('returns an empty non-degraded response without calling repo-intel when the PR has no changed files', async () => {
    const store = new FakeStore();
    store.paths = [];
    const intel = new FakeIntel();
    const out = await new BlastService({ store, intel }).get('ws-1', 'pr-1');
    expect(out).toMatchObject({ changed_symbols: [], downstream: [], degraded: false });
    expect(intel.blastCalls).toEqual([]);
    expect(intel.stateCalls).toBe(0);
  });
});
