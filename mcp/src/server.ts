import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';
import type { ToolDeps } from './tools/deps.js';

export type { ToolDeps } from './tools/deps.js';

const INSTRUCTIONS =
  'Local DevDigest pull-request reviewer. Typical flow: list_agents → run_agent_on_pr(repo, pr, agent) → get_findings(repo, pr, run_id) if the run was still running. repo is "owner/name", pr is the PR number. get_conventions returns the repo\'s coding rules. Requires the DevDigest API (./scripts/dev.sh).';

/** Build the MCP server with its 5 tools; transport is attached by the caller. */
export function createServer(deps: ToolDeps): McpServer {
  const server = new McpServer({ name: 'devdigest', version: '0.1.0' }, { instructions: INSTRUCTIONS });
  registerListAgents(server, deps);
  registerRunAgentOnPr(server, deps);
  registerGetFindings(server, deps);
  registerGetConventions(server, deps);
  registerGetBlastRadius(server, deps);
  return server;
}
