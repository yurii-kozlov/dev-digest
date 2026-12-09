import type { IntentSource, PrIntent } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import { buildPromptLogEvent, type PromptLogMode } from '../../../platform/prompt-log.js';
import {
  MAX_SOURCE_CHARS,
  buildIntentUserMessage,
  finalizeConfidence,
  isStale,
  mergeMissingContext,
  truncate,
  clip,
  type IntentMessageSource,
  type IntentPull,
  type IntentRecord,
  type StoredIntent,
} from '../domain/intent.js';
import { extractLinkRefs, type LinkRef, type RepoName } from '../domain/links.js';
import type {
  IntentClassifierLlm,
  IntentLog,
  IntentSourceFetcher,
  IntentStore,
  TokenCounter,
} from './ports.js';

const MAX_REF_CHARS = 500;
const MAX_NOTE_CHARS = 200;

const repoLabel = (r: RepoName) => `${r.owner}/${r.name}`;
const sameRepo = (a: RepoName, b: RepoName) =>
  a.owner.toLowerCase() === b.owner.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase();

/**
 * Only the PR's own repository is read. A description can name any `owner/repo`,
 * and the GitHub token may reach private repos the PR has nothing to do with;
 * their content must not flow into a third-party LLM, the DB or the UI.
 */
function otherRepo(kind: IntentSource['kind'], ref: string) {
  const note = "another repository: only the PR's own repository is read";
  return {
    source: { kind, ref, status: 'unsupported' as const, note },
    message: { kind, ref, status: 'unsupported' as const },
  };
}

function withStale(stored: StoredIntent, pull: IntentPull): PrIntent {
  return { ...stored, stale: isStale(stored.head_sha, pull.headSha) };
}

/**
 * Intent use cases: read the PR's stored intent, classify it with one cheap
 * structured call, and (for reviews) derive it on demand when none exists.
 * Talks to the world only through ports.
 */
export class IntentService {
  private readonly store: IntentStore;
  private readonly fetcher: IntentSourceFetcher;
  private readonly llm: IntentClassifierLlm;
  private readonly tokens: TokenCounter;
  private readonly log?: IntentLog;
  private readonly promptLogMode: PromptLogMode;
  private readonly newId: () => string;
  private readonly now: () => Date;

  constructor(deps: {
    store: IntentStore;
    fetcher: IntentSourceFetcher;
    llm: IntentClassifierLlm;
    tokens: TokenCounter;
    log?: IntentLog;
    /** Prompt log detail; `verbose` is only ever passed for a local dev API. */
    promptLogMode?: PromptLogMode;
    /** Correlation-ID generator (injected: no randomness inside the use case). */
    newId: () => string;
    /** Clock (injected, like newId), so the stored and returned created_at agree. */
    now: () => Date;
  }) {
    this.store = deps.store;
    this.fetcher = deps.fetcher;
    this.llm = deps.llm;
    this.tokens = deps.tokens;
    this.log = deps.log;
    this.promptLogMode = deps.promptLogMode ?? 'standard';
    this.newId = deps.newId;
    this.now = deps.now;
  }

  /** `provider/model` the intent classifier would use (for run-log labels). */
  describeModel(workspaceId: string): Promise<string> {
    return this.llm.describeModel(workspaceId);
  }

  /** The PR's stored intent with `stale` computed, or null when none was derived yet. */
  async get(workspaceId: string, prId: string): Promise<PrIntent | null> {
    const pull = await this.requirePull(workspaceId, prId);
    const stored = await this.store.get(workspaceId, prId);
    return stored ? withStale(stored, pull) : null;
  }

