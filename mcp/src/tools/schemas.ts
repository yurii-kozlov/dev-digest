import { z } from 'zod';
import { BlastRadiusResponse, Finding, Severity, Verdict } from '@devdigest/shared';

// ---- Shared input fields (flat primitives; `repo` format is checked in the handler) ----
export const repo = z.string().min(3).describe('GitHub repository as "owner/name", e.g. "acme/api"');
export const pr = z.number().int().positive().describe('Pull request number, e.g. 42');
export const min_severity = Severity.default('SUGGESTION').describe('Lowest severity to include');
export const limit = z.number().int().min(1).max(100).default(20).describe('Max findings to return');
export const response_format = z
  .enum(['concise', 'detailed'])
  .default('concise')
  .describe('concise: location + title; detailed: adds rationale, suggestion, confidence');

// ---- Output: RunResult (run_agent_on_pr, get_findings) ----
// Nullable primitives carry a no-op check (`.min(0)`, `.finite()`): without one,
// zod-to-json-schema emits `type: ["string","null"]`, which single-`type` clients
// (e.g. Gemini's OpenAPI subset) reject. With it they get `anyOf`. See specs/M4-mcp.md.
export const FindingBrief = Finding.pick({
  severity: true,
  category: true,
  title: true,
  file: true,
  start_line: true,
  end_line: true,
}).extend({
  rationale: z.string().optional(),
  suggestion: z.string().min(0).nullish(),
  confidence: z.number().optional(),
});

export const RunResult = z.object({
  status: z.enum(['done', 'running']),
  run_id: z.string(),
  repo: z.string(),
  pr: z.number().int(),
  agent: z.string(),
  verdict: Verdict.nullable(),
  score: z.number().int().nullable(),
  summary: z.string().min(0).nullable(),
  cost_usd: z.number().finite().nullable(),
  counts: z.object({
    critical: z.number().int(),
    warning: z.number().int(),
    suggestion: z.number().int(),
  }),
  findings: z.array(FindingBrief),
  truncated: z.boolean(),
  hint: z.string().optional(),
});

// ---- Output: list_agents / get_conventions ----
export const AgentsResult = z.object({
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      model: z.string(),
      enabled: z.boolean(),
    }),
  ),
});

export const ConventionsResult = z.object({
  repo: z.string(),
  conventions: z.array(
    z.object({
      rule: z.string(),
      evidence_path: z.string(),
      confidence: z.number(),
      accepted: z.boolean(),
    }),
  ),
  total: z.number().int(),
  truncated: z.boolean(),
  hint: z.string().optional(),
});

// ---- Output: get_blast_radius (the REST payload plus the resolved repo and PR number) ----
export const BlastRadiusResult = BlastRadiusResponse.extend({
  repo: z.string(),
  pr: z.number().int(),
});
