import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { errorResult, ok } from './result.js';
import { ConventionsResult, repo } from './schemas.js';
import { resolveRepo } from './lookup.js';
import type { ToolDeps } from './deps.js';

const NO_CONVENTIONS_HINT = 'No conventions yet. Extract them in Studio (repo → Conventions).';

export function registerGetConventions(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get repo conventions',
      description:
        'Get the coding conventions DevDigest extracted for a repository: rule, evidence file, confidence. Use before writing or reviewing code in that repo. Returns accepted conventions only unless include_unaccepted is true. Example: {"repo": "acme/api"}.',
      inputSchema: {
        repo,
        include_unaccepted: z.boolean().default(false).describe('Also include conventions not yet accepted'),
        limit: z.number().int().min(1).max(100).default(30).describe('Max conventions to return'),
      },
      outputSchema: ConventionsResult.shape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const repoRow = await resolveRepo(deps.api, args.repo);
        const all = await deps.api.listConventions(repoRow.id);
        const kept = all
          .filter((c) => args.include_unaccepted || c.accepted)
          .sort((a, b) => b.confidence - a.confidence);
        const shown = kept.slice(0, args.limit);
        const truncated = kept.length > shown.length;

        let hint: string | undefined;
        if (truncated) {
          hint = `Showing ${shown.length} of ${kept.length} conventions. Raise limit (max 100) to see more.`;
        } else if (kept.length === 0) {
          hint =
            all.length > 0
              ? 'No accepted conventions. Pass include_unaccepted: true to see the proposed ones.'
              : NO_CONVENTIONS_HINT;
        }

        return ok({
          repo: repoRow.full_name,
          conventions: shown.map((c) => ({
            rule: c.rule,
            evidence_path: c.evidence_path,
            confidence: c.confidence,
            accepted: c.accepted,
          })),
          total: kept.length,
          truncated,
          ...(hint ? { hint } : {}),
        });
      } catch (e) {
        return errorResult(e, deps.log);
      }
    },
  );
}
