import { z } from 'zod';

const DEFAULT_API_URL = 'http://127.0.0.1:3001';
const DEFAULT_WAIT_MS = 90_000;

const Env = z.object({
  DEVDIGEST_API_URL: z
    .string()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), 'must start with http:// or https://')
    .default(DEFAULT_API_URL),
  DEVDIGEST_MCP_WAIT_MS: z.coerce.number().int().min(0).max(600_000).default(DEFAULT_WAIT_MS),
});

export interface Config {
  /** API base URL without a trailing slash. */
  apiUrl: string;
  /** Max time run_agent_on_pr waits for a run before returning status "running". */
  waitMs: number;
}

/** Parse the process environment once at boot. Throws a readable Error on bad values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse({
    DEVDIGEST_API_URL: env.DEVDIGEST_API_URL || undefined,
    DEVDIGEST_MCP_WAIT_MS: env.DEVDIGEST_MCP_WAIT_MS || undefined,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid devdigest-mcp configuration: ${issues}`);
  }
  return {
    apiUrl: parsed.data.DEVDIGEST_API_URL.replace(/\/+$/, ''),
    waitMs: parsed.data.DEVDIGEST_MCP_WAIT_MS,
  };
}
