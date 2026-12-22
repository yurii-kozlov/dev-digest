/** The brief's model gateway: one structured call of the "Risk Brief" feature model (Settings). */
import { z } from 'zod';
import { toJsonSchema } from '@devdigest/reviewer-core';
import { RiskSeverity } from '@devdigest/shared';
import type { Container } from '../../../platform/container.js';
import { renderPrompt } from '../../../platform/prompts.js';
import { resolveFeatureModel } from '../../settings/index.js';
import type { BriefLlm } from '../application/ports.js';
import type { BriefAnswer } from '../domain/grounding.js';
import { MAX_OUTPUT_TOKENS, MAX_REPAIR_CHARS } from '../domain/limits.js';

const SCHEMA_NAME = 'PrBriefAnswer';

// Strict JSON mode: every field required. No length or count limits: the domain
// shortens after grounding, so a long answer is not rejected (NFR-7).
const Answer: z.ZodType<BriefAnswer> = z.object({
  summary: z.string(),
  risks: z.array(
    z.object({
      kind: z.string(),
      title: z.string(),
      explanation: z.string(),
      severity: RiskSeverity,
      file_refs: z.array(z.string()),
    }),
  ),
  review_focus: z.array(z.object({ file: z.string(), line: z.number().int(), reason: z.string() })),
});

export function createBriefLlm(container: Container): BriefLlm {
  return {
    async prepare(workspaceId) {
      const choice = await resolveFeatureModel(container, workspaceId, 'risk_brief');
      const provider = await container.llm(choice.provider);
      const system = await renderPrompt('brief.system.md', {});
      return {
        provider: choice.provider,
        model: choice.model,
        instructions: system,
        schemaText: JSON.stringify(toJsonSchema(Answer, SCHEMA_NAME).schema),
        async write({ prId, userMessage, signal, timeoutMs }) {
          const result = await provider.completeStructured<BriefAnswer>({
            model: choice.model,
            schema: Answer,
            schemaName: SCHEMA_NAME,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: userMessage },
            ],
            maxRetries: 1,
            maxTokens: MAX_OUTPUT_TOKENS,
            maxRepairChars: MAX_REPAIR_CHARS,
            timeoutMs,
            signal,
            sessionId: `brief:${prId}`,
          });
          return {
            data: result.data,
            model: result.model,
            tokensIn: result.tokensIn,
            tokensOut: result.tokensOut,
            costUsd: result.costUsd,
            attempts: result.attempts,
          };
        },
      };
    },
  };
}
