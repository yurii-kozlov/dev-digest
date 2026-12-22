/** PR brief use cases with fake ports (SPEC-08). No DB, network or model. */
import { describe, it, expect, vi } from 'vitest';
import { StructuredOutputError } from '@devdigest/reviewer-core';
import type { BlastRadiusResponse, PrBriefRecord, PrDetail, PrIntent } from '@devdigest/shared';
import { BriefService, type BriefLimits } from '../src/modules/brief/application/brief.service.js';
import type {
  BriefDoc,
  BriefFactReader,
  BriefLlm,
  BriefModelResult,
  BriefPulls,
  BriefStore,
  PreparedBriefModel,
} from '../src/modules/brief/application/ports.js';
import { extractLinkRefs } from '../src/modules/intent/index.js';
import { AppError, ConfigError, NotFoundError } from '../src/platform/errors.js';
import { TimeoutError } from '../src/platform/resilience.js';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const REPO = { owner: 'acme', name: 'api' };

type WriteRequest = Parameters<PreparedBriefModel['write']>[0];

const answer = (summary = 'SUMMARY-FROM-MODEL'): BriefModelResult => ({
  data: {
    summary,
    risks: [{ kind: 'k', title: 't', explanation: 'e', severity: 'high', file_refs: ['src/a.ts', 'no.ts'] }],
    review_focus: [{ file: 'src/a.ts', line: 900, reason: 'r' }],
  },
  model: 'served-model',
  tokensIn: 1200,
  tokensOut: 300,
  costUsd: 0.012,
  attempts: 1,
});

const detail = (over: Partial<PrDetail> = {}): PrDetail => ({
  id: 'p1',
  number: 482,
  title: 'TITLE-PAYLOAD',
  author: 'a',
  branch: 'f',
  base: 'main',
  head_sha: 'sha-1',
  additions: 1,
  deletions: 0,
  files_count: 1,
  status: 'open',
  body: 'BODY-PAYLOAD. Closes #471.',
  files: [{ path: 'src/a.ts', additions: 1, deletions: 0, patch: '@@ -1,2 +1,3 @@\n+PATCH-PAYLOAD' }],
  commits: [{ sha: 'sha-1', message: 'm', author: 'a', committed_at: null }],
  linked_issue: null,
  ...over,
});

interface Options {
  detail?: PrDetail;
  stored?: PrDetail;
  source?: 'github' | 'stored';
  refresh?: () => Promise<never>;
  write?: (req: WriteRequest, n: number) => Promise<BriefModelResult>;
  prepare?: () => Promise<never>;
  intent?: () => Promise<PrIntent | null>;
  blast?: () => Promise<BlastRadiusResponse>;
  docs?: () => Promise<BriefDoc[]>;
  issue?: BriefFactReader['issue'];
  save?: () => Promise<void>;
  limits?: Partial<BriefLimits>;
}

