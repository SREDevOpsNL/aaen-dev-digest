import { performance } from 'node:perf_hooks';
import type { FastifyBaseLogger } from 'fastify';
import type { BlastRadiusResponse } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { getBlastSnapshot } from './repository.js';
import { noPrFilesResponse, toBlastResponse } from './mapper.js';

/**
 * Blast Radius for an imported PR (specs/05-blast-radius.md), read from the
 * repo-intel index only. The facade is called with `indexOnly`, so the
 * ripgrep/clone fallback is never reached; nothing here calls GitHub or an
 * LLM. An unusable index is reported as degraded with a reason, never as
 * "no impact".
 */
export class BlastService {
  constructor(private readonly container: Container) {}

  async forPull(workspaceId: string, prId: string, log?: FastifyBaseLogger): Promise<BlastRadiusResponse> {
    const started = performance.now();
    const pull = await getBlastSnapshot(this.container.db, workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    // Files of another head, or of an unknown one, say nothing about this head.
    const response =
      pull.paths.length > 0 && pull.filesHeadSha !== pull.headSha
        ? noPrFilesResponse(
            {
              storedFiles: pull.paths.length,
              prFilesCount: pull.filesCount,
              elapsedMs: performance.now() - started,
            },
            'stale_pr_files',
          )
        : await this.forFiles(pull.repoId, pull.paths, pull.filesCount, started);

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

  /**
   * Blast data for file paths and a file count the caller already holds, so a
   * caller with a captured snapshot (PR Brief) does not read the PR again. It
   * checks neither tenancy nor age: `repoId` must come from a PR of the caller's
   * workspace, and the files must belong to the head the caller asks about.
   */
  async forFiles(
    repoId: string,
    filePaths: readonly string[],
    prFilesCount: number,
    started: number = performance.now(),
  ): Promise<BlastRadiusResponse> {
    const paths = [...new Set(filePaths)];
    const ctx = { storedFiles: paths.length, prFilesCount };
    if (paths.length === 0) return noPrFilesResponse({ ...ctx, elapsedMs: performance.now() - started });
    const result = await this.container.repoIntel.getBlastRadius(repoId, paths, { indexOnly: true });
    return toBlastResponse(result, { ...ctx, elapsedMs: performance.now() - started });
  }
}
