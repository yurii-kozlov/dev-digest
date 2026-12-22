/**
 * PR Brief use cases: read the stored brief, or generate one from the facts with
 * a single structured model call. Talks to the world only through ports, and
 * logs structure and numbers only, never PR text, documents or model output.
 */
import { isStructuredOutputError } from '@devdigest/reviewer-core';
import type { PrBriefRecord, PrDetail } from '@devdigest/shared';
import {
  AppError,
  ConfigError,
  ExternalServiceError,
  InternalError,
  NotFoundError,
} from '../../../platform/errors.js';
import { buildPromptLogEvent, type PromptLogMode } from '../../../platform/prompt-log.js';
import { TimeoutError, withTimeout } from '../../../platform/resilience.js';
import { groundBrief, type DroppedCounts } from '../domain/grounding.js';
import {
  collectFacts,
  describeInputs,
  pickIssueRef,
  type BriefSources,
} from '../domain/input.js';
import { MAX_INPUT_TOKENS } from '../domain/limits.js';
import { buildBriefPrompt } from '../domain/prompt.js';
import type {
  BriefFactReader,
  BriefLlm,
  BriefLog,
  BriefModelResult,
  BriefPull,
  BriefPulls,
  BriefStore,
  PreparedBriefModel,
  TokenCounter,
} from './ports.js';

export interface BriefLimits {
  /** The whole generation (NFR-2). */
  totalMs: number;
  /** The GitHub refresh before the stored PR is used instead. */
  refreshMs: number;
  /** A separate linked-issue read. */
  issueMs: number;
}

export const DEFAULT_BRIEF_LIMITS: BriefLimits = {
  totalMs: 60_000,
  refreshMs: 15_000,
  issueMs: 8_000,
};

const REQUESTS_PER_INVALID_ANSWER = 2;
const CALL = 'risk_brief';
const TOOK_TOO_LONG = 'The brief took too long to generate';

type FailureCause =
  | 'not_found'
  | 'config_error'
  | 'timeout'
  | 'invalid_output'
  | 'provider_error'
  | 'internal';

/** What the result log record says about one generation. */
interface Trace {
  commit: string | null;
  provider: string | null;
  model: string | null;
  /** Null when the provider call itself failed (A8). */
  requests: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  dropped: DroppedCounts | null;
  cause: FailureCause | null;
}

interface Attempt {
  workspaceId: string;
  prId: string;
  correlationId: string;
  pull: BriefPull;
  log: BriefLog;
  trace: Trace;
  signal: AbortSignal;
  deadline: number;
  /** Throws if the time is up, else ends the time limit: what follows is stored. */
  commit: () => void;
}

const errorName = (err: unknown): string => (err instanceof Error ? err.name : typeof err);

export class BriefService {
  /** Running generations by PR: a second request gets the same result (NFR-3). */
  private readonly running = new Map<string, Promise<PrBriefRecord>>();
  private readonly limits: BriefLimits;

  constructor(
    private readonly deps: {
      store: BriefStore;
      pulls: BriefPulls;
      facts: BriefFactReader;
      llm: BriefLlm;
      tokens: TokenCounter;
      promptLogMode: PromptLogMode;
      newId: () => string;
      now: () => Date;
      limits?: Partial<BriefLimits>;
    },
  ) {
    this.limits = { ...DEFAULT_BRIEF_LIMITS, ...deps.limits };
  }

  /** The stored brief with `stale` computed, or null. Never calls the model. */
  async get(workspaceId: string, prId: string): Promise<PrBriefRecord | null> {
    const pull = await this.requirePull(workspaceId, prId);
    const stored = await this.deps.store.get(prId);
    return stored ? { ...stored, stale: stored.head_sha !== pull.headSha } : null;
  }

  async generate(workspaceId: string, prId: string, log: BriefLog): Promise<PrBriefRecord> {
    // Checked before joining, so a PR of another workspace is never answered.
    const pull = await this.requirePull(workspaceId, prId);
    const running = this.running.get(prId);
    if (running) return running;
    const run = this.run(workspaceId, prId, pull, log).finally(() => this.running.delete(prId));
    this.running.set(prId, run);
    return run;
  }

