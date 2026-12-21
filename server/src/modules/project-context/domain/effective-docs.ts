export interface EffectiveDoc {
  path: string;
  origin: 'agent' | 'skill';
  skillName: string | null;
}

/**
 * The agent's own paths in order, then each skill's paths in skill order;
 * only the first occurrence of a path is kept.
 */
export function orderEffectiveDocs(
  agentPaths: readonly string[],
  skills: readonly { name: string; paths: readonly string[] }[],
): EffectiveDoc[] {
  const seen = new Set<string>();
  const out: EffectiveDoc[] = [];
  const add = (path: string, origin: EffectiveDoc['origin'], skillName: string | null) => {
    if (seen.has(path)) return;
    seen.add(path);
    out.push({ path, origin, skillName });
  };
  for (const p of agentPaths) add(p, 'agent', null);
  for (const s of skills) for (const p of s.paths) add(p, 'skill', s.name);
  return out;
}

export type BudgetResult<T> = { item: T; included: boolean };

/**
 * Walk the docs in prompt order; a doc that would push the running total over
 * `budget` is `over_budget` (included=false) and later, smaller docs may still fit.
 */
export function applyBudget<T extends { tokens: number }>(
  items: readonly T[],
  budget: number,
): BudgetResult<T>[] {
  let used = 0;
  return items.map((item) => {
    if (used + item.tokens > budget) return { item, included: false };
    used += item.tokens;
    return { item, included: true };
  });
}
