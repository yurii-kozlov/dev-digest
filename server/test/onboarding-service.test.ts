/**
 * Generation use cases with a fake clock and in-memory ports
 * (SPEC-06 AC-6, AC-11, AC-15, NFR-3, NFR-10).
 */
import { describe, it, expect } from 'vitest';
import { tmpdir } from 'node:os';
import { GenerationRegistry } from '../src/modules/onboarding/application/generation-registry.js';
import { OnboardingService } from '../src/modules/onboarding/application/onboarding.service.js';
import type {
  GenerationJob,
  GenerationRecord,
  StoredOnboarding,
  TourLlmResult,
} from '../src/modules/onboarding/application/ports.js';
import { answer, facts } from './helpers/onboarding.js';

const usage = { model: 'm', tokensIn: 10, tokensOut: 5, costUsd: 0.01 };
const good: TourLlmResult = { ...usage, ok: true, answer: answer() };

interface Options {
  /** Runs while the facts are collected. */
  onFacts?: (world: { advance: (ms: number) => void }) => void;
  llm?: () => Promise<TourLlmResult>;
  clonePath?: string | null;
}

function world(opts: Options = {}) {
  let time = 1_000_000;
  let tokens = 0;
  const advance = (ms: number) => void (time += ms);
  const saved: StoredOnboarding[] = [];
  const jobs: GenerationJob[] = [];
  const records: GenerationRecord[] = [];
  const llmTimeouts: number[] = [];
  const repos = new Map([['r1', { id: 'r1', clonePath: opts.clonePath === undefined ? tmpdir() : opts.clonePath }]]);
  let stored: StoredOnboarding | null = null;
  let llm = opts.llm ?? (async () => good);
  let scheduleError: Error | null = null;

  const service = new OnboardingService({
    store: {
      findRepo: async (_ws, id) => repos.get(id),
      load: async () => stored,
      save: async (_id, next) => {
        stored = next;
        saved.push(next);
      },
    },
    facts: {
      getOnboardingFacts: async () => {
        opts.onFacts?.({ advance });
        return facts();
      },
      getIndexState: async () => ({ lastIndexedSha: 'sha-1' }),
    },
    llm: {
      write: async (_ws, _facts, timeoutMs) => {
        llmTimeouts.push(timeoutMs);
        return llm();
      },
    },
    registry: new GenerationRegistry(
      () => time,
      () => `token-${++tokens}`,
    ),
    scheduler: {
      schedule: async (job) => {
        if (scheduleError) throw scheduleError;
        jobs.push(job);
      },
    },
    log: { record: (r) => records.push(r) },
    now: () => time,
  });

  return {
    service,
    saved,
    jobs,
    records,
    llmTimeouts,
    repos,
    advance,
    setLlm: (next: () => Promise<TourLlmResult>) => (llm = next),
    failScheduling: (err: Error | null) => (scheduleError = err),
    request: () => service.requestGeneration('ws', 'r1'),
    state: () => service.getState('ws', 'r1'),
  };
}

describe('generation requests', () => {
  it('SPEC-06 NFR-3: a second request while one runs answers generating and starts nothing', async () => {
    const w = world();
    expect((await w.request()).state).toBe('generating');
    expect((await w.request()).state).toBe('generating');
    expect(w.jobs).toHaveLength(1);
  });

  it('SPEC-06 NFR-3: a repo is no longer generating 120 s after a run that never ended', async () => {
    const w = world();
    await w.request();
    w.advance(120_000);
    expect((await w.state()).state).toBe('none');
    await w.request();
    expect(w.jobs).toHaveLength(2);
  });

  it('SPEC-06 NFR-3: a run that cannot be scheduled leaves no repo generating', async () => {
    const w = world();
    w.failScheduling(new Error('db down'));
    await expect(w.request()).rejects.toThrow('db down');
    expect((await w.state()).state).toBe('none');
  });

  it('SPEC-06 AC-13: a repo without a working copy is refused with repo_not_cloned', async () => {
    const w = world({ clonePath: null });
    await expect(w.request()).rejects.toMatchObject({ code: 'repo_not_cloned', statusCode: 409 });
    await expect(w.state()).rejects.toMatchObject({ code: 'repo_not_cloned', statusCode: 409 });
    expect(w.jobs).toHaveLength(0);
  });
});

