/**
 * The tour's model gateway: one structured call of the workspace's "Onboarding
 * Tour" feature model (Settings), with a hard end. Errors become a failure
 * reason; provider messages and raw output are neither returned nor logged.
 */
import { z } from 'zod';
import { isStructuredOutputError, toJsonSchema } from '@devdigest/reviewer-core';
import type { Container } from '../../../platform/container.js';
import { ConfigError } from '../../../platform/errors.js';
import { renderPrompt } from '../../../platform/prompts.js';
import { TimeoutError } from '../../../platform/resilience.js';
import { resolveFeatureModel } from '../../settings/index.js';
import type { TourLlm, TourLlmFailure, TourLlmResult, TourLlmUsage } from '../application/ports.js';
import type { ModelAnswer } from '../domain/merge.js';
import { buildTourPrompt } from '../domain/prompt.js';

const SCHEMA_NAME = 'OnboardingTourTexts';
/** Messages plus response schema; a repair repeats the answer and stays under 16,000. */
const MAX_INPUT_TOKENS = 11_000;
const MAX_OUTPUT_TOKENS = 4000;

// Strict JSON mode: arrays instead of records, nullable instead of optional. A
// function per use, so the JSON Schema holds no `$ref` between sections.
const notes = () => z.array(z.object({ ref: z.string(), text: z.string() }));
const section = () => z.object({ body: z.string(), notes: notes() });

export const TourAnswer: z.ZodType<ModelAnswer> = z.object({
  architecture: z.object({
    body: z.string(),
    links: notes(),
    diagram: z
      .object({
        nodes: z.array(z.object({ id: z.string(), label: z.string() })),
        edges: z.array(
          z.object({ from: z.string(), to: z.string(), label: z.string().nullable() }),
        ),
      })
      .nullable(),
  }),
  critical_paths: section(),
  run_locally: section(),
  reading_path: section(),
  first_tasks: section(),
});

export function createTourLlm(container: Container): TourLlm {
  return {
    async write(workspaceId, facts, timeoutMs): Promise<TourLlmResult> {
      const usage: TourLlmUsage = { model: null, tokensIn: null, tokensOut: null, costUsd: null };
      const failed = (reason: TourLlmFailure): TourLlmResult => ({ ...usage, ok: false, reason });
      const deadline = Date.now() + timeoutMs;
      const abort = new AbortController();
      let timer: NodeJS.Timeout | undefined;

      try {
        const choice = await resolveFeatureModel(container, workspaceId, 'onboarding');
        usage.model = choice.model;
        const provider = await container.llm(choice.provider);
        const system = await renderPrompt('onboarding.system.md', {});
        const count = (text: string) => container.tokenizer.count(text);
        const schema = JSON.stringify(toJsonSchema(TourAnswer, SCHEMA_NAME).schema);
        const user = buildTourPrompt(
          facts,
          MAX_INPUT_TOKENS - count(system) - count(schema),
          count,
        );

        const remaining = deadline - Date.now();
        if (remaining <= 0) return failed('llm_timeout');
        const timedOut = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            const err = new TimeoutError(remaining);
            abort.abort(err);
            reject(err);
          }, remaining);
        });

        const result = await Promise.race([
          provider.completeStructured<ModelAnswer>({
            model: choice.model,
            schema: TourAnswer,
            schemaName: SCHEMA_NAME,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
            maxRetries: 1,
            maxTokens: MAX_OUTPUT_TOKENS,
            timeoutMs: remaining,
            signal: abort.signal,
          }),
          timedOut,
        ]);
        return {
          ok: true,
          answer: result.data,
          model: result.model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
          costUsd: result.costUsd,
        };
      } catch (err) {
        // An aborted request surfaces as the SDK's abort error or our reason.
        if (abort.signal.aborted || err instanceof TimeoutError) return failed('llm_timeout');
        if (err instanceof ConfigError) return failed('llm_not_configured');
        if (isStructuredOutputError(err)) {
          usage.tokensIn = err.tokensIn;
          usage.tokensOut = err.tokensOut;
          usage.costUsd = err.costUsd;
          return failed('llm_invalid_output');
        }
        return failed('llm_failed');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
