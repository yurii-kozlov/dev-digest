/**
 * What the last index run says about the import graph. A failed graph and a
 * repo whose files import nothing both leave zero edges, so the pipelines
 * record the outcome in `repo_index_state.stats` and this rule reads it.
 */
import type { IndexGraphState, IndexState, IndexStatus } from '../types.js';

export function graphState(status: IndexStatus, stats: Record<string, unknown>): IndexGraphState {
  // `softBudgetReached`: the run stopped before the graph was built.
  if (stats.graphFailed || stats.softBudgetReached === true) return 'failed';
  if (status === 'degraded' || status === 'failed') return 'unknown';
  if (stats.reason === 'no_files') return 'empty';
  if (stats.graphBuilt === true) return 'built';
  // An index written before the flag existed: edges prove the graph was built.
  return typeof stats.edgesWritten === 'number' && stats.edgesWritten > 0 ? 'built' : 'unknown';
}

/**
 * Whether a user-started re-index should rebuild from scratch even though the
 * commit (or its supported files) did not change. A state without `graph` never
 * asks for a rebuild on that ground.
 */
export function needsRebuild(state: Pick<IndexState, 'status' | 'graph'>): boolean {
  return (
    state.graph === 'failed' ||
    state.graph === 'unknown' ||
    state.status === 'degraded' ||
    state.status === 'failed'
  );
}
