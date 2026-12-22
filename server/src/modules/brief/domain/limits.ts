/** Limits of the brief: model input (SPEC-08 "Model input", NFR-2) and stored text (NFR-7). */

/** The first request, instructions and response schema included. */
export const MAX_INPUT_TOKENS = 8000;
export const MAX_OUTPUT_TOKENS = 2000;
/** Characters of the repair message, so a repair request stays bounded (A1). */
export const MAX_REPAIR_CHARS = 2000;

export const MAX_DESCRIPTION_CHARS = 4000;
export const MAX_ISSUE_CHARS = 4000;
export const MAX_INPUT_CALLERS = 60;
/** Files that stay until attached specs and the linked issue have been cut. */
export const PROTECTED_FILES = 30;
/** GitHub returns at most this many commits, so a longer list proves nothing. */
export const COMMIT_LIST_LIMIT = 100;

export const MAX_SUMMARY_CHARS = 600;
export const MAX_RISKS = 6;
export const MAX_REVIEW_FOCUS = 6;
export const MAX_TITLE_CHARS = 120;
export const MAX_EXPLANATION_CHARS = 600;
export const MAX_REASON_CHARS = 200;

/**
 * At most `max` characters. Never splits a surrogate pair and drops NUL: the
 * result must stay storable as jsonb.
 */
export function clip(text: string, max: number): string {
  const clean = text.replaceAll('\u0000', '');
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, Math.max(0, max));
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}
