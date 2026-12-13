import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { BlastRadius } from '@devdigest/shared';
import { toolError } from './result.js';
import { pr, repo } from './schemas.js';

export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'PR blast radius (not implemented)',
      description:
        'Not implemented yet. Will return a pull request\'s impact map from repo-intel: changed symbols, their callers, affected endpoints and crons. Example: {"repo": "acme/api", "pr": 42}.',
      inputSchema: { repo, pr },
      outputSchema: BlastRadius.shape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () =>
      toolError(
        'get_blast_radius is not implemented yet. Use get_findings for review results of this PR.',
      ),
  );
}
