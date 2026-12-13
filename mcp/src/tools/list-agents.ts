import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { AgentsResult } from './schemas.js';
import { errorResult, ok } from './result.js';
import type { ToolDeps } from './deps.js';

export function registerListAgents(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'list_agents',
    {
      title: 'List reviewer agents',
      description:
        'List the reviewer agents configured in DevDigest: id, name, model, enabled. Call this first to get a valid `agent` for run_agent_on_pr. Example: {} or {"include_disabled": true}.',
      inputSchema: {
        include_disabled: z.boolean().default(false).describe('Also list disabled agents'),
      },
      outputSchema: AgentsResult.shape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ include_disabled }) => {
      try {
        const agents = await deps.api.listAgents();
        return ok({
          agents: agents
            .filter((a) => include_disabled || a.enabled)
            .map((a) => ({
              id: a.id,
              name: a.name,
              description: a.description,
              model: a.model,
              enabled: a.enabled,
            })),
        });
      } catch (e) {
        return errorResult(e, deps.log);
      }
    },
  );
}
