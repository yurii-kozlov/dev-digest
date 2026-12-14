import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';

/**
 * No-DB route smoke tests via app.inject(). `/health` and the validation/error
 * envelope don't touch the database (postgres-js connects lazily), so these run
 * without Docker. DB-backed routes are covered in integration.test.ts.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('routes (no DB)', () => {
  it('GET /health → ok', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('POST /settings/test-connection (github) returns structured ConnTestResult', async () => {
    const app = await buildApp({
      config,
      overrides: { github: new MockGitHubClient({ login: 'octocat' }) },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'github' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.provider).toBe('github');
    expect(body.ok).toBe(true);
    expect(body.message).toContain('octocat');
    await app.close();
  });

  it('POST /settings/test-connection (openai) uses injected LLM listModels', async () => {
    const app = await buildApp({
      config,
      overrides: {
        llm: { openai: new MockLLMProvider('openai', { models: [{ id: 'gpt-4.1', provider: 'openai' }] }) },
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'openai' },
    });
    expect(res.json().ok).toBe(true);
    await app.close();
  });

  it('returns 422 structured error on invalid body', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'not-a-provider' },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
    await app.close();
  });

  it('5xx errors return a generic message and never leak internals', async () => {
    const app = await buildApp({ config });
    app.get('/__boom', async () => {
      throw new Error('relation "secret_table" does not exist at /srv/app/db.ts');
    });
    const res = await app.inject({ method: 'GET', url: '/__boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: { code: 'internal_error', message: 'Internal error' } });
    await app.close();
  });

  it('unwrapped GitHub HTTP errors keep their (public) message for the UI', async () => {
    const app = await buildApp({ config });
    app.get('/__gh', async () => {
      const err = Object.assign(new Error('Not Found - https://docs.github.com/rest/pulls'), {
        name: 'HttpError',
        status: 404,
      });
      throw err;
    });
    const res = await app.inject({ method: 'GET', url: '/__gh' });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.message).toBe('Not Found - https://docs.github.com/rest/pulls');
    await app.close();
  });

  it('4xx errors raised by Fastify keep their message (malformed JSON body)', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      headers: { 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).not.toBe('Internal error');
    await app.close();
  });

  it('GET /pulls/:id/smart-diff with a non-uuid id → 4xx validation error', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/smart-diff' });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    await app.close();
  });

  it('GET /pulls/:id/blast with a non-uuid id → 422 validation error', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/blast' });
    // 422 (validation), not 404: proves the route is registered and validates its params.
    expect(res.statusCode).toBe(422);
    await app.close();
  });

  it('GET /pulls/:id/history with a non-uuid id → 422 validation error', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/history' });
    expect(res.statusCode).toBe(422);
    await app.close();
  });

  it.each(['0', '-1', 'abc', '1.5'])('GET /repos/:id/pulls/%s → 4xx validation error', async (num) => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'GET',
      url: `/repos/00000000-0000-0000-0000-000000000001/pulls/${num}`,
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(res.json().error.code).toBe('validation_error');
    await app.close();
  });

  it('GET /repos/:id/pulls/:number with a non-uuid repo id → 4xx validation error', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/repos/not-a-uuid/pulls/1' });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(res.json().error.code).toBe('validation_error');
    await app.close();
  });
});
