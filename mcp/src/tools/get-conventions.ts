import { truncate } from '../format.js';
import { resolveRepo } from '../resolve.js';
import { ConventionList } from '../schemas.js';
import { repoArg } from './review-outcome.js';
import { READ_ONLY, UNTRUSTED_NOTE, defineTool } from './shared.js';

export const MAX_CONVENTIONS = 30;

const STATUS_RANK: Record<string, number> = { accepted: 0, pending: 1, rejected: 2 };

export const getConventions = defineTool({
  name: 'get_conventions',
  title: "Get a repository's coding conventions",
  description:
    "List a repository's coding conventions in DevDigest as {status, category, rule, evidence_path}, accepted first, " +
    `at most ${MAX_CONVENTIONS}, with the total and counts by status. Only "accepted" rules are confirmed by a person; ` +
    '"pending" ones are unreviewed candidates. Argument: repo (owner/name). ' +
    UNTRUSTED_NOTE,
  inputSchema: { repo: repoArg },
  annotations: READ_ONLY,
  async handler(args, { api }, { signal }) {
    const repo = await resolveRepo(api, args.repo, { signal });
    const conventions = await api.get(`/repos/${encodeURIComponent(repo.id)}/conventions`, ConventionList, { signal });
    if (conventions.length === 0) {
      return {
        repo: repo.full_name,
        total: 0,
        conventions: [],
        message: 'No conventions yet. Run conventions extraction for this repository in the studio.',
      };
    }
    const counts: Record<string, number> = {};
    for (const c of conventions) counts[c.status] = (counts[c.status] ?? 0) + 1;
    const sorted = [...conventions].sort((a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9));
    return {
      repo: repo.full_name,
      total: conventions.length,
      status_counts: counts,
      truncated: conventions.length > MAX_CONVENTIONS,
      conventions: sorted.slice(0, MAX_CONVENTIONS).map((c) => ({
        status: c.status,
        category: c.category,
        rule: truncate(c.rule),
        evidence_path: c.evidence_path,
      })),
    };
  },
});
