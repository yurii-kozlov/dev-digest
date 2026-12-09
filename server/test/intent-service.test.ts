import { describe, it, expect, beforeEach } from 'vitest';
import { PrIntent, type IntentClassification } from '@devdigest/shared';
import { IntentService } from '../src/modules/intent/application/intent.service.js';
import type {
  IntentClassifierLlm,
  IntentSourceFetcher,
  IntentStore,
} from '../src/modules/intent/application/ports.js';
import type { IntentChangedFile, IntentPull, IntentRecord, StoredIntent } from '../src/modules/intent/domain/intent.js';
import type { PromptLogMode } from '../src/platform/prompt-log.js';
import { NotFoundError } from '../src/platform/errors.js';

const SK = 'sk-abcdefghijklmnopqrstuvwx';

const PULL: IntentPull = {
  id: 'pr-1',
  number: 7,
  title: 'Add rate limiting',
  body: 'Adds limiter.',
  headSha: 'sha-1',
  repo: { owner: 'acme', name: 'api' },
};

class FakeStore implements IntentStore {
  pull: IntentPull | undefined = PULL;
  files: IntentChangedFile[] = [
    { path: 'src/a.ts', additions: 1, deletions: 0, patch: '@@ -1 +1,2 @@ fn\n+DIFF_BODY_LINE' },
  ];
  stored: StoredIntent | undefined;
  upserts: IntentRecord[] = [];
  async findPull(_w: string, id: string) {
    return this.pull && this.pull.id === id ? this.pull : undefined;
  }
  async listChangedFiles() {
    return this.files;
  }
  async get() {
    return this.stored;
  }
  async upsert(_id: string, r: IntentRecord) {
    this.upserts.push(r);
  }
}

class FakeFetcher implements IntentSourceFetcher {
  issues: Record<number, { title: string; body: string }> = {};
  files: Record<string, string> = {};
  fetched: string[] = [];
  failWith: Error | null = null;
  async fetchIssue(ref: { repo: { owner: string; name: string }; number: number }) {
    this.fetched.push(`issue:${ref.repo.owner}/${ref.repo.name}#${ref.number}`);
    if (this.failWith) throw this.failWith;
    return this.issues[ref.number] ?? { title: 'ISSUE TITLE', body: 'ISSUE BODY SECRET-TEXT' };
  }
  async fetchFile(ref: { repo: { owner: string; name: string }; ref: string; path: string }) {
    this.fetched.push(`file:${ref.repo.owner}/${ref.repo.name}:${ref.path}`);
    if (this.failWith) throw this.failWith;
    return this.files[ref.path] ?? 'SPEC FILE TEXT';
  }
}

class FakeLlm implements IntentClassifierLlm {
  messages: { userMessage: string; correlationId: string }[] = [];
  data: IntentClassification = {
    summary: 'Adds a limiter',
    in_scope: ['limiter'],
    out_of_scope: [],
    risk_areas: [],
    confidence: 'high',
    missing_context: [],
  };
  fail: Error | null = null;
  async describeModel() {
    return 'openai/gpt-4.1';
  }
  async classify(_w: string, req: { prId: string; userMessage: string; correlationId: string }) {
    if (this.fail) throw this.fail;
    this.messages.push(req);
    return {
      data: this.data,
      provider: 'openai',
      model: 'gpt-4.1',
      tokensIn: 10,
      tokensOut: 5,
      costUsd: 0.001,
      systemPrompt: `Classify the PR. api_key=${SK}`,
    };
  }
}

