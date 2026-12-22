import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BlastRadiusResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { BlastService } from './service.js';

/**
 * Blast Radius (L04).
 *   GET /pulls/:id/blast-radius → BlastRadiusResponse
 *
 * Workspace-scoped (a PR of another workspace is a 404). Reads the repo-intel
 * index only: no LLM, GitHub or clone access, so it is not rate limited beyond
 * the global limit.
 */
export default async function blastRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new BlastService(app.container);

  app.get('/pulls/:id/blast-radius', {
    schema: { params: IdParams, response: { 200: BlastRadiusResponse } },
  }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.forPull(workspaceId, request.params.id, request.log);
  });
}
