import type { Api } from '../api/client.js';
import type { Config } from '../config.js';
import type { Logger } from '../log.js';

/** Everything a tool needs from the outside world; injected so tests can fake it. */
export interface ToolDeps {
  api: Api;
  config: Config;
  log: Logger;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}
