import 'dotenv/config';
import { z } from 'zod';
import { homedir } from 'node:os';
import { join, isAbsolute, resolve } from 'node:path';
import picomatch from 'picomatch';
import { ConfigError } from './errors.js';

/**
 * Central, zod-validated environment config. Loaded once at startup.
 *
 * NOTE: secret keys (OPENAI/ANTHROPIC/OPENROUTER/GITHUB_TOKEN) are deliberately
 * NOT in this schema. Feature code must access secrets through SecretsProvider,
 * never via process.env or AppConfig — the SecretsProvider is the one chokepoint
 * that reads process.env directly (see adapters/secrets/local.ts). Listing them
 * here would be dead config that never reaches AppConfig.
 */
const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default('postgres://devdigest:devdigest@localhost:5432/devdigest'),
  // Memory/RAG embeddings run on OpenAI (text-embedding-3-small, 1536-dim — the
  // pgvector columns are locked to that). Default OFF so the app makes ZERO
  // OpenAI requests; set EMBEDDINGS_ENABLED=true to turn memory retrieval on.
  EMBEDDINGS_ENABLED: z.string().optional(),
  // repo-intel facade (Tier 1). Default ON — reviews get repo skeleton +
  // callers context. Set REPO_INTEL_ENABLED=false to opt out, in which case
  // every consumer degrades to ripgrep-identical behavior (acceptance #10).
  // Note: even when on, sections only populate once the repo is indexed; an
  // unindexed repo degrades gracefully. Per-agent override: agents.repo_intel.
  REPO_INTEL_ENABLED: z.string().optional(),
  API_PORT: z.coerce.number().int().default(3001),
  // S2 (security hardening) — the API has no authentication, so it
  // binds to loopback by default. Binding anything wider (e.g. 0.0.0.0 inside
  // a container) exposes every route to the network: only do it behind your
  // own access control, and list the hostnames clients will use in
  // API_ALLOWED_HOSTS or the Host check rejects them.
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_ALLOWED_HOSTS: z.string().optional(),
  WEB_PORT: z.coerce.number().int().default(3000),
  DEVDIGEST_CLONE_DIR: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // `.env` (and .env.example) ship `LOG_LEVEL=` empty; an empty string is not a
  // valid enum member, so coerce '' → undefined to fall through to the default.
  // Prompt-assembly logging. `verbose` adds content fingerprints and previews of
  // our own templates; it is honoured ONLY for a local dev API (NODE_ENV not
  // production, API bound to loopback). Anything else → standard (sizes only).
  DEVDIGEST_PROMPT_LOG: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['standard', 'verbose']).optional(),
  ),
  // Project context (M5): comma-separated globs of repo docs the studio lists.
  PROJECT_CONTEXT_GLOBS: z.string().optional(),
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
});

export type AppConfig = {
  databaseUrl: string;
  apiPort: number;
  /** Interface the API listens on. Loopback unless API_HOST says otherwise. */
  apiHost: string;
  /**
   * Hostnames (no port, lowercase) accepted in the `Host` header — the
   * DNS-rebinding guard in `platform/local-only.ts`.
   */
  allowedHosts: string[];
  /** Browser origins allowed to call the API (CORS + Origin check). */
  allowedOrigins: string[];
  webPort: number;
  /** Absolute path where repos are cloned (~/.devdigest/workspace by default). */
  cloneDir: string;
  /** Absolute path to the writable secrets store (BYO keys from the UI). */
  secretsPath: string;
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  /** Allowed CORS origin for the Next.js dev server. */
  webOrigin: string;
  /** Whether memory/RAG embeddings (OpenAI) are enabled. Default false. */
  embeddingsEnabled: boolean;
  /**
   * Whether the repo-intel facade (Tier 1: phantom-gate, callers-in-prompt) is
   * active. Default ON — set REPO_INTEL_ENABLED=false to opt out, in which case
   * every facade method returns its degraded result (`[]`) so consumers behave
   * EXACTLY like the ripgrep-only baseline.
   */
  repoIntelEnabled: boolean;
  /**
   * Prompt-assembly log detail. `verbose` only when requested via
   * DEVDIGEST_PROMPT_LOG=verbose AND running locally; `verboseRefused` says why
   * a verbose request was downgraded (logged once at startup).
   */
  promptLog: { mode: 'standard' | 'verbose'; verboseRefused?: string };
  /** Project-context doc discovery (M5). */
  projectContext: {
    /** Configured globs, as given (for display). */
    globs: string[];
    /** True when a repo-relative path is a doc: matches a glob and is not under `.git/`. */
    isDocPath: (path: string) => boolean;
  };
};