  /**
   * Classify (or re-classify) the PR now and store the result against its head SHA.
   * `correlationId` ties this call's log lines to the review run that triggered it;
   * a manual classify gets a fresh one.
   */
  async classify(
    workspaceId: string,
    prId: string,
    log: IntentLog | undefined = this.log,
    correlationId: string = this.newId(),
  ): Promise<PrIntent> {
    const started = Date.now();
    const pull = await this.requirePull(workspaceId, prId);
    const files = await this.store.listChangedFiles(prId);

    const refs = extractLinkRefs(pull.body);
    const resolved = await Promise.all(refs.map((r) => this.resolve(r, pull)));
    const linked = resolved.filter((r): r is NonNullable<typeof r> => r !== null);

    const description = pull.body?.trim() ? pull.body : null;
    const { message, sections } = buildIntentUserMessage({
      title: pull.title,
      description,
      sources: linked.map((l) => l.message),
      files,
    });

    const sources: IntentSource[] = [
      { kind: 'pr_title', ref: `#${pull.number}`, status: 'included', chars: pull.title.length },
      {
        kind: 'pr_description',
        ref: `#${pull.number}`,
        status: 'included',
        chars: description?.length ?? 0,
        note: description ? null : 'empty',
      },
      ...linked.map((l) => l.source),
      { kind: 'changed_files', ref: `${files.length} file(s)`, status: 'included', chars: sections.find((s) => s.name === 'changed_files')?.chars ?? 0 },
    ];

    const res = await this.llm.classify(workspaceId, { prId, userMessage: message, correlationId });

    const descriptionEmpty = description === null;
    const confidence = finalizeConfidence(res.data.confidence, {
      descriptionEmpty,
      fetchedCount: sources.filter((s) => s.status === 'fetched').length,
      degradedCount: sources.filter((s) => s.status === 'unreachable' || s.status === 'unsupported').length,
    });
    const classification = {
      ...res.data,
      confidence,
      missing_context: mergeMissingContext(res.data.missing_context, sources, descriptionEmpty),
    };

    const record: IntentRecord = {
      classification,
      createdAt: this.now(),
      sources,
      headSha: pull.headSha,
      provider: res.provider,
      model: res.model,
      tokensIn: res.tokensIn,
      tokensOut: res.tokensOut,
      costUsd: res.costUsd,
    };
    await this.store.upsert(prId, record);

    // Structure only: section names, sources and sizes. Never PR text, fetched
    // issue/spec/plan content or diff (see platform/prompt-log.ts).
    log?.info(
      {
        ...buildPromptLogEvent({
          correlationId,
          call: 'intent_classifier',
          provider: res.provider,
          model: res.model,
          mode: this.promptLogMode,
          sections: [
            { name: 'system', source: 'template', text: res.systemPrompt },
            ...sections.map((s) => ({ name: s.name, source: s.source, text: s.text })),
          ],
          countTokens: (t) => this.tokens.count(t),
        }),
        prId,
      },
      'prompt: assembled',
    );
    log?.info(
      {
        correlationId,
        prId,
        call: 'intent_classifier',
        provider: res.provider,
        model: res.model,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        costUsd: res.costUsd,
        durationMs: Date.now() - started,
        sources: sources.map((s) => ({ kind: s.kind, ref: s.ref, status: s.status })),
        confidence,
      },
      'intent: classify done',
    );

    return {
      ...classification,
      pr_id: prId,
      sources,
      head_sha: pull.headSha,
      provider: res.provider,
      model: res.model,
      stale: false,
      created_at: record.createdAt.toISOString(),
    };
  }

  /**
   * Intent for a review run. A stored intent is reused as is (even when stale:
   * it is never silently overwritten). With none stored, derive it now; a
   * failure never fails the review, it just runs without intent.
   */
  async ensureForReview(
    workspaceId: string,
    prId: string,
    log: IntentLog | undefined = this.log,
    correlationId: string = this.newId(),
  ): Promise<{ intent: PrIntent | null; derived: boolean }> {
    try {
      const existing = await this.get(workspaceId, prId);
      if (existing) return { intent: existing, derived: false };
      return { intent: await this.classify(workspaceId, prId, log, correlationId), derived: true };
    } catch (err) {
      log?.warn(
        { correlationId, prId, err: (err as Error).message },
        'intent: derive failed, reviewing without intent',
      );
      return { intent: null, derived: false };
    }
  }

  private async requirePull(workspaceId: string, prId: string): Promise<IntentPull> {
    const pull = await this.store.findPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  /** Fetch one ref through the port. Null = nothing to record (e.g. the PR itself). */
  private async resolve(
    ref: LinkRef,
    pull: IntentPull,
  ): Promise<{ source: IntentSource; message: IntentMessageSource } | null> {
    if (ref.type === 'unsupported') {
      const source: IntentSource = {
        kind: 'other',
        ref: clip(ref.url, MAX_REF_CHARS),
        status: 'unsupported',
        note: clip(ref.reason, MAX_NOTE_CHARS),
      };
      return { source, message: { kind: source.kind, ref: source.ref, status: 'unsupported' } };
    }

    if (ref.type === 'issue') {
      const repo = ref.repo ?? pull.repo;
      if (sameRepo(repo, pull.repo) && ref.number === pull.number) return null;
      const label = clip(`${repoLabel(repo)}#${ref.number}`, MAX_REF_CHARS);
      if (!sameRepo(repo, pull.repo)) return otherRepo(ref.kind, label);
      try {
        const issue = await this.fetcher.fetchIssue({ repo, number: ref.number });
        const text = truncate(`${issue.title}\n\n${issue.body}`.trim(), MAX_SOURCE_CHARS);
        return {
          source: { kind: ref.kind, ref: label, status: 'fetched', chars: text.length },
          message: { kind: ref.kind, ref: label, status: 'fetched', text },
        };
      } catch (err) {
        return this.unreachable(ref.kind, label, err);
      }
    }

    const label = clip(`${repoLabel(ref.repo)}@${ref.ref}:${ref.path}`, MAX_REF_CHARS);
    if (!sameRepo(ref.repo, pull.repo)) return otherRepo(ref.sourceKind, label);
    try {
      const text = truncate(await this.fetcher.fetchFile({ repo: ref.repo, ref: ref.ref, path: ref.path }), MAX_SOURCE_CHARS);
      return {
        source: { kind: ref.sourceKind, ref: label, status: 'fetched', chars: text.length },
        message: { kind: ref.sourceKind, ref: label, status: 'fetched', text },
      };
    } catch (err) {
      return this.unreachable(ref.sourceKind, label, err);
    }
  }

  private unreachable(kind: IntentSource['kind'], ref: string, err: unknown) {
    const note = clip((err as Error).message ?? 'fetch failed', MAX_NOTE_CHARS);
    return {
      source: { kind, ref, status: 'unreachable' as const, note },
      message: { kind, ref, status: 'unreachable' as const },
    };
  }
}
