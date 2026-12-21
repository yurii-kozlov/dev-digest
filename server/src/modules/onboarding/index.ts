/** Public facade of the onboarding module: the only file other modules may import. */
import { randomUUID } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import { GenerationRegistry } from './application/generation-registry.js';
import { OnboardingService } from './application/onboarding.service.js';
import type { GenerationJob, GenerationLog } from './application/ports.js';
import { createTourLlm } from './infrastructure/tour-llm.js';

export { OnboardingService } from './application/onboarding.service.js';

const JOB_KIND = 'onboarding_generate';

/**
 * Build the onboarding use cases from the composition root and register their
 * job handler. Call once per app: the service holds which repos are generating.
 */
export function createOnboardingService(container: Container, log: GenerationLog): OnboardingService {
  const service = new OnboardingService({
    store: container.onboardingRepo,
    facts: container.repoIntel,
    llm: createTourLlm(container),
    registry: new GenerationRegistry(Date.now, randomUUID),
    scheduler: {
      async schedule(job) {
        await container.onboardingJobs.enqueue(job.workspaceId, JOB_KIND, job);
      },
    },
    log,
    now: Date.now,
  });
  container.onboardingJobs.register(JOB_KIND, (payload) =>
    service.runGeneration(payload as GenerationJob),
  );
  return service;
}
