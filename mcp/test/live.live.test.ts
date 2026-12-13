import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApi } from '../src/api/client.js';
import { loadConfig } from '../src/config.js';
import { silentLogger } from '../src/log.js';
import { createServer } from '../src/server.js';
import { AgentsResult, ConventionsResult, RunResult } from '../src/tools/schemas.js';

// Runs only via `npm run test:live` against a running dev stack:
//   DEVDIGEST_API_URL_LIVE=http://127.0.0.1:3001 npm run test:live
// run_agent_on_pr additionally needs LIVE_RUN=1 (it costs LLM tokens).
const liveUrl = process.env.DEVDIGEST_API_URL_LIVE;

describe.skipIf(!liveUrl)('devdigest-mcp against a live API', () => {
  let client: Client;
  const api = createApi({ baseUrl: liveUrl ?? 'http://127.0.0.1:3001' });

  beforeAll(async () => {
    const config = loadConfig({ DEVDIGEST_API_URL: liveUrl });
    const server = createServer({
      api,
      config,
      log: silentLogger,
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'live', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    await client.listTools();
  });

  afterAll(async () => {
    await client?.close();
  });

  it('list_agents returns the seeded agents', async () => {
    const r = await client.callTool({ name: 'list_agents', arguments: { include_disabled: true } });
    expect(r.isError).toBeFalsy();
    const out = AgentsResult.parse(r.structuredContent);
    expect(out.agents.length).toBeGreaterThan(0);
    const names = out.agents.map((a) => a.name);
    expect(names).toEqual(expect.arrayContaining(['General Reviewer', 'Security Reviewer']));
  });

  it('get_conventions returns a schema-valid result for the first repo', async () => {
    const repos = await api.listRepos();
    if (repos.length === 0) return; // nothing seeded; nothing to assert
    const r = await client.callTool({ name: 'get_conventions', arguments: { repo: repos[0]!.full_name } });
    expect(r.isError).toBeFalsy();
    ConventionsResult.parse(r.structuredContent);
  });

  it('get_findings returns a valid RunResult or the "No finished review" error', async () => {
    const repos = await api.listRepos();
    let checked = false;
    for (const repo of repos) {
      const pulls = await api.syncPulls(repo.id).catch(() => []);
      const first = pulls[0];
      if (!first) continue;
      const r = await client.callTool({ name: 'get_findings', arguments: { repo: repo.full_name, pr: first.number } });
      if (r.isError) {
        expect((r.content as { text: string }[])[0]!.text).toMatch(/^No finished review for /);
      } else {
        RunResult.parse(r.structuredContent);
      }
      checked = true;
      break;
    }
    if (!checked) return; // no seeded PRs
  });

  it.skipIf(process.env.LIVE_RUN !== '1')('run_agent_on_pr returns done or running (costs LLM tokens)', async () => {
    const repo = (await api.listRepos())[0]!;
    const pr = (await api.syncPulls(repo.id))[0]!;
    const r = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: repo.full_name, pr: pr.number, agent: 'General Reviewer' },
    });
    expect(r.isError).toBeFalsy();
    expect(['done', 'running']).toContain(RunResult.parse(r.structuredContent).status);
  });
});
