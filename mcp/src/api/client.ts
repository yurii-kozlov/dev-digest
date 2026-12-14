import { z } from 'zod';
import {
  Agent,
  ApiErrorBody,
  BlastRadiusResponse,
  ConventionCandidate,
  PrMeta,
  Repo,
  ReviewRecord,
  ReviewRunResponse,
  RunSummary,
} from '@devdigest/shared';
import { ApiError } from './errors.js';

export interface ApiOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  /** Per-request timeout; default 10 s. */
  timeoutMs?: number;
}

/** Typed, Zod-validated view of the DevDigest REST endpoints this server uses. */
export interface Api {
  baseUrl: string;
  listRepos(): Promise<Repo[]>;
  /** DB-only lookup; rejects with ApiError kind `not_found` when the PR is not imported. */
  getPullByNumber(repoId: string, number: number): Promise<PrMeta>;
  /** Syncs the repo's PRs from GitHub and returns them. */
  syncPulls(repoId: string): Promise<PrMeta[]>;
  listAgents(): Promise<Agent[]>;
  startReview(prId: string, agentId: string): Promise<ReviewRunResponse>;
  /** Run history of a PR (any status). */
  listRuns(prId: string): Promise<RunSummary[]>;
  listReviews(prId: string): Promise<ReviewRecord[]>;
  listConventions(repoId: string): Promise<ConventionCandidate[]>;
  /** Blast radius of a PR from the repo index; `degraded`/`reason` say when it is incomplete. */
  getBlastRadius(prId: string): Promise<BlastRadiusResponse>;
}

const DEFAULT_TIMEOUT_MS = 10_000;

const NOT_REACHABLE = (url: string) =>
  `DevDigest API is not reachable at ${url}. Start it with ./scripts/dev.sh, then retry.`;

export function createApi(opts: ApiOptions): Api {
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request<S extends z.ZodTypeAny>(
    method: 'GET' | 'POST',
    path: string,
    schema: S,
    body?: unknown,
  ): Promise<z.infer<S>> {
    let res: Response;
    try {
      res = await doFetch(`${baseUrl}${path}`, {
        method,
        headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ApiError('unreachable', NOT_REACHABLE(baseUrl));
    }

    const text = await res.text().catch(() => '');
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!res.ok) throw classify(res.status, json);

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new ApiError('bad_response', `Unexpected response from ${method} ${path}.`, res.status);
    }
    return parsed.data;
  }

  return {
    baseUrl,
    listRepos: () => request('GET', '/repos', z.array(Repo)),
    getPullByNumber: (repoId, number) =>
      request('GET', `/repos/${encodeURIComponent(repoId)}/pulls/${number}`, PrMeta),
    syncPulls: (repoId) => request('GET', `/repos/${encodeURIComponent(repoId)}/pulls`, z.array(PrMeta)),
    listAgents: () => request('GET', '/agents', z.array(Agent)),
    startReview: (prId, agentId) =>
      request('POST', `/pulls/${encodeURIComponent(prId)}/review`, ReviewRunResponse, { agentId }),
    listRuns: (prId) => request('GET', `/pulls/${encodeURIComponent(prId)}/runs`, z.array(RunSummary)),
    listReviews: (prId) => request('GET', `/pulls/${encodeURIComponent(prId)}/reviews`, z.array(ReviewRecord)),
    listConventions: (repoId) =>
      request('GET', `/repos/${encodeURIComponent(repoId)}/conventions`, z.array(ConventionCandidate)),
    getBlastRadius: (prId) => request('GET', `/pulls/${encodeURIComponent(prId)}/blast`, BlastRadiusResponse),
  };
}

function classify(status: number, json: unknown): ApiError {
  const env = ApiErrorBody.safeParse(json);
  const code = env.success ? env.data.error.code : undefined;
  const message = env.success ? env.data.error.message : `API responded with HTTP ${status}`;

  if (status === 403 && code === 'forbidden_host') {
    return new ApiError(
      'validation',
      `${message}. Add the host used in DEVDIGEST_API_URL to API_ALLOWED_HOSTS on the server.`,
      status,
      code,
    );
  }
  if (status === 404) return new ApiError('not_found', message, status, code);
  if (status === 429) return new ApiError('rate_limited', message, status, code);
  if (status === 400 || status === 422) return new ApiError('validation', message, status, code);
  return new ApiError('server', message, status, code);
}