function world(opts: Options = {}) {
  const records = new Map<string, PrBriefRecord>();
  const writes: WriteRequest[] = [];
  const logs: Array<{ level: 'info' | 'warn'; obj: Record<string, unknown>; msg: string }> = [];
  const issueReads: number[] = [];
  const state = { headSha: (opts.detail ?? detail()).head_sha };
  let factReads = 0;

  const store: BriefStore = {
    get: async (prId) => records.get(prId) ?? null,
    save: async (prId, record) => {
      await opts.save?.();
      records.set(prId, record);
    },
  };
  const pulls: BriefPulls = {
    findPull: async (ws, prId) =>
      ws === 'ws' && prId === 'p1' ? { repoId: 'r1', repo: REPO, headSha: state.headSha } : undefined,
    refreshDetail: async () => {
      if (opts.refresh) return opts.refresh();
      return { detail: opts.detail ?? detail(), source: opts.source ?? 'github' };
    },
    storedDetail: async () => opts.stored ?? detail(),
  };
  const facts: BriefFactReader = {
    intent: async () => {
      factReads++;
      return opts.intent ? opts.intent() : null;
    },
    blast: async () =>
      opts.blast
        ? opts.blast()
        : { changed_symbols: [], downstream: [], summary: 'no callers', degraded: false },
    attachedDocs: async () => (opts.docs ? opts.docs() : []),
    issue: async (repo, number) => {
      issueReads.push(number);
      if (opts.issue) return opts.issue(repo, number);
      return { number, title: 'ISSUE-TITLE', body: 'ISSUE-PAYLOAD', state: 'open' };
    },
    issueLinks: extractLinkRefs,
    roleOf: () => 'core',
  };
  const llm: BriefLlm = {
    prepare: async () => {
      if (opts.prepare) return opts.prepare();
      return {
        provider: 'openai',
        model: 'chosen-model',
        instructions: 'system prompt',
        schemaText: '{}',
        write: async (req) => {
          writes.push(req);
          return opts.write ? opts.write(req, writes.length) : answer();
        },
      };
    },
  };
  let ids = 0;
  const service = new BriefService({
    store,
    pulls,
    facts,
    llm,
    tokens: { count: (s) => Math.ceil(s.length / 4) },
    promptLogMode: 'standard',
    newId: () => `corr-${++ids}`,
    now: () => NOW,
    limits: opts.limits,
  });
  const log = {
    info: (obj: object, msg: string) => void logs.push({ level: 'info', obj: obj as Record<string, unknown>, msg }),
    warn: (obj: object, msg: string) => void logs.push({ level: 'warn', obj: obj as Record<string, unknown>, msg }),
  };
  return {
    service,
    records,
    writes,
    logs,
    issueReads,
    state,
    factReads: () => factReads,
    generate: () => service.generate('ws', 'p1', log),
    resultLog: () => logs.filter((l) => l.msg.startsWith('brief: generation')).at(-1)!.obj,
  };
}

const failure = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error('expected a failure');
    },
    (e: unknown) => e as AppError,
  );
const inputOf = (record: PrBriefRecord, name: string) => record.inputs.find((i) => i.input === name);
const later = <T>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms));
const never = () => new Promise<never>(() => undefined);

const OLD: PrBriefRecord = {
  pr_id: 'p1',
  head_sha: 'sha-0',
  generated_at: '2026-12-01T00:00:00.000Z',
  stale: false,
  intent: null,
  blast: null,
  summary: 'OLD',
  risks: { risks: [] },
  review_focus: [],
  history: null,
  inputs: [],
  provider: 'openai',
  model: 'm',
  tokens_in: 1,
  tokens_out: 1,
  cost_usd: null,
};

