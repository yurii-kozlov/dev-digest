/** Public facade of the brief module: the only file other modules may import. */
import { randomUUID } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import { createBlastService } from '../blast/index.js';
import { createIntentService, extractLinkRefs } from '../intent/index.js';
import { resolveAttachedDocs } from '../project-context/index.js';
import { createPullSyncService } from '../pulls/index.js';
import { loadAgentSkillBlocks } from '../skills/index.js';
import { classifyFile } from '../smart-diff/index.js';
import { BriefService, type BriefLimits } from './application/brief.service.js';
import type { BriefFactReader, BriefPulls } from './application/ports.js';
import { createBriefLlm } from './infrastructure/brief-llm.js';

export { BriefService, type BriefLimits } from './application/brief.service.js';

/**
 * Build the brief use cases from the composition root. One instance per app, so
 * running generations are shared. `limits` lets tests shorten the deadlines.
 */
export function createBriefService(
  container: Container,
  limits?: Partial<BriefLimits>,
): BriefService {
  return new BriefService({
    store: container.briefRepo,
    pulls: pullReader(container),
    facts: factReader(container),
    llm: createBriefLlm(container),
    tokens: container.tokenizer,
    promptLogMode: container.config.promptLog.mode,
    newId: () => randomUUID(),
    now: () => new Date(),
    limits,
  });
}

function pullReader(container: Container): BriefPulls {
  const sync = createPullSyncService(container);
  return {
    async findPull(workspaceId, prId) {
      const found = await sync.findPull(workspaceId, prId);
      if (!found) return undefined;
      const { id, owner, name } = found.repo;
      return { repoId: id, headSha: found.headSha, repo: { owner, name } };
    },
    refreshDetail: (workspaceId, prId, log) => sync.refreshDetail(workspaceId, prId, log),
    storedDetail: (workspaceId, prId) => sync.storedDetail(workspaceId, prId),
  };
}

function factReader(container: Container): BriefFactReader {
  const intents = createIntentService(container);
  const blast = createBlastService(container);
  return {
    intent: (workspaceId, prId) => intents.get(workspaceId, prId),
    blast: (workspaceId, prId) => blast.get(workspaceId, prId),
    async attachedDocs(workspaceId, repoId) {
      const enabled = await container.agentsRepo.listEnabled(workspaceId);
      const agents = await Promise.all(
        enabled.map(async ({ id, name }) => ({
          id,
          name,
          skills: await loadAgentSkillBlocks(container, id),
        })),
      );
      return resolveAttachedDocs(container, { workspaceId, repoId, agents });
    },
    async issue(repo, number) {
      const github = await container.github();
      return github.getIssue(repo, number);
    },
    // Uncapped: the first own-repo issue may come after many other links (AC-9).
    issueLinks: (body) => extractLinkRefs(body, Number.POSITIVE_INFINITY),
    roleOf: classifyFile,
  };
}
