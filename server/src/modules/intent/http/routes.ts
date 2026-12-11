import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { PrIntent, PrIntentResponse } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { createIntentService } from '../index.js';

/**
 * PR intent.
 *   GET  /pulls/:id/intent          → { intent: PrIntent | null } (with `stale`)
 *   POST /pulls/:id/intent/classify → PrIntent (derive or re-derive now)
 */
export default async function intentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = createIntentService(container);

  app.get(
    '/pulls/:id/intent',
    { schema: { params: IdParams, response: { 200: PrIntentResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return { intent: await service.get(workspaceId, req.params.id) };
    },
  );

  app.post(
    '/pulls/:id/intent/classify',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: { params: IdParams, body: z.object({}).nullish(), response: { 200: PrIntent } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.classify(workspaceId, req.params.id, req.log);
    },
  );
}
