import { performance } from 'node:perf_hooks';
import type { FastifyBaseLogger } from 'fastify';
import type { BlastRadiusResponse } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { ReviewRepository } from '../reviews/repository.js';
import { noPrFilesResponse, toBlastResponse } from './mapper.js';

/**
 * Blast Radius for an imported PR (specs/05-blast-radius.md), read from the
 * repo-intel index only. The facade is called with `indexOnly`, so the
 * ripgrep/clone fallback is never reached; nothing here calls GitHub or an
 * LLM. An unusable index is reported as degraded with a reason, never as
 * "no impact".
 */
export class BlastService {
  private readonly reviews: ReviewRepository;

  constructor(private readonly container: Container) {
    this.reviews = new ReviewRepository(container.db);
  }

  async forPull(workspaceId: string, prId: string, log?: FastifyBaseLogger): Promise<BlastRadiusResponse> {
    const started = performance.now();
    const pull = await this.reviews.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const paths = [...new Set((await this.reviews.getPrFiles(prId)).map((f) => f.path))];
    const ctx = { storedFiles: paths.length, prFilesCount: pull.filesCount };

    const response =
      paths.length === 0
        ? noPrFilesResponse({ ...ctx, elapsedMs: performance.now() - started })
        : await this.container.repoIntel
            .getBlastRadius(pull.repoId, paths, { indexOnly: true })
            .then((result) => toBlastResponse(result, { ...ctx, elapsedMs: performance.now() - started }));

    log?.info(
      {
        event: 'blast_radius',
        pr_id: prId,
        elapsed_ms: response.elapsed_ms,
        degraded: response.degraded,
        reason: response.reason,
        symbols: response.totals.symbols,
        callers: response.totals.callers,
      },
      'blast_radius',
    );
    return response;
  }
}
