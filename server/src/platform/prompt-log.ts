import { createHash } from 'node:crypto';

/**
 * Safe, structured description of an assembled LLM prompt, for logs.
 *
 * Pure kernel helper (no env, no I/O): callers pass the mode, which the
 * composition root derives from config (`promptLogVerbose`).
 *
 * What is logged, per section: name, source, size (chars, lines, token
 * estimate). Never the content: prompts carry diff bodies, PR text, fetched
 * issues/specs/plans and possibly secrets pasted by an author.
 *
 * Verbose mode (local only, see `config.ts`) adds a content fingerprint
 * (sha256, 12 hex) so two prompts can be compared without reading them, and a
 * short secret-redacted preview — ONLY for sections whose source is one of our
 * own templates. Author-, repo- and diff-derived sections never get a preview.
 */

export type PromptLogMode = 'standard' | 'verbose';

/** Where a section's text came from. Drives what verbose mode may show. */
export type PromptSectionSource =
  | 'template' // our own prompt template (repo file); the only previewable source
  | 'agent_config' // agent system prompt / skills configured by the user
  | 'pr_metadata' // PR title
  | 'pr_author' // PR description written by the author
  | 'linked_issue'
  | 'linked_pr'
  | 'spec'
  | 'plan'
  | 'unresolved_link' // link recorded but not fetched (only its marker is in the prompt)
  | 'changed_files' // file list + hunk headers (no bodies)
  | 'diff' // diff bodies
  | 'derived' // produced by an earlier LLM call (e.g. the intent)
  | 'repo_index' // repo map, callers
  | 'memory';

const PREVIEWABLE: ReadonlySet<PromptSectionSource> = new Set(['template']);
const PREVIEW_CHARS = 160;

export interface PromptSectionInput {
  name: string;
  source: PromptSectionSource;
  text: string;
}

export interface PromptSectionLog {
  name: string;
  source: PromptSectionSource;
  chars: number;
  lines: number;
  tokensEst: number;
  /** verbose only */
  sha256?: string;
  /** verbose only, template sources only, secret-redacted */
  preview?: string;
}

export interface PromptLogEvent {
  event: 'prompt.assembled';
  correlationId: string;
  call: string;
  provider: string;
  model: string;
  mode: PromptLogMode;
  sections: PromptSectionLog[];
  totals: { chars: number; tokensEst: number };
}

// Common credential shapes. Defence in depth for previews: templates should
// never contain secrets, but a preview must not be the place one leaks.
const SECRET_PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[REDACTED]'],
  [/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}/g, '[REDACTED]'], // OpenAI / OpenRouter / Anthropic style
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED]'], // GitHub tokens
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, '[REDACTED]'], // Slack
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]'], // AWS access key id
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [REDACTED]'],
  [/\b([A-Za-z_]*(?:token|secret|password|passwd|api[_-]?key))(\s*[:=]\s*)\S+/gi, '$1$2[REDACTED]'],
];

/** Replace credential-looking substrings with `[REDACTED]`. */
export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((out, [re, rep]) => out.replace(re, rep), text);
}

const countLines = (t: string) => (t.length === 0 ? 0 : t.split('\n').length);

/** Section sizes (and, in verbose mode, fingerprints/template previews). Empty sections are skipped. */
export function describePromptSections(
  sections: PromptSectionInput[],
  opts: { mode: PromptLogMode; countTokens: (text: string) => number },
): PromptSectionLog[] {
  return sections
    .filter((s) => s.text.length > 0)
    .map((s) => {
      const entry: PromptSectionLog = {
        name: s.name,
        source: s.source,
        chars: s.text.length,
        lines: countLines(s.text),
        tokensEst: opts.countTokens(s.text),
      };
      if (opts.mode === 'verbose') {
        entry.sha256 = createHash('sha256').update(s.text).digest('hex').slice(0, 12);
        if (PREVIEWABLE.has(s.source)) {
          entry.preview = redactSecrets(s.text.slice(0, PREVIEW_CHARS)).replace(/\s+/g, ' ').trim();
        }
      }
      return entry;
    });
}

/** The full log event for one assembled prompt. */
export function buildPromptLogEvent(input: {
  correlationId: string;
  call: string;
  provider: string;
  model: string;
  mode: PromptLogMode;
  sections: PromptSectionInput[];
  countTokens: (text: string) => number;
}): PromptLogEvent {
  const sections = describePromptSections(input.sections, { mode: input.mode, countTokens: input.countTokens });
  return {
    event: 'prompt.assembled',
    correlationId: input.correlationId,
    call: input.call,
    provider: input.provider,
    model: input.model,
    mode: input.mode,
    sections,
    totals: {
      chars: sections.reduce((n, s) => n + s.chars, 0),
      tokensEst: sections.reduce((n, s) => n + s.tokensEst, 0),
    },
  };
}
