import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
  /** HTTP endpoints declared in this caller's file ("METHOD /path"); omitted when none. */
  endpoints: z.array(z.string()).optional(),
  /** Cron jobs declared in this caller's file; omitted when none. */
  crons: z.array(z.string()).optional(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

/** Why the blast radius is incomplete (mirrors repo-intel's degraded reasons). */
export const BlastDegradedReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

/** `GET /pulls/:id/blast`: the blast radius plus whether the index behind it was complete. */
export const BlastRadiusResponse = BlastRadius.extend({
  degraded: z.boolean(),
  reason: BlastDegradedReason.optional(),
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

/**
 * `GET /pulls/:id/history`: merged PRs that touched the same files, from GitHub.
 * `github_connected: false` means no GitHub token is configured (history is empty, not an error).
 */
export const PrHistoryResponse = PrHistory.extend({
  github_connected: z.boolean(),
});
export type PrHistoryResponse = z.infer<typeof PrHistoryResponse>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- Composed PR Brief (pr_brief.json) ----
export const ReviewFocusItem = z.object({
  /** Repo-relative path. */
  file: z.string(),
  /** Line number on the new side of the diff. */
  line: z.number().int().min(1),
  reason: z.string(),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;

export const PrBrief = z.object({
  /** The intent the brief was based on; null when missing. */
  intent: Intent.nullable(),
  /** The blast radius the brief was based on; null when missing. */
  blast: BlastRadius.nullable(),
  summary: z.string(),
  risks: Risks,
  review_focus: z.array(ReviewFocusItem),
  history: PrHistory.nullable(),
});
export type PrBrief = z.infer<typeof PrBrief>;

/** One fact behind a brief and how complete it was. */
export const BriefInput = z.object({
  input: z.enum(['description', 'linked_issue', 'intent', 'blast_radius', 'diff_stats', 'specs']),
  status: z.enum(['included', 'partial', 'missing']),
  reason: z
    .enum([
      'not_generated',
      'outdated',
      'index_incomplete',
      'none_attached',
      'over_budget',
      'empty',
      'unreadable',
    ])
    .nullable(),
  /** Documents or issue used. */
  refs: z.array(z.string()),
  /** Documents or issue left out. */
  omitted_refs: z.array(z.string()),
});
export type BriefInput = z.infer<typeof BriefInput>;

export const PrBriefRecord = PrBrief.extend({
  pr_id: z.string(),
  /** The PR's head commit when the facts were collected. */
  head_sha: z.string(),
  generated_at: z.string(), // ISO 8601
  /** True when `head_sha` differs from the PR's current head commit. */
  stale: z.boolean(),
  inputs: z.array(BriefInput),
  provider: z.string(),
  model: z.string(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type PrBriefRecord = z.infer<typeof PrBriefRecord>;

/** `GET /pulls/:id/brief`: the stored brief, or null when none was generated. */
export const PrBriefResponse = z.object({
  brief: PrBriefRecord.nullable(),
});
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
