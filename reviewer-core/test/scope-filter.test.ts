import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { applyScopeFilter, scopeModeFor, isSerious } from '../src/review/scope-filter.js';
import { assemblePrompt, wrapUntrusted, type IntentContext } from '../src/index.js';

let seq = 0;
function f(over: Partial<Finding> = {}): Finding {
  seq += 1;
  return {
    id: `f${seq}`,
    severity: 'WARNING',
    category: 'bug',
    title: `finding ${seq}`,
    file: 'src/a.ts',
    start_line: 1,
    end_line: 1,
    rationale: 'because',
    confidence: 0.5,
    kind: 'finding',
    ...over,
  } as Finding;
}

const intent = (over: Partial<IntentContext> = {}): IntentContext => ({
  summary: 'Add rate limiting',
  in_scope: ['rate limiter'],
  out_of_scope: ['auth'],
  risk_areas: ['latency'],
  confidence: 'high',
  stale: false,
  ...over,
});

describe('scopeModeFor', () => {
  it('maps intent trust to a mode', () => {
    expect(scopeModeFor(undefined)).toBe('off');
    expect(scopeModeFor(intent({ confidence: 'high' }))).toBe('enforce');
    expect(scopeModeFor(intent({ confidence: 'medium' }))).toBe('enforce');
    expect(scopeModeFor(intent({ confidence: 'low' }))).toBe('hint');
    expect(scopeModeFor(intent({ stale: true }))).toBe('hint');
  });
});

describe('isSerious', () => {
  it('is CRITICAL of any category, or security at WARNING or above', () => {
    expect(isSerious(f({ severity: 'CRITICAL', category: 'style' as Finding['category'] }))).toBe(true);
    expect(isSerious(f({ severity: 'WARNING', category: 'security' }))).toBe(true);
    expect(isSerious(f({ severity: 'SUGGESTION', category: 'security' }))).toBe(false);
    expect(isSerious(f({ severity: 'WARNING', category: 'bug' }))).toBe(false);
  });
});

describe('applyScopeFilter', () => {
  it('hint and off modes never drop anything', () => {
    const all = [f({ scope: 'out_of_scope' }), f({ scope: 'out_of_scope', severity: 'CRITICAL' })];
    for (const mode of ['hint', 'off'] as const) {
      const r = applyScopeFilter(all, mode);
      expect(r.kept).toEqual(all);
      expect(r.suppressed).toEqual([]);
      expect(r.collapsed).toBe(0);
    }
  });

  it('enforce drops non-serious out_of_scope but never untagged or in_scope findings', () => {
    const untagged = f();
    const inScope = f({ scope: 'in_scope' });
    const noise = f({ scope: 'out_of_scope', severity: 'SUGGESTION' });
    const r = applyScopeFilter([untagged, noise, inScope], 'enforce');
    expect(r.kept).toEqual([untagged, inScope]);
    expect(r.suppressed.map((s) => s.finding.id)).toEqual([noise.id]);
    expect(r.collapsed).toBe(0);
  });

  it('enforce keeps a single serious out_of_scope finding as kind out_of_scope without a "+N more" note', () => {
    const crit = f({ scope: 'out_of_scope', severity: 'CRITICAL', rationale: 'bad' });
    const r = applyScopeFilter([crit], 'enforce');
    expect(r.kept).toHaveLength(1);
    expect(r.kept[0]!.kind).toBe('out_of_scope');
    expect(r.kept[0]!.rationale).toBe('bad');
  });

  it('enforce collapses many serious out_of_scope findings into exactly one with "+N more"', () => {
    const a = f({ scope: 'out_of_scope', severity: 'CRITICAL', confidence: 0.4 });
    const b = f({ scope: 'out_of_scope', severity: 'CRITICAL', confidence: 0.9 });
    const c = f({ scope: 'out_of_scope', severity: 'WARNING', category: 'security', confidence: 0.99 });
    const normal = f();
    const r = applyScopeFilter([a, normal, b, c], 'enforce');
    const oos = r.kept.filter((x) => x.kind === 'out_of_scope');
    expect(oos).toHaveLength(1);
    expect(oos[0]!.id).toBe(b.id); // highest severity, then confidence
    expect(oos[0]!.rationale).toContain('+2 more');
    expect(r.kept).toContain(normal);
    expect(r.collapsed).toBe(2);
    expect(r.suppressed.map((s) => s.finding.id).sort()).toEqual([a.id, c.id].sort());
  });
});

describe('assemblePrompt without intent', () => {
  it('is byte-identical to the pre-intent prompt: no intent or scope-rules section', () => {
    const { messages, assembly } = assemblePrompt({ system: 'SYS', diff: 'DIFF', task: 'Review PR' });
    expect(messages[1]!.content).toBe(`Review PR\n\n## Diff to review\n${wrapUntrusted('diff', 'DIFF')}`);
    expect(assembly.intent).toBeNull();
    expect(messages[1]!.content).not.toMatch(/Stated intent|Scope rules/);
  });

  it('with intent adds the wrapped intent block and the scope rules before the diff', () => {
    const { messages, assembly } = assemblePrompt({ system: 'SYS', diff: 'DIFF', intent: intent({ stale: true }) });
    const user = messages[1]!.content;
    expect(user).toContain('## Stated intent');
    expect(user).toContain('Summary: Add rate limiting');
    expect(user).toContain('derived for an earlier commit');
    expect(user.indexOf('## Scope rules')).toBeGreaterThan(user.indexOf('## Stated intent'));
    expect(user.indexOf('## Scope rules')).toBeLessThan(user.indexOf('## Diff to review'));
    expect(assembly.intent).toContain('Summary: Add rate limiting');
  });
});
