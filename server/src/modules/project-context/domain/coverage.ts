const GLOB_CHARS = /[*?[\]{}]/;

/** Without fenced code blocks, so only prose code spans count. */
function stripFences(md: string): string {
  return md.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
}

/**
 * The text of an inline code span as searchable literal: a reference holding
 * glob characters is reduced to its longest glob-free fragment.
 */
function literalOf(ref: string): string {
  if (!GLOB_CHARS.test(ref)) return ref;
  return ref.split(/[*?[\]{}]+/).reduce((best, part) => (part.length > best.length ? part : best), '');
}

/** Distinct inline code references of a markdown doc, as literals to search for. */
export function extractCodeRefs(md: string): string[] {
  const refs = new Set<string>();
  const re = /(`+)([^`\n]|[^`\n][^\n]*?[^`\n])\1(?!`)/g;
  for (const m of stripFences(md).matchAll(re)) {
    const lit = literalOf((m[2] as string).trim());
    if (lit.length > 0) refs.add(lit);
  }
  return [...refs];
}

/** Share of found references, rounded down; null when the doc has none. */
export function coveragePercent(found: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.min(100, Math.floor((found * 100) / total));
}
