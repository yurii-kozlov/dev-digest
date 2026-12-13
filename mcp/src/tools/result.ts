import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ApiError } from '../api/errors.js';
import { UserError } from '../domain/errors.js';
import type { Logger } from '../log.js';

/** Success: structuredContent plus the same JSON mirrored as text for clients that ignore it. */
export function ok<T extends Record<string, unknown>>(data: T): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

/** Execution error the model can read and act on (never a protocol error). */
export function toolError(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

const RATE_LIMITED =
  'Review rate limit reached (10 per minute). Wait a minute before calling run_agent_on_pr again; do not retry immediately.';

/** Map any failure inside a tool handler to an actionable isError result. */
export function errorResult(e: unknown, log: Logger): CallToolResult {
  if (e instanceof UserError) return toolError(e.message);
  if (e instanceof ApiError) {
    if (e.kind === 'rate_limited') return toolError(RATE_LIMITED);
    if (e.kind === 'server' || e.code === 'config_error') {
      const base = e.message.replace(/[.\s]+$/, '');
      return toolError(`${base}. Check Settings (API key, feature model) in Studio.`);
    }
    return toolError(e.message);
  }
  log.error(`unexpected error: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
  return toolError(`Unexpected error: ${e instanceof Error ? e.message : String(e)}`);
}