export const DEFAULT_PROJECT_CONTEXT_GLOBS = '**/{specs,docs,insights}/**/*.md';

/** Parse + compile the project-context globs once. An invalid glob throws a ConfigError naming it. */
export function resolveProjectContextGlobs(raw: string | undefined): AppConfig['projectContext'] {
  // Split on commas outside braces so the default `{a,b}` alternation survives.
  const globs: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of raw && raw.trim() ? raw : DEFAULT_PROJECT_CONTEXT_GLOBS) {
    if (ch === '{') depth++;
    if (ch === '}') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      globs.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  globs.push(cur.trim());
  const list = globs.filter((g) => g.length > 0);
  const matchers = list.map((g) => {
    try {
      // picomatch is lenient: reject unbalanced braces/brackets and absolute or `..` globs explicitly.
      if (
        (g.match(/\{/g) ?? []).length !== (g.match(/\}/g) ?? []).length ||
        (g.match(/\[/g) ?? []).length !== (g.match(/\]/g) ?? []).length ||
        g.startsWith('/') ||
        g.split('/').includes('..')
      ) {
        throw new Error('unbalanced or unsafe pattern');
      }
      return picomatch(g, { dot: true });
    } catch (err) {
      throw new ConfigError(`PROJECT_CONTEXT_GLOBS: invalid glob "${g}": ${(err as Error).message}`);
    }
  });
  return {
    globs: list,
    isDocPath: (path) =>
      !/(^|\/)\.git(\/|$)/.test(path) && matchers.some((m) => m(path)),
  };
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/** Verbose prompt logs are a local debugging aid: never in production or on a network-exposed API. */
export function resolvePromptLog(
  requested: 'standard' | 'verbose' | undefined,
  nodeEnv: AppConfig['nodeEnv'],
  apiHost: string,
): AppConfig['promptLog'] {
  if (requested !== 'verbose') return { mode: 'standard' };
  if (nodeEnv === 'production') return { mode: 'standard', verboseRefused: 'NODE_ENV=production' };
  if (!LOOPBACK_HOSTS.has(apiHost.toLowerCase())) {
    return { mode: 'standard', verboseRefused: `API_HOST=${apiHost} is not loopback` };
  }
  return { mode: 'verbose' };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  const cloneDirRaw =
    parsed.DEVDIGEST_CLONE_DIR ?? join(homedir(), '.devdigest', 'workspace');
  const cloneDir = isAbsolute(cloneDirRaw) ? cloneDirRaw : resolve(process.cwd(), cloneDirRaw);
  return {
    databaseUrl: parsed.DATABASE_URL,
    apiPort: parsed.API_PORT,
    apiHost: parsed.API_HOST,
    allowedHosts: [
      'localhost',
      '127.0.0.1',
      '::1',
      ...(parsed.API_ALLOWED_HOSTS ?? '')
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h.length > 0),
    ],
    allowedOrigins: [`http://localhost:${parsed.WEB_PORT}`, `http://127.0.0.1:${parsed.WEB_PORT}`],
    webPort: parsed.WEB_PORT,
    cloneDir,
    secretsPath: join(homedir(), '.devdigest', 'secrets.json'),
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL ?? (parsed.NODE_ENV === 'test' ? 'silent' : 'info'),
    webOrigin: `http://localhost:${parsed.WEB_PORT}`,
    embeddingsEnabled: parsed.EMBEDDINGS_ENABLED === 'true',
    repoIntelEnabled: parsed.REPO_INTEL_ENABLED !== 'false',
    promptLog: resolvePromptLog(parsed.DEVDIGEST_PROMPT_LOG, parsed.NODE_ENV, parsed.API_HOST),
    projectContext: resolveProjectContextGlobs(parsed.PROJECT_CONTEXT_GLOBS),
  };
}
