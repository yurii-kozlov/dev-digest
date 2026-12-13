import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/devdigest-mcp');

let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});

describe('devdigest-mcp over stdio (API down)', () => {
  it('initializes, lists 5 tools and returns an actionable isError, proving stdout carries only JSON-RPC', async () => {
    const transport = new StdioClientTransport({
      command: bin,
      env: { ...(process.env as Record<string, string>), DEVDIGEST_API_URL: 'http://127.0.0.1:9' },
      stderr: 'pipe',
    });
    client = new Client({ name: 'smoke', version: '0' });
    // The SDK reports any non-JSON-RPC line on stdout through onerror.
    const protocolErrors: Error[] = [];
    client.onerror = (e) => protocolErrors.push(e);
    await client.connect(transport);

    expect(client.getServerVersion()?.name).toBe('devdigest');
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'],
    );

    const r = await client.callTool({ name: 'list_agents', arguments: {} });
    expect(r.isError).toBe(true);
    expect((r.content as { text: string }[])[0]!.text).toContain('./scripts/dev.sh');
    expect(protocolErrors).toEqual([]);
  }, 60_000);
});
