import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { errorResult, ok } from './result.js';
import { BlastRadiusResult, pr, repo } from './schemas.js';
import { resolvePr, resolveRepo } from './lookup.js';
import type { ToolDeps } from './deps.js';

export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'PR blast radius',
      description:
        'Get a pull request\'s impact map from the repo index: changed symbols, their callers (file:line), affected HTTP endpoints and crons, plus degraded/reason when the index is incomplete. Call before changing or reviewing code that others depend on. Example: {"repo": "acme/api", "pr": 42}.',
      inputSchema: { repo, pr },
      outputSchema: BlastRadiusResult.shape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const repoRow = await resolveRepo(deps.api, args.repo);
        const pull = await resolvePr(deps.api, repoRow, args.pr, { syncIfMissing: false });
        const data = await deps.api.getBlastRadius(pull.id);
        return ok({ repo: repoRow.full_name, pr: args.pr, ...data });
      } catch (e) {
        return errorResult(e, deps.log);
      }
    },
  );
}