describe('BriefService.generate', () => {
  it('AC-1: returns and stores a grounded record with the model, cost and head commit', async () => {
    const w = world();
    const record = await w.generate();

    expect(record).toMatchObject({
      pr_id: 'p1',
      head_sha: 'sha-1',
      generated_at: NOW.toISOString(),
      stale: false,
      summary: 'SUMMARY-FROM-MODEL',
      risks: { risks: [{ file_refs: ['src/a.ts'] }] },
      review_focus: [{ file: 'src/a.ts', line: 3, reason: 'r' }],
      history: null,
      provider: 'openai',
      model: 'served-model',
      tokens_in: 1200,
      tokens_out: 300,
      cost_usd: 0.012,
    });
    expect(w.records.get('p1')).toEqual(record);
    expect(w.writes).toHaveLength(1);
  });

  it('AC-1: the record carries the intent and blast radius it was based on', async () => {
    const w = world({
      intent: async () =>
        ({ summary: 'why', in_scope: ['a'], out_of_scope: ['b'], risk_areas: [], confidence: 'high', stale: false }) as unknown as PrIntent,
    });
    const record = await w.generate();
    expect(record.intent).toEqual({ intent: 'why', in_scope: ['a'], out_of_scope: ['b'] });
    expect(record.blast).toEqual({ changed_symbols: [], downstream: [], summary: 'no callers' });
  });

  it('AC-9: a missing intent is reported and nothing is derived for it', async () => {
    const w = world();
    const record = await w.generate();
    expect(record.intent).toBeNull();
    expect(inputOf(record, 'intent')).toMatchObject({ status: 'missing', reason: 'not_generated' });
    // One read of the stored intent and one model call: no classification.
    expect(w.factReads()).toBe(1);
    expect(w.writes).toHaveLength(1);
  });

  it('AC-9: facts that fail to load do not block the generation', async () => {
    const boom = async (): Promise<never> => {
      throw new Error('boom');
    };
    const w = world({ intent: boom, blast: boom, docs: boom });
    const record = await w.generate();
    expect(record.blast).toBeNull();
    expect(inputOf(record, 'intent')).toMatchObject({ status: 'missing', reason: 'unreadable' });
    expect(inputOf(record, 'blast_radius')).toMatchObject({ status: 'missing', reason: 'index_incomplete' });
    expect(inputOf(record, 'specs')).toMatchObject({ status: 'missing', reason: 'unreadable' });
  });

  it('AC-7: when GitHub is unreachable the stored PR is used and said to be outdated', async () => {
    const w = world({ source: 'stored', detail: detail({ head_sha: 'sha-2' }) });
    const record = await w.generate();
    expect(record.head_sha).toBe('sha-2');
    expect(inputOf(record, 'diff_stats')).toMatchObject({ status: 'partial', reason: 'outdated' });
  });

  it('NFR-2: a refresh slower than its limit falls back to the stored PR', async () => {
    const w = world({ refresh: never, stored: detail({ title: 'STORED' }), limits: { refreshMs: 10 } });
    await w.generate();
    expect(w.writes[0]!.userMessage).toContain('STORED');
  });

  it('EC-13: a commit that arrives during the model call is stored under the old head and reported stale', async () => {
    const w = world({
      write: async () => {
        w.state.headSha = 'sha-9';
        return answer();
      },
    });
    const record = await w.generate();
    expect(record).toMatchObject({ head_sha: 'sha-1', stale: true });
  });

  it('EC-16: a PR without changed files gets a brief with a summary and empty lists', async () => {
    const w = world({
      detail: detail({ files: [], files_count: 0, additions: 0, deletions: 0 }),
    });
    const record = await w.generate();
    expect(record.summary).toBe('SUMMARY-FROM-MODEL');
    expect(record.risks).toEqual({ risks: [] });
    expect(record.review_focus).toEqual([]);
    expect(w.records.get('p1')).toEqual(record);
  });

  it('NFR-4: a PR of another workspace is NotFoundError, without a model call', async () => {
    const w = world();
    await expect(w.service.generate('other', 'p1', { info() {}, warn() {} })).rejects.toBeInstanceOf(NotFoundError);
    await expect(w.service.get('other', 'p1')).rejects.toBeInstanceOf(NotFoundError);
    expect(w.writes).toHaveLength(0);
  });
});

describe('linked issue (A3, D6)', () => {
  it('is read once from GitHub when the refresh did not return it', async () => {
    const w = world();
    const record = await w.generate();
    expect(w.issueReads).toEqual([471]);
    expect(w.writes[0]!.userMessage).toContain('ISSUE-PAYLOAD');
    expect(inputOf(record, 'linked_issue')).toMatchObject({ status: 'included', refs: ['acme/api#471'] });
  });

  it('is not read again when the refresh already returned that issue', async () => {
    const w = world({
      detail: detail({ linked_issue: { number: 471, title: 'T', body: 'FROM-REFRESH', state: 'open' } }),
    });
    await w.generate();
    expect(w.issueReads).toEqual([]);
    expect(w.writes[0]!.userMessage).toContain('FROM-REFRESH');
  });

  it('EC-7: an issue of another repo is never read and the adapter match is not trusted', async () => {
    const w = world({
      detail: detail({
        body: 'Closes other/lib#5',
        linked_issue: { number: 5, title: 'T', body: 'WRONG-REPO-ISSUE', state: 'open' },
      }),
    });
    const record = await w.generate();
    expect(w.issueReads).toEqual([]);
    expect(w.writes[0]!.userMessage).not.toContain('WRONG-REPO-ISSUE');
    expect(inputOf(record, 'linked_issue')).toMatchObject({
      status: 'missing',
      reason: 'unreadable',
      omitted_refs: ['other/lib#5'],
    });
  });

  it('a missing GitHub token makes the issue unreadable, never a config error', async () => {
    const w = world({
      issue: async () => {
        throw new ConfigError('GITHUB_TOKEN is not configured');
      },
    });
    const record = await w.generate();
    expect(inputOf(record, 'linked_issue')).toMatchObject({ status: 'missing', reason: 'unreadable' });
  });

  it('NFR-2: an issue read slower than its limit is unreadable', async () => {
    const w = world({ issue: never, limits: { issueMs: 10 } });
    const record = await w.generate();
    expect(inputOf(record, 'linked_issue')).toMatchObject({ status: 'missing', reason: 'unreadable' });
  });
});

