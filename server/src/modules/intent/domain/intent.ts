import type {
  IntentClassification,
  IntentConfidence,
  IntentSource,
  IntentSourceKind,
  PrIntent,
} from '@devdigest/shared';
import { wrapUntrusted } from '@devdigest/reviewer-core';
import type { PromptSectionSource } from '../../../platform/prompt-log.js';

/** Limits of the intent input (chars). */
export const MAX_SOURCE_CHARS = 8000;
export const MAX_DESCRIPTION_CHARS = 4000;
export const MAX_CHANGED_FILES_CHARS = 6000;
const MAX_FILES_LISTED = 150;
const MAX_HUNK_HEADER_CHARS = 200;
const MAX_MISSING_CONTEXT = 10;

// ---- read-model types (declared here: domain.ts may not import ports.ts) ----

export interface IntentPull {
  id: string;
  number: number;
  title: string;
  body: string | null;
  headSha: string;
  repo: { owner: string; name: string };
}

export interface IntentChangedFile {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

/** A stored intent: the API shape without the computed `stale`. */
export type StoredIntent = Omit<PrIntent, 'stale'>;

/** What the repository persists on top of the classification. */
export interface IntentRecord {
  classification: IntentClassification;
  /** One timestamp for the stored row and the returned DTO. */
  createdAt: Date;
  sources: IntentSource[];
  headSha: string;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

// ---- pure helpers ----------------------------------------------------------

const TRUNCATION_MARKER = '\n[truncated]';

/** Cut long multi-line content to at most `max` chars, marker included. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= TRUNCATION_MARKER.length) return text.slice(0, max);
  return `${text.slice(0, max - TRUNCATION_MARKER.length)}${TRUNCATION_MARKER}`;
}

/** Cut a one-line value (a ref, a note) to at most `max` chars, ellipsis included. */
export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

/** Hunk header lines (`@@ -a,b +c,d @@ context`) of a patch; bodies are never kept. */
export function extractHunkHeaders(patch: string | null | undefined): string[] {
  if (!patch) return [];
  return patch
    .split('\n')
    .filter((l) => l.startsWith('@@'))
    .map((l) => l.slice(0, MAX_HUNK_HEADER_CHARS));
}

/** Changed files as `path (+a/-d)` plus hunk headers. No diff bodies. */
export function buildChangedFilesSection(files: IntentChangedFile[]): string {
  const lines: string[] = [];
  for (const f of files.slice(0, MAX_FILES_LISTED)) {
    lines.push(`${f.path} (+${f.additions}/-${f.deletions})`);
    for (const h of extractHunkHeaders(f.patch)) lines.push(`  ${h}`);
  }
  if (files.length > MAX_FILES_LISTED) lines.push(`… and ${files.length - MAX_FILES_LISTED} more file(s)`);
  return truncate(lines.join('\n'), MAX_CHANGED_FILES_CHARS);
}

export interface IntentMessageSource {
  kind: IntentSourceKind;
  ref: string;
  status: IntentSource['status'];
  /** Fetched text (already truncated); absent when not fetched. */
  text?: string;
}

export interface IntentMessageInput {
  title: string;
  description: string | null;
  sources: IntentMessageSource[];
  files: IntentChangedFile[];
}

/** One logged part of the classifier prompt (the text is for sizing only, never logged). */
export interface IntentMessageSection {
  name: string;
  source: PromptSectionSource;
  chars: number;
  text: string;
}

const SOURCE_OF_KIND: Record<IntentSourceKind, PromptSectionSource> = {
  pr_title: 'pr_metadata',
  pr_description: 'pr_author',
  linked_issue: 'linked_issue',
  linked_pr: 'linked_pr',
  spec: 'spec',
  plan: 'plan',
  changed_files: 'changed_files',
  other: 'unresolved_link',
};

/** The classifier's user message: every block is wrapped as untrusted data. */
export function buildIntentUserMessage(input: IntentMessageInput): {
  message: string;
  sections: IntentMessageSection[];
} {
  const sections: IntentMessageSection[] = [];
  const parts: string[] = [];
  const add = (name: string, source: PromptSectionSource, heading: string, label: string, text: string) => {
    sections.push({ name, source, chars: text.length, text });
    parts.push(`## ${heading}\n${wrapUntrusted(label, text)}`);
  };

  add('pr_title', 'pr_metadata', 'PR title', 'pr-title', input.title);
  const description = input.description?.trim() ? truncate(input.description, MAX_DESCRIPTION_CHARS) : '';
  add('pr_description', 'pr_author', 'PR description', 'pr-description', description || '(empty)');

  if (input.sources.length > 0) {
    const blocks = input.sources.map((s, i) => {
      const head = `### ${s.kind} ${s.ref} [${s.status}]`;
      const block = s.text ? `${head}\n${s.text}` : head;
      // Logged per source so a log shows e.g. "spec 3,120 chars" vs "plan unreachable".
      sections.push({
        name: `linked_source_${i + 1}`,
        source: s.status === 'fetched' ? SOURCE_OF_KIND[s.kind] : 'unresolved_link',
        chars: block.length,
        text: block,
      });
      return block;
    });
    parts.push(`## Linked sources\n${wrapUntrusted('linked-sources', blocks.join('\n\n'))}`);
  }

  add(
    'changed_files',
    'changed_files',
    'Changed files (hunk headers only)',
    'changed-files',
    buildChangedFilesSection(input.files) || '(none)',
  );

  return { message: parts.join('\n\n'), sections };
}

const CONF_RANK: Record<IntentConfidence, number> = { low: 0, medium: 1, high: 2 };
const capAt = (c: IntentConfidence, cap: IntentConfidence): IntentConfidence =>
  CONF_RANK[c] <= CONF_RANK[cap] ? c : cap;

export interface ConfidenceSignals {
  descriptionEmpty: boolean;
  fetchedCount: number;
  /** Sources that were unreachable or unsupported. */
  degradedCount: number;
}

/** Cap the model's self-reported confidence by what the inputs can support. */
export function finalizeConfidence(modelConfidence: IntentConfidence, s: ConfidenceSignals): IntentConfidence {
  let c = modelConfidence;
  if (s.descriptionEmpty) c = capAt(c, s.fetchedCount === 0 ? 'low' : 'medium');
  if (s.degradedCount > 0) c = capAt(c, 'medium');
  return c;
}

/** The model's missing_context plus one line per source we could not read. */
export function mergeMissingContext(
  modelItems: string[],
  sources: IntentSource[],
  descriptionEmpty: boolean,
): string[] {
  const extra: string[] = [];
  if (descriptionEmpty) extra.push('The PR description is empty.');
  for (const s of sources) {
    if (s.status === 'unreachable' || s.status === 'unsupported') {
      extra.push(`${s.kind} ${s.ref} could not be read (${s.status}${s.note ? `: ${s.note}` : ''}).`);
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...modelItems, ...extra]) {
    const key = item.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.slice(0, MAX_MISSING_CONTEXT);
}

/** A legacy row (no head sha) counts as stale: it cannot be tied to a commit. */
export function isStale(intentHeadSha: string | null, pullHeadSha: string): boolean {
  return intentHeadSha !== pullHeadSha;
}
