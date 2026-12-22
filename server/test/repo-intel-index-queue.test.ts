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
  /** Work whose n-th start is held until `finish[n]` is called; its result names n. */
  function numbered() {
    const finish: Array<() => void> = [];
    let started = 0;
    const work = async () => {
      const n = ++started;
      await new Promise<void>((resolve) => (finish[n] = resolve));
      return result(`run ${n}`);
    };
    return { work, finish, started: () => started };
  }

  it('SPEC-06 NFR-3: B-4: requests during a running run share exactly one follow-up run', async () => {
    const { work, finish, started } = numbered();
    const first = runIndexInTurn('q1', 'resync', work);
    await tick();
    const second = runIndexInTurn('q1', 'resync', work);
    const third = runIndexInTurn('q1', 'resync', work);
    await tick();
    const startedBeforeTheFirstEnded = started();
    finish[1]!();
    await first;
    await tick();
    const startedAfterTheFirstEnded = started();
    finish[2]?.();
    const results = await Promise.all([first, second, third]);

    expect([startedBeforeTheFirstEnded, startedAfterTheFirstEnded]).toEqual([1, 2]);
    expect(results.map((r) => r.reason)).toEqual(['run 1', 'run 2', 'run 2']);
    expect(started()).toBe(2);
  });

  it('SPEC-06 NFR-3: B-4: a request during the follow-up queues another run', async () => {
    const { work, finish } = numbered();
    const first = runIndexInTurn('q6', 'resync', work);
    await tick();
    const second = runIndexInTurn('q6', 'resync', work);
    finish[1]!();
    await first;
    await tick();
    const third = runIndexInTurn('q6', 'resync', work);
    finish[2]?.();
    await second;
    await tick();
    finish[3]?.();

    expect((await second).reason).toBe('run 2');
    expect((await third).reason).toBe('run 3');
  });

  it('SPEC-06 NFR-3: B-4: requests made while the run still waits for its turn are merged', async () => {
    const release = await acquireRepoTurn('q7');
    const first = gate('a', []);
    const second = gate('b', []);
    const one = runIndexInTurn('q7', 'resync', first.work);
    const two = runIndexInTurn('q7', 'resync', second.work);
    first.finish();
    second.finish();
    release();

    expect([(await one).reason, (await two).reason]).toEqual(['a', 'a']);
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