  private async requirePull(workspaceId: string, prId: string): Promise<BriefPull> {
    const pull = await this.deps.pulls.findPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  /** One generation under its deadline, ending in one result log record. */
  private async run(
    workspaceId: string,
    prId: string,
    pull: BriefPull,
    log: BriefLog,
  ): Promise<PrBriefRecord> {
    const started = Date.now();
    const correlationId = this.deps.newId();
    const abort = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new TimeoutError(this.limits.totalMs);
        abort.abort(err);
        reject(err);
      }, this.limits.totalMs);
    });
    const trace: Trace = {
      commit: null,
      provider: null,
      model: null,
      requests: 0,
      tokensIn: null,
      tokensOut: null,
      costUsd: null,
      dropped: null,
      cause: null,
    };
    const result = () => ({
      correlationId,
      prId,
      call: CALL,
      ...trace,
      durationMs: Date.now() - started,
    });

    try {
      const record = await Promise.race([
        this.produce({
          workspaceId,
          prId,
          correlationId,
          pull,
          log,
          trace,
          signal: abort.signal,
          deadline: started + this.limits.totalMs,
          commit: () => {
            abort.signal.throwIfAborted();
            clearTimeout(timer);
          },
        }),
        timedOut,
      ]);
      log.info(result(), 'brief: generation done');
      return record;
    } catch (err) {
      const failure = this.failureOf(err, abort.signal.aborted, trace);
      log.warn({ ...result(), error: errorName(err) }, 'brief: generation failed');
      throw failure;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The error the caller sees. Model failures carry a fixed message and no
   * details, and unexpected errors are replaced: a failed query or a provider
   * error can hold stored or generated text.
   */
  private failureOf(err: unknown, timedOut: boolean, trace: Trace): AppError {
    if (timedOut) {
      trace.cause = 'timeout';
      return new ExternalServiceError(TOOK_TOO_LONG);
    }
    if (err instanceof NotFoundError) {
      trace.cause = 'not_found';
      return err;
    }
    if (err instanceof ConfigError) {
      trace.cause = 'config_error';
      return err;
    }
    if (err instanceof ExternalServiceError) return err;
    trace.cause = 'internal';
    return new InternalError('The brief could not be generated');
  }

  private async produce(attempt: Attempt): Promise<PrBriefRecord> {
    const { workspaceId, prId, trace, signal } = attempt;
    const model = await this.deps.llm.prepare(workspaceId);
    trace.provider = model.provider;
    trace.model = model.model;

    const sources = await this.readSources(attempt);
    trace.commit = sources.headSha;
    const facts = collectFacts(sources);

    const reserved = this.count(model.instructions) + this.count(model.schemaText);
    const prompt = buildBriefPrompt(facts, MAX_INPUT_TOKENS - reserved, (t) => this.count(t));
    this.logInput(attempt, model, prompt, reserved);

    signal.throwIfAborted();
    const answer = await this.ask(attempt, model, prompt.user);
    const grounded = groundBrief(answer.data, facts.files, facts.blast.allCallers);
    trace.dropped = grounded.dropped;

    const { intent } = sources;
    const blast = facts.blast.state === 'missing' ? null : sources.blast;
    const record: PrBriefRecord = {
      pr_id: prId,
      head_sha: sources.headSha,
      generated_at: this.deps.now().toISOString(),
      stale: false,
      intent:
        intent && intent !== 'unreadable'
          ? {
              intent: intent.summary,
              in_scope: intent.in_scope,
              out_of_scope: intent.out_of_scope,
            }
          : null,
      blast: blast
        ? {
            changed_symbols: blast.changed_symbols,
            downstream: blast.downstream,
            summary: blast.summary,
          }
        : null,
      summary: grounded.summary,
      risks: { risks: grounded.risks },
      review_focus: grounded.review_focus,
      history: null,
      inputs: describeInputs(facts, prompt.cut),
      provider: model.provider,
      model: answer.model,
      tokens_in: answer.tokensIn,
      tokens_out: answer.tokensOut,
      cost_usd: answer.costUsd,
    };

    attempt.commit();
    await this.deps.store.save(prId, record);
    // A commit may have arrived while the model was writing (EC-13).
    const current = await this.requirePull(workspaceId, prId);
    return { ...record, stale: current.headSha !== record.head_sha };
  }

  private count(text: string): number {
    return this.deps.tokens.count(text);
  }

  private async ask(
    { prId, trace, signal, deadline }: Attempt,
    model: PreparedBriefModel,
    userMessage: string,
  ): Promise<BriefModelResult> {
    // Unknown from here until the answer arrives: a timeout may hit mid-call (A8).
    trace.requests = null;
    try {
      const answer = await model.write({
        prId,
        userMessage,
        signal,
        timeoutMs: Math.max(1, deadline - Date.now()),
      });
      trace.model = answer.model;
      trace.requests = answer.attempts;
      trace.tokensIn = answer.tokensIn;
      trace.tokensOut = answer.tokensOut;
      trace.costUsd = answer.costUsd;
      return answer;
    } catch (err) {
      if (isStructuredOutputError(err)) {
        trace.cause = 'invalid_output';
        trace.requests = REQUESTS_PER_INVALID_ANSWER;
        trace.tokensIn = err.tokensIn;
        trace.tokensOut = err.tokensOut;
        trace.costUsd = err.costUsd;
        throw new ExternalServiceError('The model returned an invalid answer');
      }
      // The adapter's own timer ends with the deadline and may fire first.
      if (err instanceof TimeoutError || Date.now() >= deadline) {
        trace.cause = 'timeout';
        throw new ExternalServiceError(TOOK_TOO_LONG);
      }
      trace.cause = 'provider_error';
      throw new ExternalServiceError('The model call failed');
    }
  }

  private logInput(
    { correlationId, prId, log }: Attempt,
    model: PreparedBriefModel,
    prompt: ReturnType<typeof buildBriefPrompt>,
    reserved: number,
  ): void {
    const record = {
      ...buildPromptLogEvent({
        correlationId,
        call: CALL,
        provider: model.provider,
        model: model.model,
        mode: this.deps.promptLogMode,
        sections: [
          { name: 'system', source: 'template', text: model.instructions },
          { name: 'response_schema', source: 'template', text: model.schemaText },
          ...prompt.sections,
        ],
        countTokens: (t) => this.count(t),
      }),
      prId,
      inputTokens: reserved + prompt.tokens,
      overBudget: prompt.overBudget,
    };
    if (prompt.overBudget) log.warn(record, 'prompt: assembled over budget');
    else log.info(record, 'prompt: assembled');
  }

  /** The PR's files and commit come from one `detail`, so they belong together. */
  private async refresh(
    workspaceId: string,
    prId: string,
    log: BriefLog,
  ): Promise<{ detail: PrDetail; source: 'github' | 'stored' }> {
    try {
      return await withTimeout(
        this.deps.pulls.refreshDetail(workspaceId, prId, log),
        this.limits.refreshMs,
      );
    } catch (err) {
      if (!(err instanceof TimeoutError)) throw err;
      log.warn({ prId }, 'brief: GitHub refresh timed out; using the stored PR');
      return { detail: await this.deps.pulls.storedDetail(workspaceId, prId), source: 'stored' };
    }
  }

  /** Every fact. One that cannot be read is reported as such, never blocks (AC-9). */
  private async readSources(attempt: Attempt): Promise<BriefSources> {
    const { workspaceId, prId, pull, log, signal } = attempt;
    const { facts } = this.deps;
    const { detail, source } = await this.refresh(workspaceId, prId, log);
    signal.throwIfAborted();

    const orElse = <T, F>(fact: string, read: Promise<T>, fallback: F): Promise<T | F> =>
      read.catch((err: unknown) => {
        log.warn({ prId, fact, error: errorName(err) }, 'brief: fact not read');
        return fallback;
      });

    const [intent, blast, docs, issue] = await Promise.all([
      orElse('intent', facts.intent(workspaceId, prId), 'unreadable' as const),
      orElse('blast_radius', facts.blast(workspaceId, prId), null),
      orElse('specs', facts.attachedDocs(workspaceId, pull.repoId), 'unreadable' as const),
      this.readIssue(detail, pull, log),
    ]);

    return {
      number: detail.number,
      title: detail.title,
      body: detail.body ?? null,
      headSha: detail.head_sha,
      source,
      filesCount: detail.files_count,
      files: detail.files.map((f) => ({ ...f, role: facts.roleOf(f.path) })),
      commits: detail.commits,
      issue,
      intent,
      blast,
      docs,
    };
  }

  private async readIssue(
    detail: PrDetail,
    pull: BriefPull,
    log: BriefLog,
  ): Promise<BriefSources['issue']> {
    const { facts } = this.deps;
    const ref = pickIssueRef(facts.issueLinks(detail.body ?? null), pull.repo, detail.number);
    if (!ref) return null;
    if (!ref.own) return { ref: ref.label, unreadable: true };
    try {
      // The refresh already read an issue of this repo; its number says whether it is this one.
      const issue =
        detail.linked_issue?.number === ref.number
          ? detail.linked_issue
          : await withTimeout(facts.issue(pull.repo, ref.number), this.limits.issueMs);
      return { ref: ref.label, title: issue.title, body: issue.body ?? '' };
    } catch (err) {
      log.warn({ fact: 'linked_issue', error: errorName(err) }, 'brief: fact not read');
      return { ref: ref.label, unreadable: true };
    }
  }
}
