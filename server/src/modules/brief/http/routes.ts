import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { PrBriefRecord, PrBriefResponse } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { createBriefService } from '../index.js';

/**
 * PR Brief.
 *   GET  /pulls/:id/brief → { brief: PrBriefRecord | null } (with `stale`), no model call
 *   POST /pulls/:id/brief → PrBriefRecord, generated now; answers when it has finished
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = createBriefService(container);

  app.get(
    '/pulls/:id/brief',
    { schema: { params: IdParams, response: { 200: PrBriefResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return { brief: await service.get(workspaceId, req.params.id) };
    },
  );

  app.post(
    '/pulls/:id/brief',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: { params: IdParams, body: z.object({}).nullish(), response: { 200: PrBriefRecord } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.generate(workspaceId, req.params.id, req.log);
    },
  );
}
