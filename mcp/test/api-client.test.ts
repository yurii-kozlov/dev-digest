import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import { agent, convention, jsonResponse, pr, repo, review, run } from './fixtures.js';

const fetchMock = vi.fn<typeof fetch>();
const api = () => createApi({ baseUrl: 'http://api.test:3001/', fetch: fetchMock });

beforeEach(() => {
  fetchMock.mockReset();
});

function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url: String(url), init: init as RequestInit };
}

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return e as ApiError;
  }
  throw new Error('expected rejection');
}

describe('createApi requests', () => {
  it('GETs each endpoint at the right URL with no body and strips the trailing slash from baseUrl', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, []));
    const a = api();
    await a.listRepos();
    expect(lastCall().url).toBe('http://api.test:3001/repos');
    await a.listAgents();
    expect(lastCall().url).toBe('http://api.test:3001/agents');
    await a.listRuns('p1');
    expect(lastCall().url).toBe('http://api.test:3001/pulls/p1/runs');
    await a.listReviews('p1');
    expect(lastCall().url).toBe('http://api.test:3001/pulls/p1/reviews');
    await a.listConventions('r1');
    expect(lastCall().url).toBe('http://api.test:3001/repos/r1/conventions');
    await a.syncPulls('r1');
    expect(lastCall().url).toBe('http://api.test:3001/repos/r1/pulls');
    expect(lastCall().init.method).toBe('GET');
    expect(lastCall().init.body).toBeUndefined();
  });

  it('getPullByNumber hits the DB-only endpoint', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, pr({ number: 7 })));
    const got = await api().getPullByNumber('r1', 7);
    expect(lastCall().url).toBe('http://api.test:3001/repos/r1/pulls/7');
    expect(got.number).toBe(7);
  });

  it('startReview POSTs {agentId} as JSON to /pulls/:id/review', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { pr_id: 'p1', runs: [], reviews: [] }));
    await api().startReview('p1', 'agent-9');
    const { url, init } = lastCall();
    expect(url).toBe('http://api.test:3001/pulls/p1/review');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ agentId: 'agent-9' });
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('URL-encodes path ids', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, []));
    await api().listRuns('a/b c?d');
    expect(lastCall().url).toBe('http://api.test:3001/pulls/a%2Fb%20c%3Fd/runs');
  });

  it('returns parsed, typed data', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [repo()]));
    expect((await api().listRepos())[0]!.full_name).toBe('acme/api');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [agent()]));
    expect((await api().listAgents())[0]!.name).toBe('General');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [run()]));
    expect((await api().listRuns('p'))[0]!.run_id).toBe('run-1');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [review()]));
    expect((await api().listReviews('p'))[0]!.id).toBe('rev-1');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [convention()]));
    expect((await api().listConventions('r'))[0]!.rule).toBe('Use named exports');
  });
});

describe('createApi error classification', () => {
  it('maps a response that fails the Zod schema to bad_response', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [{ id: 1 }]));
    const e = await failure(api().listRepos());
    expect(e.kind).toBe('bad_response');
  });

  it('maps a non-JSON 200 body to bad_response', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    expect((await failure(api().listRepos())).kind).toBe('bad_response');
  });

  it('maps a network failure (ECONNREFUSED) to unreachable with the dev.sh hint', async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    const e = await failure(api().listRepos());
    expect(e.kind).toBe('unreachable');
    expect(e.message).toBe(
      'DevDigest API is not reachable at http://api.test:3001. Start it with ./scripts/dev.sh, then retry.',
    );
  });

  it('maps a timeout abort to unreachable', async () => {
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_res, rej) => {
          (init!.signal as AbortSignal).addEventListener('abort', () => rej((init!.signal as AbortSignal).reason));
        }),
    );
    const slow = createApi({ baseUrl: 'http://api.test:3001', fetch: fetchMock, timeoutMs: 20 });
    const e = await failure(slow.listRepos());
    expect(e.kind).toBe('unreachable');
    expect(e.message).toContain('./scripts/dev.sh');
  });

  it.each([
    [404, 'not_found'],
    [429, 'rate_limited'],
    [400, 'validation'],
    [422, 'validation'],
    [500, 'server'],
    [503, 'server'],
  ] as const)('maps HTTP %i to %s and surfaces the envelope message and code', async (status, kind) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(status, { error: { code: 'some_code', message: 'Server says no' } }));
    const e = await failure(api().listRepos());
    expect(e.kind).toBe(kind);
    expect(e.message).toBe('Server says no');
    expect(e.code).toBe('some_code');
    expect(e.status).toBe(status);
  });

  it('falls back to a generic message when the error body is not the envelope', async () => {
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }));
    const e = await failure(api().listRepos());
    expect(e.kind).toBe('server');
    expect(e.message).toContain('500');
  });

  it('maps 403 forbidden_host to validation with an API_ALLOWED_HOSTS hint', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(403, { error: { code: 'forbidden_host', message: 'Host not allowed' } }),
    );
    const e = await failure(api().listRepos());
    expect(e.kind).toBe('validation');
    expect(e.message).toContain('Host not allowed');
    expect(e.message).toContain('API_ALLOWED_HOSTS');
  });
});
