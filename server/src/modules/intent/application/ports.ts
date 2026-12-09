import type { IntentClassification } from '@devdigest/shared';
import type { IntentChangedFile, IntentPull, IntentRecord, StoredIntent } from '../domain/intent.js';
import type { RepoName } from '../domain/links.js';

/** Ports of the intent use cases. The facade (index.ts) adapts Drizzle, GitHub, the LLM and the tokenizer. */

export interface IntentStore {
  /** The PR (workspace-scoped) with its repo. */
  findPull(workspaceId: string, prId: string): Promise<IntentPull | undefined>;
  listChangedFiles(prId: string): Promise<IntentChangedFile[]>;
  get(workspaceId: string, prId: string): Promise<StoredIntent | undefined>;
  /** Insert or replace the PR's intent. */
  upsert(prId: string, record: IntentRecord): Promise<void>;
}

/** Reads GitHub content. Both methods THROW on any failure (missing, forbidden, too large, timeout). */
export interface IntentSourceFetcher {
  fetchIssue(ref: { repo: RepoName; number: number }): Promise<{ title: string; body: string }>;
  fetchFile(ref: { repo: RepoName; ref: string; path: string }): Promise<string>;
}

export interface IntentClassifierResult {
  data: IntentClassification;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /** The system prompt that was sent; used for log sizing only, never logged. */
  systemPrompt: string;
}

export interface IntentClassifierLlm {
  /** One structured call of the workspace's `review_intent` feature model. */
  classify(
    workspaceId: string,
    req: { prId: string; userMessage: string; correlationId: string },
  ): Promise<IntentClassifierResult>;
  /** `provider/model` the workspace would use, for run-log labels. */
  describeModel(workspaceId: string): Promise<string>;
}

export interface TokenCounter {
  count(text: string): number;
}

export interface IntentLog {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}
