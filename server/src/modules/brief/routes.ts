import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrBriefView } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { BRIEF_RATE_LIMIT } from './constants.js';
import { BriefError, BriefFailure } from './errors.js';
import { BriefService } from './service.js';

/**
 * PR Brief routes (L05, specs/07-pr-brief.md). Both are workspace-scoped (a PR
 * of another workspace is a 404). Only the POST can call a model, and it is
 * rate limited; the GET reads what is stored and never bills or calls GitHub.
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new BriefService(app.container);

  app.get('/pulls/:id/brief', {
    schema: { params: IdParams, response: { 200: PrBriefView } },
  }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.view(workspaceId, request.params.id);
  });

  app.post('/pulls/:id/brief', {
    schema: { params: IdParams, response: { 200: PrBriefView } },
    config: {
      rateLimit: {
        ...BRIEF_RATE_LIMIT,
        // The plugin throws what this returns, so the shared error handler answers.
        errorResponseBuilder: () => new BriefError(new BriefFailure('rate_limited'), false),
      },
    },
  }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.generate(workspaceId, request.params.id, request.log);
  });
}
