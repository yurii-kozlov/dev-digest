/**
 * One queue per repo for work that writes or reads that repo's index: index,
 * refresh and resync runs, and onboarding fact collection take turns.
 *
 * Module-level on purpose: the routes plugin and `container.repoIntel` hold two
 * separate `RepoIntelService` instances. A turn ends when the work settles, not
 * when its job times out, because a timed-out handler keeps running.
 */
import type { IndexResult } from './types.js';

export type IndexRunKind = 'index' | 'refresh' | 'resync';

export type ReleaseTurn = () => void;

interface Lane {
  busy: boolean;
  waiters: Array<() => void>;
  /** Index runs that have not started their work yet, by kind. */
  runs: Map<IndexRunKind, Promise<IndexResult>>;
}

const lanes = new Map<string, Lane>();

function laneOf(repoId: string): Lane {
  let lane = lanes.get(repoId);
  if (!lane) {
    lane = { busy: false, waiters: [], runs: new Map() };
    lanes.set(repoId, lane);
  }
  return lane;
}

function releaser(repoId: string, lane: Lane): ReleaseTurn {
  return () => {
    const next = lane.waiters.shift();
    if (next) {
      next();
      return;
    }
    lane.busy = false;
    if (lane.runs.size === 0) lanes.delete(repoId);
  };
}

/** Wait for this repo's turn. Returns `null` when `maxWaitMs` passes first. */
export function acquireRepoTurn(repoId: string): Promise<ReleaseTurn>;
export function acquireRepoTurn(repoId: string, maxWaitMs: number): Promise<ReleaseTurn | null>;
export function acquireRepoTurn(repoId: string, maxWaitMs?: number): Promise<ReleaseTurn | null> {
  const lane = laneOf(repoId);
  if (!lane.busy) {
    lane.busy = true;
    return Promise.resolve(releaser(repoId, lane));
  }
  return new Promise((resolve) => {
    if (maxWaitMs === undefined) {
      lane.waiters.push(() => resolve(releaser(repoId, lane)));
      return;
    }
    const start = () => {
      clearTimeout(timer);
      resolve(releaser(repoId, lane));
    };
    const timer = setTimeout(() => {
      lane.waiters.splice(lane.waiters.indexOf(start), 1);
      resolve(null);
    }, maxWaitMs);
    lane.waiters.push(start);
  });
}

/**
 * Run index work in turn. A request joins a run of the same kind that has not
 * started yet; one made during a running run queues a follow-up, because the
 * running one may have missed newer commits.
 */
export function runIndexInTurn(
  repoId: string,
  kind: IndexRunKind,
  work: () => Promise<IndexResult>,
): Promise<IndexResult> {
  const lane = laneOf(repoId);
  const joined = lane.runs.get(kind);
  if (joined) return joined;

  const run = (async () => {
    const release = await acquireRepoTurn(repoId);
    lane.runs.delete(kind);
    try {
      return await work();
    } finally {
      release();
    }
  })();
  lane.runs.set(kind, run);
  return run;
}
