/** Constants for IntentCard. */

/** Mirrors `IntentConfidence` from @devdigest/shared (runtime import would break Next's webpack). */
export const CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;

/** Mirrors `IntentSourceStatus`. */
export const SOURCE_STATUSES = ["included", "fetched", "unreachable", "unsupported"] as const;

/** Source status → [text colour, background] tokens. Colour is never the only signal: the label is always shown. */
export const STATUS_COLOR: Record<string, [string, string]> = {
  fetched: ["var(--ok)", "transparent"],
  included: ["var(--ok)", "transparent"],
  unreachable: ["var(--crit)", "transparent"],
  unsupported: ["var(--text-muted)", "transparent"],
};
