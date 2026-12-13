import { describe, expect, it, vi } from 'vitest';
import { waitForRun } from '../src/domain/wait.js';
import { run } from './fixtures.js';

/** Fake clock: sleep advances time instantly. */
function clock() {
  let t = 1_000;
  const sleep = vi.fn(async (ms: number) => {
    t += ms;
  });
  return { now: () => t, sleep };
}

describe('waitForRun', () => {
  it('returns done as soon as the run finishes, before the budget', async () => {
    const c = clock();
    const states = [run({ status: 'running' }), run({ status: 'running' }), run({ status: 'done' })];
    const poll = vi.fn(async () => states.shift());
    const out = await waitForRun({ poll, ...c }, { budgetMs: 90_000, intervalMs: 2_000 });
    expect(out.state).toBe('done');
    expect(poll).toHaveBeenCalledTimes(3);
    expect(c.sleep).toHaveBeenCalledTimes(2);
    expect(c.sleep).toHaveBeenCalledWith(2_000);
  });

  it('times out when the run keeps running, returning the last seen run', async () => {
    const c = clock();
    const poll = vi.fn(async () => run({ status: 'running' }));
    const out = await waitForRun({ poll, ...c }, { budgetMs: 10_000, intervalMs: 2_000 });
    expect(out.state).toBe('timeout');
    expect(out.run?.status).toBe('running');
    // never sleeps past the deadline: 10s / 2s => 5 sleeps, 6 polls
    expect(c.sleep).toHaveBeenCalledTimes(5);
    expect(poll).toHaveBeenCalledTimes(6);
    expect(c.now()).toBeLessThanOrEqual(1_000 + 10_000);
  });

  it('times out with run undefined when the run is never listed', async () => {
    const c = clock();
    const out = await waitForRun({ poll: async () => undefined, ...c }, { budgetMs: 4_000, intervalMs: 2_000 });
    expect(out).toEqual({ state: 'timeout', run: undefined });
  });

  it.each(['failed', 'cancelled'] as const)('returns %s immediately with the run error', async (status) => {
    const c = clock();
    const poll = vi.fn(async () => run({ status, error: 'no api key' }));
    const out = await waitForRun({ poll, ...c }, { budgetMs: 90_000 });
    expect(out.state).toBe(status);
    expect(out.run?.error).toBe('no api key');
    expect(poll).toHaveBeenCalledTimes(1);
    expect(c.sleep).not.toHaveBeenCalled();
  });

  it('polls at least once even with a zero budget', async () => {
    const c = clock();
    const poll = vi.fn(async () => run({ status: 'running' }));
    const out = await waitForRun({ poll, ...c }, { budgetMs: 0 });
    expect(out.state).toBe('timeout');
    expect(poll).toHaveBeenCalledTimes(1);
    expect(c.sleep).not.toHaveBeenCalled();
  });

  it('returns done on the first poll for a zero budget if already finished', async () => {
    const c = clock();
    const out = await waitForRun({ poll: async () => run({ status: 'done' }), ...c }, { budgetMs: 0 });
    expect(out.state).toBe('done');
  });

  it('uses a 2 s default interval', async () => {
    const c = clock();
    const states = [run({ status: 'running' }), run({ status: 'done' })];
    await waitForRun({ poll: async () => states.shift(), ...c }, { budgetMs: 90_000 });
    expect(c.sleep).toHaveBeenCalledWith(2_000);
  });
});