describe('IntentService', () => {
  let store: FakeStore;
  let fetcher: FakeFetcher;
  let llm: FakeLlm;
  let logs: { level: string; obj: unknown }[];
  const NOW = new Date('2026-01-02T03:04:05.000Z');

  const make = (mode: PromptLogMode = 'standard') =>
    new IntentService({
      store,
      fetcher,
      llm,
      tokens: { count: (t) => Math.ceil(t.length / 4) },
      log: {
        info: (obj) => logs.push({ level: 'info', obj }),
        warn: (obj) => logs.push({ level: 'warn', obj }),
      },
      promptLogMode: mode,
      newId: () => 'gen-id',
      now: () => NOW,
    });

  beforeEach(() => {
    store = new FakeStore();
    fetcher = new FakeFetcher();
    llm = new FakeLlm();
    logs = [];
  });

  it('never fetches refs to another repository: unsupported + listed in missing_context', async () => {
    store.pull = { ...PULL, body: 'Fixes other-org/private#5 and https://github.com/other-org/private/blob/main/spec.md' };
    const intent = await make().classify('ws', 'pr-1');
    expect(fetcher.fetched).toEqual([]);
    const other = intent.sources.filter((s) => s.status === 'unsupported');
    expect(other).toHaveLength(2);
    expect(intent.missing_context.some((m) => m.includes('other-org/private#5'))).toBe(true);
    expect(intent.confidence).not.toBe('high');
    expect(llm.messages[0]!.userMessage).not.toContain('SECRET-TEXT');
  });

  it('fetches same-repo refs (case-insensitive) and includes their text', async () => {
    store.pull = { ...PULL, body: 'Closes ACME/API#3' };
    const intent = await make().classify('ws', 'pr-1');
    expect(fetcher.fetched).toEqual(['issue:ACME/API#3']);
    expect(intent.sources.find((s) => s.status === 'fetched')).toBeDefined();
    expect(llm.messages[0]!.userMessage).toContain('ISSUE BODY SECRET-TEXT');
  });

  it('an unreachable fetch invents no text and is reported in missing_context', async () => {
    store.pull = { ...PULL, body: 'Closes #3' };
    fetcher.failWith = new Error('404 not found');
    const intent = await make().classify('ws', 'pr-1');
    const msg = llm.messages[0]!.userMessage;
    expect(msg).toContain('[unreachable]');
    expect(msg).not.toContain('ISSUE');
    expect(intent.sources.find((s) => s.status === 'unreachable')!.note).toBe('404 not found');
    expect(intent.missing_context.some((m) => m.includes('could not be read'))).toBe(true);
    expect(intent.confidence).toBe('medium');
  });

  it('an empty description caps confidence at low with nothing fetched', async () => {
    store.pull = { ...PULL, body: '   ' };
    const intent = await make().classify('ws', 'pr-1');
    expect(intent.confidence).toBe('low');
    expect(intent.missing_context).toContain('The PR description is empty.');
  });

  it('classifier message has hunk headers but no diff body lines', async () => {
    await make().classify('ws', 'pr-1');
    const msg = llm.messages[0]!.userMessage;
    expect(msg).toContain('@@ -1 +1,2 @@ fn');
    expect(msg).not.toContain('DIFF_BODY_LINE');
  });

  it('very long ref, note and error still produce a PrIntent that passes the contract', async () => {
    const longPath = 'p'.repeat(900);
    store.pull = {
      ...PULL,
      body: `https://github.com/acme/api/blob/main/${longPath}.md https://jira.x.io/${'q'.repeat(900)}`,
    };
    fetcher.failWith = new Error('e'.repeat(1000));
    const intent = await make().classify('ws', 'pr-1');
    for (const s of intent.sources) {
      expect(s.ref.length).toBeLessThanOrEqual(500);
      expect((s.note ?? '').length).toBeLessThanOrEqual(200);
    }
    expect(PrIntent.safeParse(intent).success).toBe(true);
  });

  it('returns the same created_at that it stores', async () => {
    const intent = await make().classify('ws', 'pr-1');
    expect(store.upserts).toHaveLength(1);
    expect(intent.created_at).toBe(store.upserts[0]!.createdAt.toISOString());
    expect(intent.created_at).toBe(NOW.toISOString());
    expect(intent.head_sha).toBe('sha-1');
    expect(intent.stale).toBe(false);
  });

  it('throws NotFoundError for an unknown PR', async () => {
    store.pull = undefined;
    await expect(make().classify('ws', 'pr-1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(make().get('ws', 'pr-1')).rejects.toBeInstanceOf(NotFoundError);
  });

  describe.each(['standard', 'verbose'] as const)('prompt logs in %s mode', (mode) => {
    it('never leak secrets, diff, fetched text or PR body; every event has correlationId, model, sections', async () => {
      store.pull = {
        ...PULL,
        body: `Closes #3. Body-secret ${SK} see https://jira.x.io/browse/A-1?token=URLSECRET`,
      };
      await make(mode).classify('ws', 'pr-1', undefined, 'corr-9');
      const json = JSON.stringify(logs);
      for (const needle of [SK, 'URLSECRET', 'DIFF_BODY_LINE', 'ISSUE BODY SECRET-TEXT', 'Body-secret', 'Adds limiter']) {
        expect(json).not.toContain(needle);
      }
      const ev = logs.map((l) => l.obj as Record<string, unknown>).find((o) => o.event === 'prompt.assembled')!;
      expect(ev).toMatchObject({ correlationId: 'corr-9', model: 'gpt-4.1', mode, call: 'intent_classifier' });
      const sections = ev.sections as { name: string; source: string; chars: number; tokensEst: number; preview?: string }[];
      expect(sections.length).toBeGreaterThan(3);
      for (const s of sections) {
        expect(s).toMatchObject({ name: expect.any(String), source: expect.any(String), chars: expect.any(Number), tokensEst: expect.any(Number) });
        if (s.preview !== undefined) expect(s.source).toBe('template');
      }
      const previews = sections.filter((s) => s.preview !== undefined);
      if (mode === 'verbose') {
        expect(previews.map((s) => s.name)).toEqual(['system']);
        expect(previews[0]!.preview).toContain('[REDACTED]');
      } else {
        expect(previews).toEqual([]);
      }
    });
  });

  describe('ensureForReview', () => {
    const stored = (over: Partial<StoredIntent> = {}): StoredIntent => ({
      ...llm.data,
      pr_id: 'pr-1',
      sources: [],
      head_sha: 'old-sha',
      provider: 'openai',
      model: 'gpt-4.1',
      created_at: NOW.toISOString(),
      ...over,
    });

    it('reuses a stale stored intent without classifying', async () => {
      store.stored = stored();
      const r = await make().ensureForReview('ws', 'pr-1');
      expect(r.derived).toBe(false);
      expect(r.intent).toMatchObject({ stale: true, head_sha: 'old-sha' });
      expect(llm.messages).toHaveLength(0);
      expect(store.upserts).toHaveLength(0);
    });

    it('derives when none is stored', async () => {
      const r = await make().ensureForReview('ws', 'pr-1');
      expect(r.derived).toBe(true);
      expect(r.intent?.stale).toBe(false);
      expect(llm.messages[0]!.correlationId).toBe('gen-id');
    });

    it('returns intent null and warns when the LLM fails', async () => {
      llm.fail = new Error('llm down');
      const r = await make().ensureForReview('ws', 'pr-1', undefined, 'c1');
      expect(r).toEqual({ intent: null, derived: false });
      expect(logs.some((l) => l.level === 'warn' && JSON.stringify(l.obj).includes('c1'))).toBe(true);
    });
  });
});
