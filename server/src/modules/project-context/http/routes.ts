import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ContextDocLink,
  ContextDocPathQuery,
  CreateProjectDocBody,
  CreateProjectFolderBody,
  ProjectDocContent,
  ProjectDocList,
  SaveProjectDocBody,
  SetContextDocsBody,
} from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { createCatalogService, createLinksService, registerProjectContextJobs, requestDocIndex } from '../index.js';

/** A 256 KB doc can grow to ~1.5 MB once JSON-escaped; the global 1 MB limit is too small for it. */
const CONTENT_BODY_LIMIT = 2 * 1024 * 1024;

/**
 * Project context catalog (M5).
 *   GET  /repos/:id/context-docs                → ProjectDocList
 *   GET  /repos/:id/context-docs/content?path=  → ProjectDocContent
 *   PUT  /repos/:id/context-docs/content        → ProjectDocContent (compare-and-swap on version)
 *   POST /repos/:id/context-docs                → 201 ProjectDocContent
 *   POST /repos/:id/context-folders             → 201 { path }
 *   GET|PUT /agents/:id/context-docs            → ContextDocLink[] (ordered)
 *   GET|PUT /skills/:id/context-docs            → ContextDocLink[] (ordered)
 *   POST /repos/:id/context-docs/refresh        → 202 ProjectDocList (single-flight; `index` is the post-refresh status)
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const catalog = createCatalogService(container);
  const links = createLinksService(container);
  const indexer = await registerProjectContextJobs(container, app.log);

  app.get(
    '/repos/:id/context-docs',
    { schema: { params: IdParams, response: { 200: ProjectDocList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return catalog.list(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/context-docs/content',
    {
      schema: { params: IdParams, querystring: ContextDocPathQuery, response: { 200: ProjectDocContent } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return catalog.content(workspaceId, req.params.id, req.query.path);
    },
  );

  app.put(
    '/repos/:id/context-docs/content',
    {
      bodyLimit: CONTENT_BODY_LIMIT,
      schema: { params: IdParams, body: SaveProjectDocBody, response: { 200: ProjectDocContent } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return catalog.save(workspaceId, req.params.id, req.body, req.log);
    },
  );

  app.post(
    '/repos/:id/context-docs',
    {
      bodyLimit: CONTENT_BODY_LIMIT,
      schema: { params: IdParams, body: CreateProjectDocBody, response: { 201: ProjectDocContent } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const doc = await catalog.create(workspaceId, req.params.id, req.body, req.log);
      reply.status(201);
      return doc;
    },
  );

  app.post(
    '/repos/:id/context-folders',
    {
      schema: {
        params: IdParams,
        body: CreateProjectFolderBody,
        response: { 201: z.object({ path: z.string() }) },
      },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const folder = await catalog.createFolder(workspaceId, req.params.id, req.body.path, req.log);
      reply.status(201);
      return folder;
    },
  );

  app.post(
    '/repos/:id/context-docs/refresh',
    { schema: { params: IdParams, response: { 202: ProjectDocList } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const status = await indexer.refresh(workspaceId, req.params.id, (payload) =>
        requestDocIndex(container, payload),
      );
      reply.status(202);
      const list = await catalog.list(workspaceId, req.params.id);
      return { ...list, index: status };
    },
  );

  const LinkList = z.array(ContextDocLink);

  app.get(
    '/agents/:id/context-docs',
    { schema: { params: IdParams, response: { 200: LinkList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return links.agentDocs(workspaceId, req.params.id);
    },
  );

  app.put(
    '/agents/:id/context-docs',
    { schema: { params: IdParams, body: SetContextDocsBody, response: { 200: LinkList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return links.setAgentDocs(workspaceId, req.params.id, req.body.paths);
    },
  );

  app.get(
    '/skills/:id/context-docs',
    { schema: { params: IdParams, response: { 200: LinkList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return links.skillDocs(workspaceId, req.params.id);
    },
  );

  app.put(
    '/skills/:id/context-docs',
    { schema: { params: IdParams, body: SetContextDocsBody, response: { 200: LinkList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return links.setSkillDocs(workspaceId, req.params.id, req.body.paths);
    },
  );
}
