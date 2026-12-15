import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createApi } from './api/client.js';
import { loadConfig } from './config.js';
import { stderrLogger } from './log.js';
import { createServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const api = createApi({ baseUrl: config.apiUrl });
  const server = createServer({
    api,
    config,
    log: stderrLogger,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  await server.connect(new StdioServerTransport());
  stderrLogger.info(`ready (API ${config.apiUrl})`);
}

main().catch((e: unknown) => {
  stderrLogger.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