describe('generation runs', () => {
  it('SPEC-06 AC-8: stores an AI tour and logs one record with the model, tokens and cost', async () => {
    const w = world();
    await w.request();
    await w.service.runGeneration(w.jobs[0]!);

    expect(await w.state()).toMatchObject({
      state: 'ready',
      tour: { source: 'ai', skeleton_reason: null, model: 'm', cost_usd: 0.01 },
      last_failure: null,
    });
    expect(w.records).toEqual([
      {
        repoId: 'r1',
        source: 'ai',
        reason: null,
        durationMs: 0,
        model: 'm',
        tokensIn: 10,
        tokensOut: 5,
        costUsd: 0.01,
      },
    ]);
  });

  it('SPEC-06 NFR-2: the model gets what is left of the 90 s counted from the request', async () => {
    const w = world({ onFacts: ({ advance }) => advance(25_000) });
    await w.request();
    w.advance(5_000);
    await w.service.runGeneration(w.jobs[0]!);

    expect(w.llmTimeouts).toEqual([60_000]);
  });

  it('SPEC-06 AC-15: a timeout keeps the AI tour with last_failure until a later run succeeds', async () => {
    const w = world();
    await w.request();
    await w.service.runGeneration(w.jobs[0]!);
    const first = (await w.state()).tour;

    w.advance(1_000);
    w.setLlm(async () => ({ ...usage, ok: false, reason: 'llm_timeout' }));
    await w.request();
    await w.service.runGeneration(w.jobs[1]!);
    const failed = await w.state();
    expect(failed.tour).toEqual(first);
    expect(failed.last_failure).toEqual({ reason: 'llm_timeout', failed_at: expect.any(String) });

    w.setLlm(async () => good);
    await w.request();
    await w.service.runGeneration(w.jobs[2]!);
    expect((await w.state()).last_failure).toBeNull();
  });

  it('SPEC-06 AC-11: without an AI tour invalid output stores a skeleton, replacing an older one', async () => {
    const w = world({ llm: async () => ({ ...usage, ok: false, reason: 'llm_invalid_output' }) });
    for (const i of [0, 1]) {
      w.advance(1_000);
      await w.request();
      await w.service.runGeneration(w.jobs[i]!);
    }

    expect(w.saved).toHaveLength(2);
    expect(w.saved[1]).toMatchObject({
      tour: { source: 'skeleton', skeleton_reason: 'llm_invalid_output', model: null },
      lastFailure: null,
    });
    expect(w.saved[1]!.tour.generated_at).not.toBe(w.saved[0]!.tour.generated_at);
  });

  it('SPEC-06 NFR-3: a run that expired and was replaced writes nothing', async () => {
    const w = world();
    await w.request();
    w.advance(120_000);
    await w.request();
    await w.service.runGeneration(w.jobs[0]!);
    expect(w.saved).toHaveLength(0);
    // The newer run is still the one that may write.
    expect((await w.state()).state).toBe('generating');
    await w.service.runGeneration(w.jobs[1]!);
    expect(w.saved).toHaveLength(1);
  });

  it('SPEC-06 NFR-3: a run that expires while the model answers writes nothing', async () => {
    const w = world();
    w.setLlm(async () => {
      w.advance(120_000);
      return good;
    });
    await w.request();
    await w.service.runGeneration(w.jobs[0]!);
    expect(w.saved).toHaveLength(0);
  });

  it('SPEC-06 NFR-10: an unexpected error stores nothing, frees the repo and logs no message', async () => {
    const w = world({
      llm: async () => {
        throw new TypeError('secret repo text');
      },
    });
    await w.request();
    await w.service.runGeneration(w.jobs[0]!);

    expect(w.saved).toHaveLength(0);
    expect((await w.state()).state).toBe('none');
    expect(w.records).toHaveLength(1);
    expect(w.records[0]).toMatchObject({ errorName: 'TypeError', source: null });
    expect(JSON.stringify(w.records)).not.toContain('secret repo text');
  });

  it('SPEC-06 NFR-3: a repo deleted mid-run ends quietly', async () => {
    const w = world();
    w.setLlm(async () => {
      w.repos.delete('r1');
      throw new Error('foreign key violation');
    });
    await w.request();
    await expect(w.service.runGeneration(w.jobs[0]!)).resolves.toBeUndefined();
    expect(w.records[0]!.errorName).toBeUndefined();
  });
});
