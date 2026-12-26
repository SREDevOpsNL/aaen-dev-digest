import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { PrMeta, PrDetail, GitHubClient, PrReviewComment } from '@devdigest/shared';
import { PrCommentInput, PrLookup, PrStatus } from '@devdigest/shared';
import { z } from 'zod';
import * as t from '../../db/schema.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import {
  deriveReviewStatus,
  latestReviewPerAgent,
  sortFindingPreviews,
  type CompletedReview,
} from './status.js';
import { findPullByNumber, repoInWorkspace } from './repository.js';
const FINDING_PREVIEW_MAX_LENGTH = 180;

/** `/repos/:id/pulls/:number` — repo uuid and a positive GitHub PR number. */
const RepoPullNumberParams = z.object({
  id: z.string().uuid(),
  number: z.coerce.number().int().positive(),
});

function toFindingPreview(rationale: string): string {
  const compact = rationale.replace(/\s+/g, " ").trim();
  return compact.length > FINDING_PREVIEW_MAX_LENGTH
    ? compact.slice(0, FINDING_PREVIEW_MAX_LENGTH - 1) + "…"
    : compact;
}


/**
 * F1 — pulls module. PR import via Octokit (list + per-PR detail).
 *   GET /repos/:id/pulls → list PRs for a repo (open + recently merged/closed,
 *                          synced from GitHub, persisted). `status` is GitHub's
 *                          merge state (open/merged/closed).
 *   GET /repos/:id/pulls/:number → resolve a PR number to the imported PR
 *                          (database only, never calls GitHub; used by devdigest-mcp)
 *   GET /pulls/:id       → full PR detail (diff/files, commits, body, linked issue)
 *
 * Import is idempotent (unique repo_id+number). Review trigger is MANUAL
 * and owned by A2 — this module only imports/reads.
 */
