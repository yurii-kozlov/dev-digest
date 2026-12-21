/** One turn per repo for index work (SPEC-06 NFR-3; plan D12). */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { acquireRepoTurn, runIndexInTurn } from '../src/modules/repo-intel/index-queue.js';
import type { IndexResult } from '../src/modules/repo-intel/types.js';

const result = (reason: string): IndexResult => ({
  status: 'full',
  filesIndexed: 1,
  filesSkipped: 0,
  durationMs: 1,
  reason,
});

/** Work that records its start and ends when `finish` is called. */
function gate(name: string, log: string[]) {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const work = vi.fn(async () => {
    log.push(`start ${name}`);
    await done;
    log.push(`end ${name}`);
    return result(name);
  });
  return { work, finish };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
  vi.useRealTimers();
});

describe('index queue', () => {
  it('SPEC-06 NFR-3: a second request of the same kind joins the running one', async () => {
    const log: string[] = [];
    const first = gate('a', log);
    const second = gate('b', log);
    const one = runIndexInTurn('q1', 'resync', first.work);
    const two = runIndexInTurn('q1', 'resync', second.work);
    first.finish();

    expect((await one).reason).toBe('a');
    expect((await two).reason).toBe('a');
    expect(second.work).not.toHaveBeenCalled();
  });

  it('SPEC-06 NFR-3: different kinds of one repo take turns, other repos do not wait', async () => {
    const log: string[] = [];
    const index = gate('index', log);
    const refresh = gate('refresh', log);
    const other = gate('other', log);
    const runs = [
      runIndexInTurn('q2', 'index', index.work),
      runIndexInTurn('q2', 'refresh', refresh.work),
      runIndexInTurn('q3', 'index', other.work),
    ];
    await tick();
    expect(log).toEqual(['start index', 'start other']);

    index.finish();
    refresh.finish();
    other.finish();
    await Promise.all(runs);
    expect(log.indexOf('start refresh')).toBeGreaterThan(log.indexOf('end index'));
  });

  it('SPEC-06 NFR-3: a failed run frees the turn and is not joined afterwards', async () => {
    await expect(
      runIndexInTurn('q4', 'index', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect((await runIndexInTurn('q4', 'index', async () => result('again'))).reason).toBe('again');
  });

  it('SPEC-06 NFR-3: a waiter that gives up gets no turn and does not block the next one', async () => {
    vi.useFakeTimers();
    const held = await acquireRepoTurn('q5', 0);
    const gaveUp = acquireRepoTurn('q5', 30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await gaveUp).toBeNull();

    held!();
    const next = await acquireRepoTurn('q5', 0);
    expect(next).toEqual(expect.any(Function));
    next!();
  });
});