describe('single generation per PR (NFR-3)', () => {
  it('a request during a generation gets the same result with one model call', async () => {
    const w = world({ write: () => later(30, answer()) });
    const [a, b] = await Promise.all([w.generate(), w.generate()]);
    expect(a).toEqual(b);
    expect(w.writes).toHaveLength(1);
  });

  it('a later request makes a new call and replaces the brief (AC-7)', async () => {
    const w = world({ write: async (_req, n) => answer(`brief ${n}`) });
    await w.generate();
    await w.generate();
    expect(w.writes).toHaveLength(2);
    expect(w.records.size).toBe(1);
    expect(w.records.get('p1')!.summary).toBe('brief 2');
  });

  it('a later request works after a failure', async () => {
    const w = world({
      write: async (_req, n) => {
        if (n === 1) throw new Error('503');
        return answer();
      },
    });
    await expect(w.generate()).rejects.toThrow('The model call failed');
    await expect(w.generate()).resolves.toMatchObject({ summary: 'SUMMARY-FROM-MODEL' });
  });
});

describe('failures (AC-10, AC-11, AC-12)', () => {
  const expect502 = (err: AppError) => {
    expect(err.code).toBe('external_service_error');
    expect(err.statusCode).toBe(502);
    expect(err.details).toBeUndefined();
    expect(err.message).not.toContain('PAYLOAD');
  };

  it('a failing model is 502 and keeps the stored brief', async () => {
    const w = world({
      write: async () => {
        throw new Error('provider said PROVIDER-PAYLOAD');
      },
    });
    w.records.set('p1', OLD);
    expect502(await failure(w.generate()));
    expect(w.records.get('p1')).toEqual(OLD);
    expect(w.resultLog()).toMatchObject({ cause: 'provider_error', requests: null });
    expect(JSON.stringify(w.logs)).not.toContain('PROVIDER-PAYLOAD');
  });

  it('an invalid answer is 502, keeps the stored brief and counts two requests', async () => {
    const w = world({
      write: async () => {
        throw new StructuredOutputError('RAW-PAYLOAD', {
          model: 'm',
          tokensIn: 40,
          tokensOut: 20,
          costUsd: 0.5,
        });
      },
    });
    w.records.set('p1', OLD);
    const err = await failure(w.generate());
    expect502(err);
    expect(err.message).not.toContain('RAW-PAYLOAD');
    expect(w.records.get('p1')).toEqual(OLD);
    expect(w.resultLog()).toMatchObject({
      cause: 'invalid_output',
      requests: 2,
      tokensIn: 40,
      tokensOut: 20,
      costUsd: 0.5,
    });
    expect(JSON.stringify(w.logs)).not.toContain('RAW-PAYLOAD');
  });

  it('a model slower than the time limit is 502, is aborted, and its late answer is not stored', async () => {
    const w = world({ write: () => later(80, answer()), limits: { totalMs: 25 } });
    w.records.set('p1', OLD);
    const err = await failure(w.generate());
    expect502(err);
    expect(w.writes[0]!.signal.aborted).toBe(true);
    await later(120, null);
    expect(w.records.get('p1')).toEqual(OLD);
    expect(w.resultLog()).toMatchObject({ cause: 'timeout', requests: null });
  });

  it('B-3: a model call that times out before the service timer is reported as a time-out', async () => {
    // Only the clock is faked: the service's own timer stays real and cannot fire here.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const w = world({
        write: async (req) => {
          // The adapter's timer wins: the time limit has passed, the abort has not fired yet.
          vi.setSystemTime(Date.now() + req.timeoutMs);
          throw new TimeoutError(req.timeoutMs);
        },
      });
      const err = await failure(w.generate());
      expect(w.writes[0]!.signal.aborted).toBe(false);
      expect({ message: err.message, cause: w.resultLog().cause }).toEqual({
        message: 'The brief took too long to generate',
        cause: 'timeout',
      });
      expect502(err);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a new request after a timeout starts a new generation', async () => {
    const w = world({
      write: (_req, n) => (n === 1 ? never() : Promise.resolve(answer())),
      limits: { totalMs: 25 },
    });
    await expect(w.generate()).rejects.toThrow('took too long');
    await expect(w.generate()).resolves.toMatchObject({ summary: 'SUMMARY-FROM-MODEL' });
  });

  it('AC-12: a missing provider key stays config_error and no model is called', async () => {
    const w = world({
      prepare: async () => {
        throw new ConfigError('OPENAI_API_KEY is not configured');
      },
    });
    const err = await failure(w.generate());
    expect(err.code).toBe('config_error');
    expect(err.statusCode).toBe(500);
    expect(w.writes).toHaveLength(0);
    expect(w.resultLog()).toMatchObject({ cause: 'config_error', requests: 0 });
  });

  it('an unexpected failure is a fixed internal_error and logs no stored text', async () => {
    const w = world({
      save: async () => {
        throw new Error('Failed query, params: SUMMARY-FROM-MODEL BODY-PAYLOAD');
      },
    });
    const err = await failure(w.generate());
    expect(err).toMatchObject({
      code: 'internal_error',
      statusCode: 500,
      message: 'The brief could not be generated',
      details: undefined,
    });
    expect(w.resultLog()).toMatchObject({ cause: 'internal' });
    expect(JSON.stringify(w.logs)).not.toMatch(/SUMMARY-FROM-MODEL|BODY-PAYLOAD/);
  });
});