export default async function pullsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;

  app.get('/repos/:id/pulls', { schema: { params: IdParams } }, async (req): Promise<PrMeta[]> => {
    const { workspaceId } = await getContext(container, req);
    const [repo] = await container.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, req.params.id)));
    if (!repo) throw new NotFoundError('Repo not found');

    let gh: GitHubClient | null = null;
    try {
      gh = await container.github();
    } catch (err) {
      app.log.warn({ err }, 'GitHub client unavailable (no token / offline); serving persisted PRs');
    }

    // Local-first: sync from GitHub when a token is configured, but never
    // fail the read — already-imported/seeded PRs stay viewable offline.
    if (gh) {
      try {
        const pulls = await gh.listPullRequests({ owner: repo.owner, name: repo.name });
        for (const pr of pulls) {
          await container.db
            .insert(t.pullRequests)
            .values({
              workspaceId,
              repoId: repo.id,
              number: pr.number,
              title: pr.title,
              author: pr.author,
              branch: pr.branch,
              base: pr.base,
              headSha: pr.head_sha,
              additions: pr.additions,
              deletions: pr.deletions,
              filesCount: pr.files_count,
              status: pr.status,
              openedAt: pr.opened_at ? new Date(pr.opened_at) : null,
              updatedAt: pr.updated_at ? new Date(pr.updated_at) : null,
            })
            .onConflictDoUpdate({
              target: [t.pullRequests.repoId, t.pullRequests.number],
              set: {
                title: pr.title,
                headSha: pr.head_sha,
                status: pr.status,
                updatedAt: pr.updated_at ? new Date(pr.updated_at) : null,
              },
            });
        }
      } catch (err) {
        app.log.warn({ err }, 'GitHub PR sync skipped (no token / offline); serving persisted PRs');
      }
    }

    const rows = await container.db
      .select()
      .from(t.pullRequests)
      .where(eq(t.pullRequests.repoId, repo.id));

    // Diff stats aren't on GitHub's PR-list payload, so freshly-imported PRs
    // land with zeroed size/diff. Backfill them once from the detail endpoint
    // so the list shows real S/M/L + ± counts. Capped per request (each backfill
    // is a detail fetch) — the periodic refetch chips away at any remainder.
    const BACKFILL_LIMIT = 10;
    if (gh) {
      const needStats = rows
        .filter((r) => r.additions === 0 && r.deletions === 0 && r.filesCount === 0)
        .slice(0, BACKFILL_LIMIT);
      for (const r of needStats) {
        try {
          const detail = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, r.number);
          await container.db
            .update(t.pullRequests)
            .set({
              additions: detail.additions,
              deletions: detail.deletions,
              filesCount: detail.files_count,
            })
            .where(eq(t.pullRequests.id, r.id));
          r.additions = detail.additions;
          r.deletions = detail.deletions;
          r.filesCount = detail.files_count;
        } catch (err) {
          app.log.warn({ err, number: r.number }, 'PR diff-stat backfill skipped');
        }
      }
    }

    // Score uses the newest completed review; cost aggregates every completed
    // review run, once per run; FINDINGS uses each agent's latest successful
    // review run.
    const prIds = rows.map((row) => row.id);
    const summaries = new Map<
      string,
      { score: number | null; cost: number; missing: boolean; runIds: Set<string> }
    >();
    const counts = new Map<string, { CRITICAL: number; WARNING: number; SUGGESTION: number }>();
    const previews = new Map<string, NonNullable<PrMeta['finding_previews']>>();

    if (prIds.length > 0) {
      // The review's own agent, else its run's: grouping and the shown name use the same id.
      const agentId = sql<string | null>`coalesce(${t.reviews.agentId}, ${t.agentRuns.agentId})`;
      const reviewRows = await container.db
        .select({
          id: t.reviews.id,
          prId: t.reviews.prId,
          score: t.reviews.score,
          createdAt: t.reviews.createdAt,
          runId: t.agentRuns.id,
          costUsd: t.agentRuns.costUsd,
          ranAt: t.agentRuns.ranAt,
          agentId,
          agentName: t.agents.name,
        })
        .from(t.reviews)
        .leftJoin(t.agentRuns, eq(t.agentRuns.id, t.reviews.runId))
        .leftJoin(t.agents, eq(t.agents.id, agentId))
        .where(
          and(
            inArray(t.reviews.prId, prIds),
            eq(t.reviews.kind, 'review'),
            eq(t.agentRuns.status, 'done'),
          ),
        )
        .orderBy(desc(t.reviews.createdAt));

      for (const review of reviewRows) {
        const summary = summaries.get(review.prId) ?? {
          score: review.score,
          cost: 0,
          missing: false,
          runIds: new Set<string>(),
        };
        summaries.set(review.prId, summary);
        // Nothing enforces one review per run (reviews.run_id is not unique),
        // so a run's cost is counted once however many reviews link to it.
        if (review.runId === null || summary.runIds.has(review.runId)) continue;
        summary.runIds.add(review.runId);
        if (typeof review.costUsd === 'number') {
          summary.cost += review.costUsd;
        } else {
          summary.missing = true;
        }
      }

      // Load findings only for each agent's latest review, so the query does
      // not grow with review history.
      const latestReviews = latestReviewPerAgent(reviewRows);
      const latestIds = [...latestReviews.keys()];
      const findingRows = latestIds.length === 0 ? [] : await container.db
        .select({
          reviewId: t.findings.reviewId,
          prId: t.reviews.prId,
          severity: t.findings.severity,
          title: t.findings.title,
          category: t.findings.category,
          file: t.findings.file,
          startLine: t.findings.startLine,
          confidence: t.findings.confidence,
          rationale: t.findings.rationale,
        })
        .from(t.findings)
        .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
        .where(inArray(t.findings.reviewId, latestIds));

      const unsorted = new Map<
        string,
        { preview: NonNullable<PrMeta['finding_previews']>[number]; review: CompletedReview }[]
      >();
      for (const finding of findingRows) {
        const count = counts.get(finding.prId) ?? {
          CRITICAL: 0,
          WARNING: 0,
          SUGGESTION: 0,
        };
        if (finding.severity in count) {
          count[finding.severity as keyof typeof count] += 1;
        }
        counts.set(finding.prId, count);

        const review = latestReviews.get(finding.reviewId)!;
        const list = unsorted.get(finding.prId) ?? [];
        list.push({
          preview: {
            severity: finding.severity,
            title: finding.title,
            category: finding.category,
            file: finding.file,
            start_line: finding.startLine,
            confidence: finding.confidence,
            rationale: toFindingPreview(finding.rationale),
            agent_name: review.agentName,
          },
          review,
        });
        unsorted.set(finding.prId, list);
      }
      for (const [prId, list] of unsorted) previews.set(prId, sortFindingPreviews(list));
    }

    const now = Date.now();
    return rows.map((r) => {
      const review = summaries.get(r.id);
      return {
        id: r.id,
        number: r.number,
        title: r.title,
        author: r.author,
        branch: r.branch,
        base: r.base,
        head_sha: r.headSha,
        additions: r.additions,
        deletions: r.deletions,
        files_count: r.filesCount,
        status: deriveReviewStatus({
          ghStatus: r.status,
          lastReviewedSha: r.lastReviewedSha,
          headSha: r.headSha,
          updatedAt: r.updatedAt,
          now,
        }),
        opened_at: r.openedAt?.toISOString() ?? null,
        updated_at: r.updatedAt?.toISOString() ?? null,
        score: review ? review.score : null,
        cost_usd: review && !review.missing ? review.cost : null,
        has_successful_review: Boolean(review),
        findings_by_severity: counts.get(r.id) ?? null,
        finding_previews: previews.get(r.id) ?? [],
      };
    });
  });

  // ---- Resolve a PR number (database only) --------------------------------
  // Unlike the list above, this never syncs from GitHub: it is a cheap,
  // side-effect-free lookup for clients that know only the PR number.
  app.get(
    '/repos/:id/pulls/:number',
    {
      schema: {
        params: RepoPullNumberParams,
        response: { 200: PrLookup },
      },
    },
    async (req): Promise<PrLookup> => {
      const { workspaceId } = await getContext(container, req);
      const { id: repoId, number } = req.params;
      if (!(await repoInWorkspace(container.db, workspaceId, repoId))) {
        throw new NotFoundError('Repo not found');
      }
      const pr = await findPullByNumber(container.db, workspaceId, repoId, number);
      if (!pr) throw new NotFoundError(`Pull request #${number} is not imported`);
      const status = PrStatus.safeParse(pr.status);
      return {
        id: pr.id,
        number: pr.number,
        title: pr.title,
        // The column is free text; an unknown value must not fail the lookup.
        status: status.success ? status.data : 'needs_review',
        head_sha: pr.headSha,
        files_count: pr.filesCount,
      };
    },
  );

  app.get('/pulls/:id', { schema: { params: IdParams } }, async (req): Promise<PrDetail> => {
    const { workspaceId } = await getContext(container, req);
    const [pr] = await container.db
      .select()
      .from(t.pullRequests)
      .where(
        and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, req.params.id)),
      );
    if (!pr) throw new NotFoundError('Pull request not found');
    const [repo] = await container.db
      .select()
      .from(t.repos)
      .where(eq(t.repos.id, pr.repoId));
    if (!repo) throw new NotFoundError('Repo not found');

    // Local-first: refresh detail from GitHub when a token is configured;
    // otherwise serve the persisted files/commits/body (seeded or previously
    // imported) so PR detail works offline.
    try {
      const gh = await container.github();
      const detail = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, pr.number);

      // Lock the PR before replacing the snapshot. A concurrent sync may have
      // advanced the head while GitHub was responding.
      await container.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(t.pullRequests)
          .set({
            headSha: detail.head_sha,
            filesHeadSha: detail.head_sha,
            body: detail.body ?? null,
            // Diff stats aren't on GitHub's PR-list payload — backfill them from
            // the detail fetch so the Pull Requests list shows real size/files.
            additions: detail.additions,
            deletions: detail.deletions,
            filesCount: detail.files_count,
          })
          .where(and(eq(t.pullRequests.id, pr.id), eq(t.pullRequests.headSha, pr.headSha)))
          .returning({ id: t.pullRequests.id });
        if (!updated) return;

        await tx.delete(t.prFiles).where(eq(t.prFiles.prId, pr.id));
        if (detail.files.length > 0) {
          await tx.insert(t.prFiles).values(
            detail.files.map((f) => ({
              prId: pr.id,
              path: f.path,
              additions: f.additions,
              deletions: f.deletions,
              patch: f.patch ?? null,
            })),
          );
        }
        await tx.delete(t.prCommits).where(eq(t.prCommits.prId, pr.id));
        if (detail.commits.length > 0) {
          await tx.insert(t.prCommits).values(
            detail.commits.map((c) => ({
              prId: pr.id,
              sha: c.sha,
              message: c.message,
              author: c.author,
              committedAt: c.committed_at ? new Date(c.committed_at) : null,
            })),
          );
        }
      });

      return { ...detail, id: pr.id };
    } catch (err) {
      app.log.warn({ err }, 'GitHub PR detail refresh skipped (no token / offline); serving persisted detail');
      const files = await container.db.select().from(t.prFiles).where(eq(t.prFiles.prId, pr.id));
      const commits = await container.db.select().from(t.prCommits).where(eq(t.prCommits.prId, pr.id));
      return {
        id: pr.id,
        number: pr.number,
        title: pr.title,
        author: pr.author,
        branch: pr.branch,
        base: pr.base,
        head_sha: pr.headSha,
        additions: pr.additions,
        deletions: pr.deletions,
        files_count: pr.filesCount,
        status: pr.status as PrDetail['status'],
        opened_at: pr.openedAt?.toISOString() ?? null,
        updated_at: pr.updatedAt?.toISOString() ?? null,
        body: pr.body ?? null,
        files: files.map((f) => ({
          path: f.path,
          additions: f.additions,
          deletions: f.deletions,
          patch: f.patch ?? null,
        })),
        commits: commits.map((c) => ({
          sha: c.sha,
          message: c.message,
          author: c.author,
          committed_at: c.committedAt?.toISOString() ?? null,
        })),
      };
    }
  });

  // ---- Inline review comments (Files changed tab) -------------------------
  // Proxied live to GitHub (no local persistence): GET reflects existing PR
  // comments; POST creates one immediately. Keeps the tab in lock-step with
  // GitHub and avoids a stale local mirror.
  async function resolvePrAndRepo(id: string, workspaceId: string) {
    const [pr] = await container.db
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, id)));
    if (!pr) throw new NotFoundError('Pull request not found');
    const [repo] = await container.db.select().from(t.repos).where(eq(t.repos.id, pr.repoId));
    if (!repo) throw new NotFoundError('Repo not found');
    return { pr, repo };
  }

  app.get(
    '/pulls/:id/comments',
    { schema: { params: IdParams } },
    async (req): Promise<PrReviewComment[]> => {
      const { workspaceId } = await getContext(container, req);
      const { pr, repo } = await resolvePrAndRepo(req.params.id, workspaceId);
      let gh: GitHubClient;
      try {
        gh = await container.github();
      } catch (err) {
        app.log.warn({ err }, 'GitHub client unavailable; serving no PR comments');
        return [];
      }
      try {
        return await gh.listReviewComments({ owner: repo.owner, name: repo.name }, pr.number);
      } catch (err) {
        app.log.warn({ err }, 'GitHub review-comments fetch skipped (offline / error)');
        return [];
      }
    },
  );

  app.post(
    '/pulls/:id/comments',
    { schema: { params: IdParams, body: PrCommentInput } },
    async (req): Promise<PrReviewComment> => {
      const { workspaceId } = await getContext(container, req);
      const { pr, repo } = await resolvePrAndRepo(req.params.id, workspaceId);
      const input = req.body;
      let gh: GitHubClient;
      try {
        gh = await container.github();
      } catch {
        throw new AppError(
          'github_unavailable',
          'Connect a GitHub token to post comments.',
          400,
        );
      }
      try {
        return await gh.createReviewComment({ owner: repo.owner, name: repo.name }, pr.number, {
          commitId: pr.headSha,
          path: input.path,
          line: input.line,
          ...(input.side ? { side: input.side } : {}),
          body: input.body,
          ...(input.in_reply_to != null ? { inReplyTo: input.in_reply_to } : {}),
        });
      } catch (err) {
        // GitHub rejects comments on lines outside the diff / on closed PRs (422).
        const msg = err instanceof Error ? err.message : 'Failed to post the comment to GitHub.';
        throw new AppError('github_comment_failed', msg, 400, { cause: String(err) });
      }
    },
  );
}
