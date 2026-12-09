import type { Finding } from '@devdigest/shared';
import type { IntentContext } from '../prompt.js';
import { SEV_RANK } from '../output/to-review.js';

/**
 * Deterministic scope filter (M3). Runs AFTER citation grounding on every
 * strategy: it only ever removes or merges findings that grounding already let
 * through, it never adds one.
 *
 * Modes:
 *  - `enforce`: intent is trustworthy (confidence high/medium, not stale). Findings
 *    the model tagged `out_of_scope` are dropped unless serious; all serious
 *    out-of-scope findings collapse into exactly ONE `out_of_scope` finding.
 *  - `hint`: intent is shaky (low confidence or stale). It only informs the prompt;
 *    nothing is dropped.
 *  - `off`: no intent.
 * Untagged findings are never dropped.
 */
export type ScopeMode = 'enforce' | 'hint' | 'off';

export interface ScopeSuppressed {
  finding: Finding;
  reason: string;
}

export interface ScopeResult {
  kept: Finding[];
  suppressed: ScopeSuppressed[];
  /** How many serious out-of-scope findings were merged into the single kept one (0 or N). */
  collapsed: number;
}

export function scopeModeFor(intent?: IntentContext): ScopeMode {
  if (!intent) return 'off';
  if (intent.stale || intent.confidence === 'low') return 'hint';
  return 'enforce';
}

/** Serious = CRITICAL (any category), or a security finding of at least WARNING. */
export function isSerious(f: Finding): boolean {
  if (f.severity === 'CRITICAL') return true;
  return f.category === 'security' && (SEV_RANK[f.severity] ?? 0) >= (SEV_RANK.WARNING ?? 2);
}

const rank = (f: Finding) => SEV_RANK[f.severity] ?? 0;

export function applyScopeFilter(findings: Finding[], mode: ScopeMode): ScopeResult {
  if (mode !== 'enforce') return { kept: findings, suppressed: [], collapsed: 0 };

  const kept: Finding[] = [];
  const suppressed: ScopeSuppressed[] = [];
  const serious: Finding[] = [];

  for (const f of findings) {
    if (f.scope !== 'out_of_scope') {
      kept.push(f);
    } else if (isSerious(f)) {
      serious.push(f);
    } else {
      suppressed.push({ finding: f, reason: 'out of scope for the stated intent' });
    }
  }

  if (serious.length === 0) return { kept, suppressed, collapsed: 0 };

  const sorted = [...serious].sort((a, b) => rank(b) - rank(a) || b.confidence - a.confidence);
  const [best, ...rest] = sorted as [Finding, ...Finding[]];
  const note =
    rest.length > 0
      ? `\n\n_+${rest.length} more serious out-of-scope issue(s) were found and are not listed separately._`
      : '';
  kept.push({ ...best, kind: 'out_of_scope', rationale: `${best.rationale}${note}` });
  for (const f of rest) {
    suppressed.push({ finding: f, reason: 'serious out-of-scope issue collapsed into one finding' });
  }
  return { kept, suppressed, collapsed: rest.length };
}
