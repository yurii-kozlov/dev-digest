/** What an index row says about the import graph (SPEC-06 AC-11; plan D3). */
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DepCruiseGraph } from '../src/adapters/depgraph/index.js';
import { graphState, needsRebuild } from '../src/modules/repo-intel/domain/graph-state.js';

describe('graphState', () => {
  it('SPEC-06 AC-11: tells a failed or never-finished graph apart from one without edges', () => {
    expect(graphState('partial', { graphFailed: 'boom' })).toBe('failed');
    expect(graphState('partial', { softBudgetReached: true })).toBe('failed');
    expect(graphState('full', { graphBuilt: true, edgesWritten: 0 })).toBe('built');
    expect(graphState('full', { edgesWritten: 4 })).toBe('built');
    expect(graphState('full', { edgesWritten: 0 })).toBe('unknown');
    expect(graphState('degraded', { reason: 'no_clone' })).toBe('unknown');
    expect(graphState('partial', { reason: 'no_files' })).toBe('empty');
  });

  it('SPEC-06 AC-11: asks for a rebuild only for a failed or unknown graph or an unusable status', () => {
    expect(needsRebuild({ status: 'full', graph: 'built' })).toBe(false);
    expect(needsRebuild({ status: 'partial', graph: 'empty' })).toBe(false);
    expect(needsRebuild({ status: 'full', graph: undefined })).toBe(false);
    expect(needsRebuild({ status: 'partial', graph: 'failed' })).toBe(true);
    expect(needsRebuild({ status: 'full', graph: 'unknown' })).toBe(true);
    expect(needsRebuild({ status: 'degraded', graph: undefined })).toBe(true);
    expect(needsRebuild({ status: 'failed', graph: undefined })).toBe(true);
  });
});

describe('DepCruiseGraph', () => {
  let dir = '';
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('SPEC-06 AC-11: a failed cruise throws instead of reporting no edges', async () => {
    dir = await mkdtemp(join(tmpdir(), 'dd-graph-'));
    await writeFile(join(dir, 'tsconfig.json'), '{ not json');
    await writeFile(join(dir, 'a.ts'), 'export const a = 1;\n');

    await expect(new DepCruiseGraph().buildEdges(dir, ['a.ts'])).rejects.toThrow();
  });
});
