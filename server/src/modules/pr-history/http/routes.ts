import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrHistoryResponse } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { createPrHistoryService } from '../index.js';

/** GET /pulls/:id/history → merged PRs that touched the same files (from GitHub). */
export default async function prHistoryRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = createPrHistoryService(container);

  app.get(
    '/pulls/:id/history',
    { schema: { params: IdParams, response: { 200: PrHistoryResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      const result = await service.get(workspaceId, req.params.id);
      req.log.info(
        { prId: req.params.id, prs: result.history.length, githubConnected: result.github_connected },
        'prior PRs served from GitHub',
      );
      return result;
    },
  );
}
