import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { pickRun } from '../domain/resolve.js';
import { runningResult, toRunResult } from '../domain/findings.js';
import { errorResult, ok } from './result.js';
import { limit, min_severity, pr, repo, response_format, RunResult } from './schemas.js';
import { resolvePr, resolveRepo } from './lookup.js';
import type { ToolDeps } from './deps.js';

export function registerGetFindings(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_findings',
    {
      title: 'Get review findings',
      description:
        'Get the verdict and findings of an existing DevDigest review run on a pull request, without starting a new run. Omit run_id for the latest finished run. Example: {"repo": "acme/api", "pr": 42}.',
      inputSchema: {
        repo,
        pr,
        run_id: z.string().optional().describe('Run id from run_agent_on_pr; omit for the latest finished run'),
        min_severity,
        limit,
        response_format,
      },
      outputSchema: RunResult.shape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { api } = deps;
        const repoRow = await resolveRepo(api, args.repo);
        const prRow = await resolvePr(api, repoRow, args.pr, { syncIfMissing: false });
        const runs = await api.listRuns(prRow.id);
        const run = pickRun(runs, prRow, repoRow.full_name, args.run_id);
        const identity = {
          repo: repoRow.full_name,
          pr: prRow.number,
          agent: run.agent_name ?? 'unknown',
        };
        if (run.status !== 'done') {
          return ok(runningResult({ ...identity, run_id: run.run_id, cost_usd: run.cost_usd ?? null }));
        }
        const review = (await api.listReviews(prRow.id)).find((r) => r.run_id === run.run_id);
        return ok(
          toRunResult(
            { run, review, ...identity },
            { minSeverity: args.min_severity, limit: args.limit, format: args.response_format },
          ),
        );
      } catch (e) {
        return errorResult(e, deps.log);
      }
    },
  );
}
