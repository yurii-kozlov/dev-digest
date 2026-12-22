/** Ports of the brief use cases. The facade (index.ts) adapts other modules, Drizzle and GitHub. */
import type {
  BlastRadiusResponse,
  IssueMeta,
  PrBriefRecord,
  PrDetail,
  PrIntent,
  SmartDiffRole,
} from '@devdigest/shared';
import type { BriefAnswer } from '../domain/grounding.js';
import type { DescriptionLink, RepoName } from '../domain/input.js';

/** The PR (workspace-scoped) with what the brief needs of its repo. */
export interface BriefPull {
  repoId: string;
  repo: RepoName;
  headSha: string;
}

export interface BriefStore {
  /**
   * The stored brief; null when there is none or it no longer matches the contract.
   * Not workspace-scoped: check the PR with `BriefPulls.findPull` first.
   */
  get(prId: string): Promise<PrBriefRecord | null>;
  /** Insert or replace the PR's brief. */
  save(prId: string, record: PrBriefRecord): Promise<void>;
}

/** What the brief asks of the pulls module: the PR, as stored or refreshed from GitHub. */
export interface BriefPulls {
  /** Undefined for an unknown PR or one of another workspace. */
  findPull(workspaceId: string, prId: string): Promise<BriefPull | undefined>;
  refreshDetail(
    workspaceId: string,
    prId: string,
    log: BriefLog,
  ): Promise<{ detail: PrDetail; source: 'github' | 'stored' }>;
  storedDetail(workspaceId: string, prId: string): Promise<PrDetail>;
}

export interface BriefDoc {
  path: string;
  status: string;
  content: string;
}

/** The stored and computed facts. None of them makes a model call. */
export interface BriefFactReader {
  intent(workspaceId: string, prId: string): Promise<PrIntent | null>;
  blast(workspaceId: string, prId: string): Promise<BlastRadiusResponse>;
  attachedDocs(workspaceId: string, repoId: string): Promise<BriefDoc[]>;
  /** Throws on any failure, a missing token included. */
  issue(repo: RepoName, number: number): Promise<IssueMeta>;
  issueLinks(body: string | null): DescriptionLink[];
  roleOf(path: string): SmartDiffRole;
}

export interface BriefModelResult {
  data: BriefAnswer;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /** Model requests made (the call plus any repair). */
  attempts: number;
}

/** The workspace's `risk_brief` model, ready to be called once. */
export interface PreparedBriefModel {
  provider: string;
  model: string;
  /** The system prompt and the response schema: both count against the input budget. */
  instructions: string;
  schemaText: string;
  write(req: {
    prId: string;
    userMessage: string;
    signal: AbortSignal;
    timeoutMs: number;
  }): Promise<BriefModelResult>;
}

export interface BriefLlm {
  /** Throws `ConfigError` when the provider has no key. */
  prepare(workspaceId: string): Promise<PreparedBriefModel>;
}

export interface TokenCounter {
  count(text: string): number;
}

export interface BriefLog {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}
