import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { UserError } from '../domain/errors.js';
import { matchAgent } from '../domain/resolve.js';
import { runningResult, toRunResult } from '../domain/findings.js';
import { waitForRun } from '../domain/wait.js';
import { errorResult, ok } from './result.js';
import { limit, min_severity, pr, repo, response_format, RunResult } from './schemas.js';
import { resolvePr, resolveRepo } from './lookup.js';
import type { ToolDeps } from './deps.js';

export function registerRunAgentOnPr(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Run review on a PR',
      description:
        'Review a pull request with one DevDigest reviewer agent and return the finished result: verdict, score and findings sorted by severity. Each call starts a NEW run (costs LLM tokens) and waits up to ~90 s; if the run is still going it returns status "running" with run_id, then call get_findings. Example: {"repo": "acme/api", "pr": 42, "agent": "General Reviewer"}.',
      inputSchema: {
        repo,
        pr,
        agent: z.string().min(1).describe('Agent id or exact name; see list_agents'),
        min_severity,
        limit,
        response_format,
      },
      outputSchema: RunResult.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const { api, config } = deps;
        const repoRow = await resolveRepo(api, args.repo);
        const prRow = await resolvePr(api, repoRow, args.pr, { syncIfMissing: true });
        const agent = matchAgent(await api.listAgents(), args.agent);

        const started = await api.startReview(prRow.id, agent.id);
        const target = started.runs[0];
        if (!target) throw new UserError('The API started no run. Check Settings (API key, feature model) in Studio.');

        const identity = {
          run_id: target.run_id,
          repo: repoRow.full_name,
          pr: prRow.number,
          agent: target.agent_name,
        };

        const outcome = await waitForRun(
          {
            poll: async () => (await api.listRuns(prRow.id)).find((r) => r.run_id === target.run_id),
            now: deps.now,
            sleep: deps.sleep,
          },
          { budgetMs: config.waitMs },
        );

        if (outcome.state === 'timeout') {
          return ok(runningResult({ ...identity, cost_usd: outcome.run?.cost_usd ?? null }));
        }
        if (outcome.state !== 'done') {
          throw new UserError(
            `Run ${target.run_id} ${outcome.state}: ${outcome.run.error ?? 'no error recorded'}. Fix the cause (e.g. API key / model in Settings) and call run_agent_on_pr again.`,
          );
        }

        const review = (await api.listReviews(prRow.id)).find((r) => r.run_id === target.run_id);
        return ok(
          toRunResult(
            { run: outcome.run, review, repo: identity.repo, pr: identity.pr, agent: identity.agent },
            { minSeverity: args.min_severity, limit: args.limit, format: args.response_format },
          ),
        );
      } catch (e) {
        return errorResult(e, deps.log);
      }
    },
  );
}
