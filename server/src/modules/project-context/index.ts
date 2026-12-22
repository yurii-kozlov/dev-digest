/** Public facade of the project-context module: the only file other modules may import. */
import { createHash } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import { CatalogService } from './application/catalog.service.js';
import { LinksService } from './application/links.service.js';
import {
  RunContextService,
  type AttachedDoc,
  type AttachedDocsAgent,
  type RunProjectContext,
} from './application/run-context.service.js';
import { DocIndexer, type IndexJobPayload, type IndexLog } from './application/indexer.js';
import { ConfigError } from '../../platform/errors.js';
import { INDEX_JOB_KIND } from './domain/constants.js';

export { CatalogService } from './application/catalog.service.js';

/** Build the catalog use cases from the composition root. */
export function createCatalogService(container: Container): CatalogService {
  const store = container.projectContextRepo;
  return new CatalogService({
    repos: store,
    studio: store,
    links: store,
    index: store,
    files: container.docFiles,
    tokens: container.tokenizer,
    hash: (text) => createHash('sha256').update(text, 'utf8').digest('hex'),
    isDocPath: container.config.projectContext.isDocPath,
    globs: container.config.projectContext.globs,
    enqueueIndex: (workspaceId, repoId) => enqueueDocIndex(container, workspaceId, repoId),
  });
}

/** Build the attach use cases from the composition root. */
export function createLinksService(container: Container): LinksService {
  return new LinksService({
    links: container.projectContextRepo,
    agents: container.agentsRepo,
    skills: container.skillsRepo,
    isDocPath: container.config.projectContext.isDocPath,
  });
}

/** Build the doc indexer from the composition root. */
export function createDocIndexer(container: Container, log: IndexLog): DocIndexer {
  const store = container.projectContextRepo;
  return new DocIndexer({
    repos: store,
    studio: store,
    index: store,
    files: container.docFiles,
    tokens: container.tokenizer,
    isDocPath: container.config.projectContext.isDocPath,
    embedder: async () => {
      try {
        return await container.embedder();
      } catch (err) {
        // Embeddings disabled: index the chunks without vectors, make 0 calls.
        if (err instanceof ConfigError && !container.config.embeddingsEnabled) return null;
        throw err;
      }
    },
    log,
  });
}

/** Register the index job handler and recover rows left `running` by a restart. */
export async function registerProjectContextJobs(
  container: Container,
  log: IndexLog,
): Promise<DocIndexer> {
  const indexer = createDocIndexer(container, log);
  container.jobs.register(INDEX_JOB_KIND, async (payload) => {
    await indexer.run(payload as IndexJobPayload);
  });
  try {
    const recovered = await container.projectContextRepo.failAllRunning();
    if (recovered > 0) log.info({ recovered }, 'interrupted project doc index runs marked failed');
  } catch {
    // Boot must not depend on the recovery sweep (e.g. DB not reachable yet).
  }
  return indexer;
}

/**
 * Ask for a background re-index of the repo's docs. Best-effort: a missing
 * handler or a transient enqueue failure never fails the caller.
 */
export async function enqueueDocIndex(
  container: Container,
  workspaceId: string,
  repoId: string,
): Promise<void> {
  try {
    await container.jobs.enqueue(workspaceId, INDEX_JOB_KIND, { workspaceId, repoId } satisfies IndexJobPayload);
  } catch {
    // Indexing is a convenience; listing, reading and saving keep working.
  }
}

/** Enqueue an index job with an explicit payload; throws when it cannot be scheduled. */
export async function requestDocIndex(container: Container, payload: IndexJobPayload): Promise<void> {
  await container.jobs.enqueue(payload.workspaceId, INDEX_JOB_KIND, payload);
}

export type {
  AttachedDoc,
  AttachedDocsAgent,
  RunProjectContext,
} from './application/run-context.service.js';

function createRunContextService(container: Container): RunContextService {
  const store = container.projectContextRepo;
  return new RunContextService({
    repos: store,
    studio: store,
    links: store,
    files: container.docFiles,
    tokens: container.tokenizer,
    isDocPath: container.config.projectContext.isDocPath,
  });
}

/**
 * Resolve the project docs a run injects (default-branch working copy plus
 * studio overlay). Never throws: a failure yields an empty context.
 */
export async function resolveRunProjectContext(
  container: Container,
  input: {
    workspaceId: string;
    repoId: string;
    agentId: string;
    skills: readonly { id: string; name: string }[];
  },
): Promise<RunProjectContext> {
  const service = createRunContextService(container);
  try {
    return await service.resolve(input.workspaceId, input.repoId, input.agentId, input.skills);
  } catch {
    return { docs: [], detail: [], specsRead: [], tokens: 0, logLine: '' };
  }
}

/**
 * The documents attached to any of the given agents (default-branch working copy
 * plus studio overlay), each path once. A document read failure is a per-doc
 * status; a failed link lookup throws.
 */
export function resolveAttachedDocs(
  container: Container,
  input: { workspaceId: string; repoId: string; agents: readonly AttachedDocsAgent[] },
): Promise<AttachedDoc[]> {
  return createRunContextService(container).resolveAttached(input.workspaceId, input.repoId, input.agents);
}
