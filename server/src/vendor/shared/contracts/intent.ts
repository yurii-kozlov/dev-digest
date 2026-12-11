import { z } from 'zod';

/**
 * M3 Intent layer: a structured reading of what a PR is meant to do, derived
 * from its title, description, linked sources and changed-file list. Stored per
 * PR and tied to the head SHA it was derived from.
 */

export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const IntentSourceKind = z.enum([
  // 'other' = a link the classifier did not read (non-GitHub host, other repo, …)
  'pr_title',
  'pr_description',
  'linked_issue',
  'linked_pr',
  'spec',
  'plan',
  'changed_files',
  'other',
]);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

export const IntentSourceStatus = z.enum(['included', 'fetched', 'unreachable', 'unsupported']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

/** One input the classifier saw (or could not see). */
export const IntentSource = z.object({
  kind: IntentSourceKind,
  ref: z.string().max(500),
  status: IntentSourceStatus,
  chars: z.number().int().nullish(),
  note: z.string().max(200).nullish(),
});
export type IntentSource = z.infer<typeof IntentSource>;

/** The classifier's structured output (LLM-facing schema). */
export const IntentClassification = z.object({
  summary: z
    .string()
    .max(600)
    .describe('One or two sentences: what this PR is meant to achieve, in the author’s intent.'),
  in_scope: z
    .array(z.string())
    .max(10)
    .describe('Changes and behaviours that belong to this PR’s purpose.'),
  out_of_scope: z
    .array(z.string())
    .max(10)
    .describe('Things this PR is explicitly NOT meant to change or fix.'),
  risk_areas: z
    .array(z.string())
    .max(8)
    .describe('Areas where a mistake in this PR would hurt most.'),
  confidence: IntentConfidence.describe(
    'How well the available inputs support this reading. Lower it when the description is empty or sources are missing.',
  ),
  missing_context: z
    .array(z.string())
    .max(10)
    .describe('Context that was referenced but unavailable, or that would change the reading.'),
});
export type IntentClassification = z.infer<typeof IntentClassification>;

/** A stored, API-facing intent. */
export const PrIntent = IntentClassification.extend({
  pr_id: z.string(),
  sources: z.array(IntentSource),
  /** Head SHA the intent was derived from; null on rows that predate M3. */
  head_sha: z.string().nullable(),
  provider: z.string().nullish(),
  model: z.string().nullish(),
  /** True when the PR head moved since the intent was derived. */
  stale: z.boolean(),
  created_at: z.string(),
});
export type PrIntent = z.infer<typeof PrIntent>;

export const PrIntentResponse = z.object({ intent: PrIntent.nullable() });
export type PrIntentResponse = z.infer<typeof PrIntentResponse>;
