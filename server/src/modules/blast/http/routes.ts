import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BlastRadiusResponse } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { createBlastService } from '../index.js';

/** GET /pulls/:id/blast → changed symbols, callers, endpoints and crons from the repo-intel index. */
export default async function blastRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = createBlastService(container);

  app.get(
    '/pulls/:id/blast',
    { schema: { params: IdParams, response: { 200: BlastRadiusResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      const result = await service.get(workspaceId, req.params.id);
      req.log.info(
        {
          prId: req.params.id,
          degraded: result.degraded,
          reason: result.reason,
          symbols: result.changed_symbols.length,
          downstream: result.downstream.length,
        },
        'blast radius served from repo-intel',
      );
      return result;
    },
  );
}
