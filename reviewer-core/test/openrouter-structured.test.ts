import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { OpenRouterProvider, StructuredOutputError, isStructuredOutputError } from '../src/index.js';

// The SDK is the network boundary: only `chat.completions.create` is stubbed.
const create = vi.hoisted(() => vi.fn());
vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create } };
  },
}));

const Answer = z.object({ title: z.string() });
const VALID = '{"title":"ok"}';
const INVALID = '{"wrong":"MODEL-SECRET-TEXT"}';

function reply(content: string, usage: { prompt_tokens: number; completion_tokens: number; cost?: number }) {
  return { choices: [{ message: { content } }], usage };
}

function request(extra: { signal?: AbortSignal } = {}) {
  return {
    model: 'vendor/model-x',
    schema: Answer,
    schemaName: 'Answer',
    messages: [{ role: 'user' as const, content: 'write it' }],
    maxRetries: 1,
    ...extra,
  };
}

/** Resolves to whatever the call rejected with; fails the test if it resolved. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => expect.fail('expected the call to reject'),
    (err: unknown) => err,
  );
}

beforeEach(() => {
  create.mockReset();
});

describe('OpenRouterProvider.completeStructured: invalid output', () => {
  it('SPEC-06 AC-11: output still invalid after one repair gives the typed invalid-output error with model, total tokens and total cost', async () => {
    create
      .mockResolvedValueOnce(reply(INVALID, { prompt_tokens: 100, completion_tokens: 20, cost: 0.25 }))
      .mockResolvedValueOnce(reply('not json at all', { prompt_tokens: 140, completion_tokens: 30, cost: 0.5 }));

    const err = await rejectionOf(new OpenRouterProvider('key').completeStructured(request()));

    expect(create).toHaveBeenCalledTimes(2);
    expect(isStructuredOutputError(err)).toBe(true);
    expect(err).toBeInstanceOf(StructuredOutputError);
    expect(err).toMatchObject({ model: 'vendor/model-x', tokensIn: 240, tokensOut: 50, costUsd: 0.75 });
  });

  it('SPEC-06 NFR-10: the error cost comes from the injected estimator when the API reports none', async () => {
    create.mockResolvedValue(reply(INVALID, { prompt_tokens: 100, completion_tokens: 20 }));
    const provider = new OpenRouterProvider('key', {
      estimateCost: (_model, tokensIn, tokensOut) => tokensIn + tokensOut,
    });

    const err = await rejectionOf(provider.completeStructured(request()));

    expect(err).toMatchObject({ costUsd: 240 });
  });

  it('SPEC-06 NFR-10: the error cost is null when neither the API nor an estimator gives one', async () => {
    create.mockResolvedValue(reply(INVALID, { prompt_tokens: 100, completion_tokens: 20 }));

    const err = await rejectionOf(new OpenRouterProvider('key').completeStructured(request()));

    expect(err).toMatchObject({ costUsd: null });
  });

  it('SPEC-06 NFR-10: the invalid-output error carries no model output', async () => {
    create.mockResolvedValue(reply(INVALID, { prompt_tokens: 1, completion_tokens: 1 }));

    const err = (await rejectionOf(new OpenRouterProvider('key').completeStructured(request()))) as Error;

    expect(`${err.message} ${JSON.stringify(err)}`).not.toContain('MODEL-SECRET-TEXT');
  });

  it('SPEC-06 AC-11: a failed model call is not reported as invalid output', async () => {
    create.mockRejectedValue(new Error('503 upstream'));

    const err = await rejectionOf(new OpenRouterProvider('key').completeStructured(request()));

    expect(err).toMatchObject({ message: '503 upstream' });
    expect(isStructuredOutputError(err)).toBe(false);
  });

  it('SPEC-06 AC-11: a response without choices is not reported as invalid output', async () => {
    create.mockResolvedValue({ error: { message: 'free tier limit' } });

    const err = await rejectionOf(new OpenRouterProvider('key').completeStructured(request()));

    expect((err as Error).message).toContain('free tier limit');
    expect(isStructuredOutputError(err)).toBe(false);
  });
});

describe('isStructuredOutputError', () => {
  it('SPEC-06 AC-11: recognises a marked error of another class and rejects unmarked errors and non-errors', () => {
    const otherProviderError = Object.assign(new Error('bad output'), { isStructuredOutput: true });

    expect(isStructuredOutputError(otherProviderError)).toBe(true);
    expect(isStructuredOutputError(new Error('failed schema validation'))).toBe(false);
    expect(isStructuredOutputError(Object.assign(new Error('x'), { isStructuredOutput: 'yes' }))).toBe(false);
    expect(isStructuredOutputError({ isStructuredOutput: true, message: 'x' })).toBe(false);
    expect(isStructuredOutputError(null)).toBe(false);
    expect(isStructuredOutputError(undefined)).toBe(false);
  });
});

describe('OpenRouterProvider.completeStructured: repair and abort', () => {
  it('SPEC-06 NFR-2: one repair request can turn invalid output into a result, without a signal', async () => {
    create
      .mockResolvedValueOnce(reply(INVALID, { prompt_tokens: 100, completion_tokens: 20 }))
      .mockResolvedValueOnce(reply(VALID, { prompt_tokens: 140, completion_tokens: 10 }));

    const result = await new OpenRouterProvider('key').completeStructured(request());

    expect(result).toMatchObject({ data: { title: 'ok' }, attempts: 2, tokensIn: 240, tokensOut: 30 });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('SPEC-06 NFR-2: an already aborted signal makes no model request', async () => {
    create.mockResolvedValue(reply(VALID, { prompt_tokens: 1, completion_tokens: 1 }));
    const reason = new Error('generation time limit');

    const err = await rejectionOf(
      new OpenRouterProvider('key').completeStructured(request({ signal: AbortSignal.abort(reason) })),
    );

    expect(err).toBe(reason);
    expect(create).not.toHaveBeenCalled();
  });

  it('SPEC-06 NFR-2: a signal aborted during the first request stops the repair request', async () => {
    const controller = new AbortController();
    const reason = new Error('generation time limit');
    create.mockImplementation(async () => {
      controller.abort(reason);
      return reply(INVALID, { prompt_tokens: 1, completion_tokens: 1 });
    });

    const err = await rejectionOf(
      new OpenRouterProvider('key').completeStructured(request({ signal: controller.signal })),
    );

    expect(err).toBe(reason);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('SPEC-06 NFR-2: the signal reaches both the first request and the repair request, so an in-flight call can be cancelled', async () => {
    const controller = new AbortController();
    create
      .mockResolvedValueOnce(reply(INVALID, { prompt_tokens: 1, completion_tokens: 1 }))
      .mockResolvedValueOnce(reply(VALID, { prompt_tokens: 1, completion_tokens: 1 }));

    await new OpenRouterProvider('key').completeStructured(request({ signal: controller.signal }));

    const requestOptions = create.mock.calls.map((call) => call[1]);
    expect(requestOptions).toEqual([{ signal: controller.signal }, { signal: controller.signal }]);
    expect(requestOptions.every((o) => o.signal === controller.signal)).toBe(true);
  });
});