describe('logs (NFR-8)', () => {
  it('writes one input record and one result record, without any payload', async () => {
    const w = world({
      docs: async () => [{ path: 'specs/a.md', status: 'included', content: 'DOC-PAYLOAD' }],
    });
    await w.generate();

    const inputs = w.logs.filter((l) => l.obj.event === 'prompt.assembled');
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.obj).toMatchObject({ prId: 'p1', call: 'risk_brief', overBudget: false });
    const sections = inputs[0]!.obj.sections as Array<{ name: string; source: string; chars: number }>;
    expect(sections.map((s) => s.name)).toEqual(
      expect.arrayContaining(['system', 'response_schema', 'pr_title', 'pr_description', 'linked_issue', 'specs']),
    );
    for (const s of sections) expect(s.chars).toBeGreaterThan(0);

    const results = w.logs.filter((l) => l.msg.startsWith('brief: generation'));
    expect(results).toHaveLength(1);
    expect(results[0]!.obj).toMatchObject({
      prId: 'p1',
      commit: 'sha-1',
      provider: 'openai',
      model: 'served-model',
      requests: 1,
      tokensIn: 1200,
      tokensOut: 300,
      costUsd: 0.012,
      dropped: { risks: 0, file_refs: 1, review_focus: 0 },
      cause: null,
      durationMs: expect.any(Number),
    });
    expect(results[0]!.obj.correlationId).toBe(inputs[0]!.obj.correlationId);
    expect(JSON.stringify(w.logs)).not.toMatch(
      /TITLE-PAYLOAD|BODY-PAYLOAD|ISSUE-PAYLOAD|DOC-PAYLOAD|PATCH-PAYLOAD|SUMMARY-FROM-MODEL/,
    );
  });
});

describe('BriefService.get', () => {
  it('AC-6: returns null or the stored brief with stale computed, without a model call', async () => {
    const w = world();
    expect(await w.service.get('ws', 'p1')).toBeNull();
    w.records.set('p1', OLD);
    expect(await w.service.get('ws', 'p1')).toEqual({ ...OLD, stale: true });
    w.records.set('p1', { ...OLD, head_sha: 'sha-1' });
    expect(await w.service.get('ws', 'p1')).toMatchObject({ stale: false });
    expect(w.writes).toHaveLength(0);
  });
});
