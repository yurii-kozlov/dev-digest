import type {
  Agent,
  BlastRadiusResponse,
  ConventionCandidate,
  FindingRecord,
  PrMeta,
  Repo,
  ReviewRecord,
  RunSummary,
} from '@devdigest/shared';

export function repo(over: Partial<Repo> = {}): Repo {
  return {
    id: 'repo-1',
    workspace_id: 'ws-1',
    owner: 'acme',
    name: 'api',
    full_name: 'acme/api',
    default_branch: 'main',
    clone_path: null,
    last_polled_at: null,
    created_by: null,
    ...over,
  };
}

export function pr(over: Partial<PrMeta> = {}): PrMeta {
  return {
    id: 'pr-1',
    number: 42,
    title: 'Add thing',
    author: 'dev',
    branch: 'feat',
    base: 'main',
    head_sha: 'abc',
    additions: 1,
    deletions: 0,
    files_count: 1,
    status: 'open',
    ...over,
  };
}

export function agent(over: Partial<Agent> = {}): Agent {
  return {
    id: 'agent-1',
    name: 'General',
    description: 'General reviewer',
    provider: 'openai',
    model: 'gpt-x',
    system_prompt: 'secret prompt',
    enabled: true,
    version: 1,
    strategy: 'single-pass',
    ci_fail_on: 'critical',
    repo_intel: true,
    ...over,
  } as Agent;
}

export function run(over: Partial<RunSummary> = {}): RunSummary {
  return {
    run_id: 'run-1',
    agent_id: 'agent-1',
    agent_name: 'General',
    provider: 'openai',
    model: 'gpt-x',
    status: 'done',
    error: null,
    duration_ms: 10,
    tokens_in: 1,
    tokens_out: 1,
    cost_usd: 0.01,
    findings_count: 0,
    grounding: null,
    ran_at: '2026-01-01T00:00:00.000Z',
    score: 80,
    blockers: 0,
    ...over,
  };
}

export function finding(over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id: 'f-1',
    severity: 'WARNING',
    category: 'bug',
    title: 'A finding',
    file: 'src/a.ts',
    start_line: 1,
    end_line: 2,
    rationale: 'because',
    suggestion: 'do x',
    confidence: 0.9,
    review_id: 'rev-1',
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

export function review(over: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id: 'rev-1',
    pr_id: 'pr-1',
    agent_id: 'agent-1',
    run_id: 'run-1',
    agent_name: 'General',
    kind: 'review',
    verdict: 'request_changes',
    summary: 'Needs work',
    score: 55,
    model: 'gpt-x',
    created_at: '2026-01-01T00:00:00.000Z',
    findings: [],
    ...over,
  };
}

export function convention(over: Partial<ConventionCandidate> = {}): ConventionCandidate {
  return {
    id: 'c-1',
    rule: 'Use named exports',
    evidence_path: 'src/index.ts',
    evidence_snippet: 'export const x',
    confidence: 0.8,
    accepted: true,
    ...over,
  };
}

/** Build a fetch fake that answers with a JSON body; records calls. */
export function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function blast(over: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse {
  return {
    changed_symbols: [{ name: 'rateLimit', file: 'src/rl.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'rateLimit',
        callers: [{ name: 'publicRouter', file: 'src/router.ts', line: 23 }],
        endpoints_affected: ['GET /api/x'],
        crons_affected: ['nightly-sync'],
      },
    ],
    summary: '1 changed symbol · 1 caller · 1 endpoint · 1 cron',
    degraded: false,
    ...over,
  };
}
