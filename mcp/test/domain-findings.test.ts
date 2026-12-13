import { describe, expect, it } from 'vitest';
import {
  countBySeverity,
  filterAndSort,
  runningResult,
  severityRank,
  toRunResult,
} from '../src/domain/findings.js';
import { finding, review, run } from './fixtures.js';

const base = { repo: 'acme/api', pr: 42, agent: 'General' };
const opts = { minSeverity: 'SUGGESTION', limit: 20, format: 'concise' } as const;

describe('severityRank / countBySeverity', () => {
  it('ranks CRITICAL before WARNING before SUGGESTION', () => {
    expect(severityRank('CRITICAL')).toBeLessThan(severityRank('WARNING'));
    expect(severityRank('WARNING')).toBeLessThan(severityRank('SUGGESTION'));
  });
  it('counts each severity', () => {
    const fs = [finding({ severity: 'CRITICAL' }), finding({ severity: 'WARNING' }), finding({ severity: 'WARNING' })];
    expect(countBySeverity(fs)).toEqual({ critical: 1, warning: 2, suggestion: 0 });
  });
});

describe('filterAndSort', () => {
  const fs = [
    finding({ id: '1', severity: 'SUGGESTION', file: 'a.ts', start_line: 1 }),
    finding({ id: '2', severity: 'WARNING', file: 'b.ts', start_line: 5 }),
    finding({ id: '3', severity: 'CRITICAL', file: 'z.ts', start_line: 9 }),
    finding({ id: '4', severity: 'WARNING', file: 'b.ts', start_line: 2 }),
    finding({ id: '5', severity: 'WARNING', file: 'a.ts', start_line: 8 }),
  ];
  it('sorts by severity, then file, then line', () => {
    expect(filterAndSort(fs, 'SUGGESTION').map((f) => f.id)).toEqual(['3', '5', '4', '2', '1']);
  });
  it('drops findings below min severity', () => {
    expect(filterAndSort(fs, 'WARNING').map((f) => f.id)).toEqual(['3', '5', '4', '2']);
    expect(filterAndSort(fs, 'CRITICAL').map((f) => f.id)).toEqual(['3']);
  });
  it('does not mutate its input', () => {
    const copy = [...fs];
    filterAndSort(fs, 'SUGGESTION');
    expect(fs).toEqual(copy);
  });
});

describe('toRunResult', () => {
  const rev = review({
    findings: [
      finding({ id: 's', severity: 'SUGGESTION', title: 'sug' }),
      finding({ id: 'c', severity: 'CRITICAL', title: 'crit', suggestion: null }),
      finding({ id: 'w', severity: 'WARNING', title: 'warn' }),
    ],
  });

  it('shapes a done run with sorted concise findings and no hint', () => {
    const r = toRunResult({ run: run(), review: rev, ...base }, opts);
    expect(r).toMatchObject({
      status: 'done',
      run_id: 'run-1',
      repo: 'acme/api',
      pr: 42,
      agent: 'General',
      verdict: 'request_changes',
      score: 55,
      summary: 'Needs work',
      cost_usd: 0.01,
      truncated: false,
    });
    expect(r.hint).toBeUndefined();
    expect(r.findings.map((f) => f.title)).toEqual(['crit', 'warn', 'sug']);
  });

  it('concise findings carry only location fields; detailed adds rationale, suggestion, confidence', () => {
    const concise = toRunResult({ run: run(), review: rev, ...base }, opts).findings[0]!;
    expect(Object.keys(concise).sort()).toEqual(
      ['category', 'end_line', 'file', 'severity', 'start_line', 'title'],
    );
    const detailed = toRunResult({ run: run(), review: rev, ...base }, { ...opts, format: 'detailed' }).findings;
    expect(detailed[0]).toMatchObject({ rationale: 'because', suggestion: null, confidence: 0.9 });
    expect(detailed[1]).toMatchObject({ suggestion: 'do x' });
  });

  it('filters by min_severity but counts over ALL findings', () => {
    const r = toRunResult({ run: run(), review: rev, ...base }, { ...opts, minSeverity: 'WARNING' });
    expect(r.findings.map((f) => f.title)).toEqual(['crit', 'warn']);
    expect(r.counts).toEqual({ critical: 1, warning: 1, suggestion: 1 });
    expect(r.truncated).toBe(false);
  });

  it('applies limit, flags truncated and gives a hint; counts stay over all', () => {
    const r = toRunResult({ run: run(), review: rev, ...base }, { ...opts, limit: 2 });
    expect(r.findings).toHaveLength(2);
    expect(r.truncated).toBe(true);
    expect(r.hint).toBe('Showing 2 of 3 findings. Raise limit (max 100) or set min_severity to narrow.');
    expect(r.counts).toEqual({ critical: 1, warning: 1, suggestion: 1 });
  });

  it('is not truncated when limit equals the number of findings', () => {
    const r = toRunResult({ run: run(), review: rev, ...base }, { ...opts, limit: 3 });
    expect(r.truncated).toBe(false);
    expect(r.hint).toBeUndefined();
  });

  it('returns a running result when the review is missing', () => {
    const r = toRunResult({ run: run(), review: undefined, ...base }, opts);
    expect(r.status).toBe('running');
    expect(r.verdict).toBeNull();
    expect(r.findings).toEqual([]);
    expect(r.hint).toContain('get_findings');
    expect(r.hint).toContain('run-1');
  });

  it('returns a running result when the run itself is not done', () => {
    const r = toRunResult({ run: run({ status: 'running' }), review: rev, ...base }, opts);
    expect(r.status).toBe('running');
    expect(r.findings).toEqual([]);
  });

  it('cost_usd is null when unknown', () => {
    expect(toRunResult({ run: run({ cost_usd: undefined }), review: rev, ...base }, opts).cost_usd).toBeNull();
  });
});

describe('runningResult', () => {
  it('has zero counts, null verdict and a get_findings hint with the run id', () => {
    const r = runningResult({ run_id: 'r9', repo: 'acme/api', pr: 1, agent: 'G', cost_usd: null });
    expect(r).toMatchObject({
      status: 'running',
      run_id: 'r9',
      verdict: null,
      score: null,
      summary: null,
      counts: { critical: 0, warning: 0, suggestion: 0 },
      truncated: false,
    });
    expect(r.hint).toContain('get_findings');
    expect(r.hint).toContain('r9');
  });
});
