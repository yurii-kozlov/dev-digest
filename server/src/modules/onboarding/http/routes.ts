import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { OnboardingState } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { createOnboardingService } from '../index.js';

/**
 * Onboarding tour (M5).
 *   GET  /repos/:id/onboarding           → OnboardingState
 *   POST /repos/:id/onboarding/generate  → 202 OnboardingState
 */
export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = createOnboardingService(container, {
    record: (record) => app.log.info(record, 'onboarding generation finished'),
  });

  app.get(
    '/repos/:id/onboarding',
    { schema: { params: IdParams, response: { 200: OnboardingState } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getState(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/onboarding/generate',
    { schema: { params: IdParams, response: { 202: OnboardingState } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const state = await service.requestGeneration(workspaceId, req.params.id);
      reply.status(202);
      return state;
    },
  );
}
