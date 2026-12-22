/** What the onboarding use cases need from the outside world. */
import type { OnboardingSkeletonReason, OnboardingState, OnboardingTour } from '@devdigest/shared';
import type { OnboardingFacts } from '../../repo-intel/index.js';
import type { ModelAnswer } from '../domain/merge.js';

export interface OnboardingRepoRef {
  id: string;
  /** Null without a working copy. */
  clonePath: string | null;
}

/** What is stored per repo. */
export interface StoredOnboarding {
  tour: OnboardingTour;
  /** Set only while an AI tour was kept after a failed generation. */
  lastFailure: OnboardingState['last_failure'];
}

export interface OnboardingStore {
  findRepo(workspaceId: string, repoId: string): Promise<OnboardingRepoRef | undefined>;
  load(repoId: string): Promise<StoredOnboarding | null>;
  save(repoId: string, stored: StoredOnboarding): Promise<void>;
}

/** The part of the repo-intel facade this module uses. */
export interface OnboardingFactsSource {
  getOnboardingFacts(repoId: string, opts: { maxWaitMs: number }): Promise<OnboardingFacts | null>;
  getIndexState(repoId: string): Promise<{ lastIndexedSha: string }>;
}

export interface TourLlmUsage {
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
}

export type TourLlmFailure = Extract<
  OnboardingSkeletonReason,
  'llm_not_configured' | 'llm_failed' | 'llm_timeout' | 'llm_invalid_output'
>;

export type TourLlmResult = TourLlmUsage &
  ({ ok: true; answer: ModelAnswer } | { ok: false; reason: TourLlmFailure });

export interface TourLlm {
  /** One structured model call that ends within `timeoutMs`. Never throws for model errors. */
  write(workspaceId: string, facts: OnboardingFacts, timeoutMs: number): Promise<TourLlmResult>;
}

export interface GenerationJob {
  workspaceId: string;
  repoId: string;
  /** The run's token: only the current one may write. */
  token: string;
  /** When the request was accepted, in ms; the time limit counts from here. */
  acceptedAt: number;
}

export interface GenerationScheduler {
  schedule(job: GenerationJob): Promise<void>;
}

/** One record per generation (SPEC-06 NFR-10). No repo text, model output or raw error. */
export interface GenerationRecord extends TourLlmUsage {
  repoId: string;
  source: OnboardingTour['source'] | null;
  reason: OnboardingSkeletonReason | null;
  durationMs: number;
  /** Set when the run ended on an unexpected error: its class name only. */
  errorName?: string;
}

export interface GenerationLog {
  record(record: GenerationRecord): void;
}
