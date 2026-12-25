/**
 * Project Context HTTP module (L05, SPEC-06). Every route is scoped to the
 * caller's workspace; a repo, agent or skill outside it is a 404.
 *
 *   GET      /repos/:id/context             → Markdown documents at the clone's HEAD
 *   GET      /repos/:id/context/file?path=  → one listed document, read-only
 *   GET/PUT  /agents/:id/context            → the agent's ordered attachments
 *   GET/PUT  /skills/:id/context            → the skill's ordered attachments
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { ContextAttachments, ContextFilePreview, ContextFileQuery, ContextListing, PutContextBody } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ProjectContextService } from './service.js';

export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = new ProjectContextService(container);

  app.get(
    '/repos/:id/context',
    { schema: { params: IdParams, response: { 200: ContextListing } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listing(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/context/file',
    { schema: { params: IdParams, querystring: ContextFileQuery, response: { 200: ContextFilePreview } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.file(workspaceId, req.params.id, req.query.path);
    },
  );

  for (const kind of ['agent', 'skill'] as const) {
    app.get(
      `/${kind}s/:id/context`,
      { schema: { params: IdParams, response: { 200: ContextAttachments } } },
      async (req) => {
        const { workspaceId } = await getContext(container, req);
        return service.attachments(workspaceId, kind, req.params.id);
      },
    );
    app.put(
      `/${kind}s/:id/context`,
      { schema: { params: IdParams, body: PutContextBody, response: { 200: ContextAttachments } } },
      async (req) => {
        const { workspaceId } = await getContext(container, req);
        return service.save(workspaceId, kind, req.params.id, req.body.docs);
      },
    );
  }
}
