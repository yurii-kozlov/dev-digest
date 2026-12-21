/**
 * Structured output of the server's providers: typed "invalid output", abort and
 * the Anthropic repair (SPEC-06 AC-11, NFR-2). The SDK client is replaced.
 */
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { isStructuredOutputError } from '@devdigest/reviewer-core';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AppError, ExternalServiceError } from '../src/platform/errors.js';
import type { StructuredRequest } from '@devdigest/shared';

type Body = { messages: Array<{ role: string; content: unknown }> };
type Create = (body: Body, options?: { signal?: AbortSignal }) => Promise<unknown>;

/** Records each SDK call (with its messages as they were then) and answers from `reply`. */
function sdk(reply: (n: number) => unknown) {
  const calls: Array<{ body: Body; options?: { signal?: AbortSignal } }> = [];
  const create: Create = async (body, options) => {
    calls.push({ body: { messages: [...body.messages] }, options });
    return reply(calls.length);
  };
  return { calls, create };
}

function openai(create: Create): OpenAIProvider {
  const provider = new OpenAIProvider('test-key');
  (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return provider;
}

function anthropic(create: Create): AnthropicProvider {
  const provider = new AnthropicProvider('test-key');
  (provider as unknown as { client: unknown }).client = { messages: { create } };
  return provider;
}

const request = (over: Partial<StructuredRequest<{ ok: boolean }>> = {}) => ({
  model: 'm',
  schema: z.object({ ok: z.boolean() }),
  schemaName: 'Answer',
  messages: [{ role: 'user' as const, content: 'go' }],
  maxRetries: 1,
  ...over,
});

const chatReply = (content: string) => ({
  choices: [{ message: { content } }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
});
const toolReply = (content: unknown[]) => ({
  content,
  usage: { input_tokens: 10, output_tokens: 5 },
});
const toolUse = (id: string, input: unknown) => ({ type: 'tool_use', id, name: 'Answer', input });

const providers = [
  {
    name: 'OpenAI',
    build: openai,
    invalid: () => chatReply('{"nope":1}'),
  },
  {
    name: 'Anthropic',
    build: anthropic,
    invalid: () => toolReply([toolUse('t1', { nope: 1 })]),
  },
];

describe.each(providers)('$name structured output', ({ build, invalid }) => {
  it('SPEC-06 AC-11: output that stays invalid is a typed error with the usual code and status', async () => {
    const stub = sdk(invalid);
    const err = await build(stub.create)
      .completeStructured(request())
      .catch((e: unknown) => e);

    expect(stub.calls).toHaveLength(2);
    expect(isStructuredOutputError(err)).toBe(true);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect((err as AppError).code).toBe('external_service_error');
    expect((err as AppError).statusCode).toBe(502);
    expect(err).toMatchObject({ model: 'm', tokensIn: 20, tokensOut: 10 });
    expect((err as Error).message).not.toContain('nope');
  });

  it('SPEC-06 NFR-2: passes the signal to the SDK and makes no repair request after an abort', async () => {
    const abort = new AbortController();
    const stub = sdk(() => {
      abort.abort(new Error('time is up'));
      return invalid();
    });

    await expect(
      build(stub.create).completeStructured(request({ signal: abort.signal })),
    ).rejects.toThrow('time is up');
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]!.options?.signal).toBe(abort.signal);
  });
});

describe('Anthropic repair request', () => {
  async function repairMessages(first: unknown[]) {
    const stub = sdk((n) =>
      n === 1 ? toolReply(first) : toolReply([toolUse('t9', { ok: true })]),
    );
    const result = await anthropic(stub.create).completeStructured(request());
    expect(result.data).toEqual({ ok: true });
    return stub.calls[1]!.body.messages.slice(1);
  }

  it('SPEC-06 NFR-2: answers every tool_use block with its own error tool_result', async () => {
    const content = [toolUse('t1', { nope: 1 }), toolUse('t2', { nope: 2 })];
    const [assistant, user] = await repairMessages(content);

    expect(assistant).toEqual({ role: 'assistant', content });
    expect(user!.role).toBe('user');
    expect(user!.content).toEqual([
      { type: 'tool_result', tool_use_id: 't1', is_error: true, content: expect.any(String) },
      { type: 'tool_result', tool_use_id: 't2', is_error: true, content: expect.any(String) },
    ]);
  });

  it('SPEC-06 NFR-2: without a tool_use block the repair is plain text and no assistant turn is empty', async () => {
    const added = await repairMessages([]);
    expect(added).toEqual([{ role: 'user', content: expect.any(String) }]);
  });
});
