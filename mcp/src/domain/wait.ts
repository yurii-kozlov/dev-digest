import type { RunSummary } from '@devdigest/shared';

export type WaitOutcome =
  | { state: 'done'; run: RunSummary }
  | { state: 'failed' | 'cancelled'; run: RunSummary }
  | { state: 'timeout'; run: RunSummary | undefined };

export interface WaitDeps {
  /** Fetch the current state of the run; undefined when it is not (yet) listed. */
  poll: () => Promise<RunSummary | undefined>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export interface WaitOptions {
  budgetMs: number;
  intervalMs?: number;
}

export const DEFAULT_POLL_INTERVAL_MS = 2_000;

/** Poll until the run leaves `running` or the time budget runs out. Always polls at least once. */
export async function waitForRun(deps: WaitDeps, opts: WaitOptions): Promise<WaitOutcome> {
  const interval = opts.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const deadline = deps.now() + opts.budgetMs;
  let last: RunSummary | undefined;
  for (;;) {
    last = await deps.poll();
    if (last?.status === 'done') return { state: 'done', run: last };
    if (last?.status === 'failed' || last?.status === 'cancelled') {
      return { state: last.status, run: last };
    }
    if (deps.now() + interval > deadline) return { state: 'timeout', run: last };
    await deps.sleep(interval);
  }
}
