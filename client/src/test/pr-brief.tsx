/* Shared fixtures for the PR Brief tests. */
import type { FindingRecord, PrBriefRecord, ReviewRecord, Risk } from "@devdigest/shared";

export function risk(title: string, overrides: Partial<Risk> = {}): Risk {
  return {
    kind: "security",
    title,
    explanation: `why ${title}`,
    severity: "medium",
    file_refs: ["src/core.ts"],
    ...overrides,
  };
}

export function briefRecord(overrides: Partial<PrBriefRecord> = {}): PrBriefRecord {
  return {
    pr_id: "p1",
    intent: null,
    blast: null,
    history: null,
    summary: "Adds a limiter to the public API.",
    risks: { risks: [risk("Token leak", { severity: "high" })] },
    review_focus: [{ file: "src/core.ts", line: 2, reason: "new limiter logic" }],
    head_sha: "sha-1",
    generated_at: "2026-01-01T00:00:00.000Z",
    stale: false,
    inputs: [],
    provider: "openai",
    model: "gpt-4.1",
    tokens_in: 8200,
    tokens_out: 1300,
    cost_usd: 0.014,
    ...overrides,
  };
}

export function finding(id: string, overrides: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: `Title ${id}`,
    file: "src/core.ts",
    start_line: 2,
    end_line: 2,
    rationale: "because",
    confidence: 0.9,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...overrides,
  };
}

export function reviewRecord(overrides: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id: "r1",
    pr_id: "p1",
    agent_id: null,
    run_id: null,
    agent_name: "Security Agent",
    kind: "review",
    verdict: "request_changes",
    summary: "The review's own text.",
    score: 62,
    model: null,
    created_at: "2026-01-01T00:00:00Z",
    findings: [],
    ...overrides,
  };
}

/** A promise settled by the test, to hold a request in flight. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
