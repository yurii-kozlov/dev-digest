/** Public facade of the intent module: the only file other modules may import. */
import { randomUUID } from 'node:crypto';
import { IntentClassification, type PrIntent } from '@devdigest/shared';
import type { IntentContext } from '@devdigest/reviewer-core';
import type { Container } from '../../platform/container.js';
import { renderPrompt } from '../../platform/prompts.js';
import { resolveFeatureModel } from '../settings/index.js';
import { MAX_SOURCE_CHARS } from './domain/intent.js';
import { IntentService } from './application/intent.service.js';
import type { IntentClassifierLlm, IntentSourceFetcher } from './application/ports.js';

export { IntentService } from './application/intent.service.js';
export { extractLinkRefs, type LinkRef } from './domain/links.js';

/** Build the intent use cases from the composition root. */
export function createIntentService(container: Container): IntentService {
  return new IntentService({
    store: container.intentRepo,
    fetcher: githubFetcher(container),
    llm: featureModelLlm(container),
    tokens: container.tokenizer,
    promptLogMode: container.config.promptLog.mode,
    newId: () => randomUUID(),
    now: () => new Date(),
  });
}

/** The PR intent in the shape the reviewer prompt takes. */
export function toIntentContext(intent: PrIntent): IntentContext {
  return {
    summary: intent.summary,
    in_scope: intent.in_scope,
    out_of_scope: intent.out_of_scope,
    risk_areas: intent.risk_areas,
    confidence: intent.confidence,
    stale: intent.stale,
  };
}

/** GitHub reads through the authenticated port; a missing token surfaces as a fetch failure. */
function githubFetcher(container: Container): IntentSourceFetcher {
  return {
    async fetchIssue({ repo, number }) {
      const github = await container.github();
      const issue = await github.getIssue(repo, number);
      return { title: issue.title, body: (issue.body ?? '').slice(0, MAX_SOURCE_CHARS) };
    },
    async fetchFile({ repo, ref, path }) {
      const github = await container.github();
      return (await github.getFileContent(repo, path, ref)).slice(0, MAX_SOURCE_CHARS);
    },
  };
}

/** One cheap structured call of the workspace's `review_intent` feature model (Settings). */
function featureModelLlm(container: Container): IntentClassifierLlm {
  return {
    async describeModel(workspaceId) {
      const choice = await resolveFeatureModel(container, workspaceId, 'review_intent');
      return `${choice.provider}/${choice.model}`;
    },
    async classify(workspaceId, req) {
      const choice = await resolveFeatureModel(container, workspaceId, 'review_intent');
      const provider = await container.llm(choice.provider);
      const system = await renderPrompt('intent.system.md', {});
      const result = await provider.completeStructured<IntentClassification>({
        model: choice.model,
        schema: IntentClassification,
        schemaName: 'IntentClassification',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: req.userMessage },
        ],
        maxRetries: 1,
        sessionId: `intent:${req.prId}`,
      });
      return {
        data: result.data,
        provider: choice.provider,
        model: result.model,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        costUsd: result.costUsd,
        systemPrompt: system,
      };
    },
  };
}
