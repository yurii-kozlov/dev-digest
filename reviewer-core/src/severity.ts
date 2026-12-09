/**
 * Severity ranking shared by the review stages (scope filter) and the output
 * formatters (CI gate, GitHub payload). Lives on its own so neither depends on
 * the other for a pure ranking.
 */

/** Severity rank (higher = worse) for gate comparisons. */
export const SEV_RANK: Record<string, number> = { SUGGESTION: 1, WARNING: 2, CRITICAL: 3 };
