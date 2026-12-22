/**
 * The onboarding use cases: read a repo's state, accept a generation request and
 * run a generation.
 */
import type { OnboardingSkeletonReason, OnboardingState, OnboardingTour } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import type { OnboardingFacts } from '../../repo-intel/index.js';
import { RepoNotClonedError } from '../domain/errors.js';
import { mergeModelAnswer } from '../domain/merge.js';
import { buildSkeleton } from '../domain/skeleton.js';
import type { GenerationRegistry } from './generation-registry.js';
import type {
  GenerationJob,
  GenerationLog,
  GenerationRecord,
  GenerationScheduler,
  OnboardingFactsSource,
  OnboardingStore,
  TourLlm,
} from './ports.js';

/** A generation ends this long after its request was accepted. */
const GENERATION_LIMIT_MS = 90_000;
/** How long fact collection waits for the repo's index turn. */
const FACTS_MAX_WAIT_MS = 30_000;

export interface OnboardingServiceDeps {
  store: OnboardingStore;
  facts: OnboardingFactsSource;
  llm: TourLlm;
  registry: GenerationRegistry;
  scheduler: GenerationScheduler;
  log: GenerationLog;
  now: () => number;
}

export class OnboardingService {
  constructor(private deps: OnboardingServiceDeps) {}

  async getState(workspaceId: string, repoId: string): Promise<OnboardingState> {
    await this.requireClonedRepo(workspaceId, repoId);
    return this.stateOf(repoId);
  }

  /** Accept a generation; while one is running, answer with the running state. */
  async requestGeneration(workspaceId: string, repoId: string): Promise<OnboardingState> {
    await this.requireClonedRepo(workspaceId, repoId);
    const view = await this.stateOf(repoId);
    const token = this.deps.registry.begin(repoId);
    if (token !== null) {
      try {
        await this.deps.scheduler.schedule({
          workspaceId,
          repoId,
          token,
          acceptedAt: this.deps.now(),
        });
      } catch (err) {
        this.deps.registry.finish(repoId, token);
        throw err;
      }
    }
    return { ...view, state: 'generating' };
  }

  async runGeneration(job: GenerationJob): Promise<void> {
    const record: GenerationRecord = {
      repoId: job.repoId,
      source: null,
      reason: null,
      durationMs: 0,
      model: null,
      tokensIn: null,
      tokensOut: null,
      costUsd: null,
    };
    try {
      await this.generate(job, record);
    } catch (err) {
      // A repo deleted mid-run ends quietly. Anything else stores nothing, so the
      // repo returns to its previous state. Messages may quote repo text: name only.
      if (await this.repoExists(job)) {
        record.errorName = err instanceof Error ? err.name : 'UnknownError';
      }
    } finally {
      this.deps.registry.finish(job.repoId, job.token);
      record.durationMs = this.deps.now() - job.acceptedAt;
      this.deps.log.record(record);
    }
  }

  private async generate(job: GenerationJob, record: GenerationRecord): Promise<void> {
    const { store, facts: source, llm, registry, now } = this.deps;
    const { workspaceId, repoId, token } = job;
    if (!registry.isCurrent(repoId, token)) return;
    const repo = await store.findRepo(workspaceId, repoId);
    if (!repo?.clonePath) return;

    const remaining = () => job.acceptedAt + GENERATION_LIMIT_MS - now();
    const facts = await source.getOnboardingFacts(repoId, {
      maxWaitMs: Math.max(0, Math.min(FACTS_MAX_WAIT_MS, remaining())),
    });
    if (!facts) return;

    let sections = buildSkeleton(facts);
    let reason = indexReason(facts);
    let model: string | null = null;
    let costUsd: number | null = null;
    if (reason === null) {
      const result = await llm.write(workspaceId, facts, remaining());
      record.model = result.model;
      record.tokensIn = result.tokensIn;
      record.tokensOut = result.tokensOut;
      record.costUsd = result.costUsd;
      if (result.ok) {
        sections = mergeModelAnswer(sections, facts, result.answer);
        model = result.model;
        costUsd = result.costUsd;
      } else {
        reason = result.reason;
      }
    }

    const tour: OnboardingTour = {
      source: reason === null ? 'ai' : 'skeleton',
      skeleton_reason: reason,
      generated_at: new Date(now()).toISOString(),
      commit_sha: facts.commitSha,
      index: {
        files_indexed: facts.index.filesIndexed,
        files_total: facts.index.filesTotal,
        partial: facts.index.partial,
      },
      model,
      cost_usd: costUsd,
      sections,
    };
    record.reason = reason;

    // A failed generation replaces nothing while an AI tour exists (AC-15).
    const previous = reason === null ? null : await store.load(repoId);
    const kept = previous?.tour.source === 'ai' ? previous.tour : null;
    // The working copy may have gone during the run: then nothing is stored.
    if (!(await store.findRepo(workspaceId, repoId))?.clonePath) return;
    if (!registry.isCurrent(repoId, token)) return;
    await store.save(
      repoId,
      kept && reason !== null
        ? { tour: kept, lastFailure: { reason, failed_at: tour.generated_at } }
        : { tour, lastFailure: null },
    );
    record.source = tour.source;
  }

  private async repoExists(job: GenerationJob): Promise<boolean> {
    try {
      return (await this.deps.store.findRepo(job.workspaceId, job.repoId)) !== undefined;
    } catch {
      return true;
    }
  }

  private async requireClonedRepo(workspaceId: string, repoId: string): Promise<void> {
    const repo = await this.deps.store.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    if (!repo.clonePath) throw new RepoNotClonedError();
  }

  private async stateOf(repoId: string): Promise<OnboardingState> {
    // Read the flag first: a run that ends meanwhile has already stored its tour.
    const generating = this.deps.registry.isRunning(repoId);
    const stored = await this.deps.store.load(repoId);
    const tour = stored?.tour ?? null;
    let outdated = false;
    if (tour) {
      const { lastIndexedSha } = await this.deps.facts.getIndexState(repoId);
      outdated = lastIndexedSha !== '' && lastIndexedSha !== tour.commit_sha;
    }
    return {
      repo_id: repoId,
      state: generating ? 'generating' : tour ? 'ready' : 'none',
      tour,
      outdated,
      last_failure: stored?.lastFailure ?? null,
    };
  }
}

/** Why no model call is made, if the facts do not allow one. */
function indexReason(facts: OnboardingFacts): OnboardingSkeletonReason | null {
  if (!facts.index.hasTsJsFiles) return 'no_supported_files';
  return facts.index.usable ? null : 'index_unavailable';
}
