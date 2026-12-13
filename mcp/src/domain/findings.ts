import type { FindingRecord, ReviewRecord, RunSummary, Severity, Verdict } from '@devdigest/shared';

export type ResponseFormat = 'concise' | 'detailed';

export type FindingBriefOut = {
  severity: Severity;
  category: FindingRecord['category'];
  title: string;
  file: string;
  start_line: number;
  end_line: number;
  rationale?: string;
  suggestion?: string | null;
  confidence?: number;
}

export type RunResultOut = {
  status: 'done' | 'running';
  run_id: string;
  repo: string;
  pr: number;
  agent: string;
  verdict: Verdict | null;
  score: number | null;
  summary: string | null;
  cost_usd: number | null;
  counts: { critical: number; warning: number; suggestion: number };
  findings: FindingBriefOut[];
  truncated: boolean;
  hint?: string;
}

export interface RunResultOptions {
  minSeverity: Severity;
  limit: number;
  format: ResponseFormat;
}

const RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

export function severityRank(s: Severity): number {
  return RANK[s];
}

export function countBySeverity(findings: readonly Pick<FindingRecord, 'severity'>[]) {
  return {
    critical: findings.filter((f) => f.severity === 'CRITICAL').length,
    warning: findings.filter((f) => f.severity === 'WARNING').length,
    suggestion: findings.filter((f) => f.severity === 'SUGGESTION').length,
  };
}

/** Findings at or above `minSeverity`, sorted CRITICAL -> SUGGESTION, then file and line. */
export function filterAndSort(findings: readonly FindingRecord[], minSeverity: Severity): FindingRecord[] {
  return findings
    .filter((f) => RANK[f.severity] <= RANK[minSeverity])
    .sort(
      (a, b) =>
        RANK[a.severity] - RANK[b.severity] ||
        a.file.localeCompare(b.file) ||
        a.start_line - b.start_line,
    );
}

function toBrief(f: FindingRecord, format: ResponseFormat): FindingBriefOut {
  const base: FindingBriefOut = {
    severity: f.severity,
    category: f.category,
    title: f.title,
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line,
  };
  if (format === 'concise') return base;
  return { ...base, rationale: f.rationale, suggestion: f.suggestion ?? null, confidence: f.confidence };
}

export interface ToRunResultInput {
  run: RunSummary;
  /** The review persisted for this run; absent while the run is still going. */
  review: ReviewRecord | undefined;
  repo: string;
  pr: number;
  agent: string;
}

export interface RunIdentity {
  run_id: string;
  repo: string;
  pr: number;
  agent: string;
  cost_usd: number | null;
}

/** Result for a run that has not finished: no verdict yet, with a pointer to get_findings. */
export function runningResult(id: RunIdentity): RunResultOut {
  return {
    ...id,
    status: 'running',
    verdict: null,
    score: null,
    summary: null,
    counts: { critical: 0, warning: 0, suggestion: 0 },
    findings: [],
    truncated: false,
    hint: `Run ${id.run_id} is still going. Call get_findings with run_id "${id.run_id}" in a minute.`,
  };
}

/** Shape one run (+ its review) into the compact RunResult returned by the tools. */
export function toRunResult(input: ToRunResultInput, opts: RunResultOptions): RunResultOut {
  const { run, review, repo, pr, agent } = input;
  const common = { run_id: run.run_id, repo, pr, agent, cost_usd: run.cost_usd ?? null };

  if (run.status !== 'done' || !review) return runningResult(common);

  const kept = filterAndSort(review.findings, opts.minSeverity);
  const shown = kept.slice(0, opts.limit);
  const truncated = kept.length > shown.length;
  const out: RunResultOut = {
    ...common,
    status: 'done',
    verdict: review.verdict,
    score: review.score,
    summary: review.summary,
    counts: countBySeverity(review.findings),
    findings: shown.map((f) => toBrief(f, opts.format)),
    truncated,
  };
  if (truncated) {
    out.hint = `Showing ${shown.length} of ${kept.length} findings. Raise limit (max 100) or set min_severity to narrow.`;
  }
  return out;
}
