import { PrLookup } from '@devdigest/shared';
import { ApiError, type ApiClient, type RequestOptions } from './api.js';
import { AgentList, RepoList, type AgentSummary, type RepoSummary } from './schemas.js';
import { ToolError } from './tools/shared.js';

/**
 * Turns the flat, human-friendly tool arguments into DevDigest ids:
 * `owner/name` or a UUID for the repo, the GitHub number for the PR, and a
 * UUID, name or slug for the agent.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** `Security Reviewer` → `security-reviewer`. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Case and separators ignored: `Security Reviewer`, `security-reviewer` and `security_reviewer` are equal. */
function agentKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export async function resolveRepo(api: ApiClient, repo: string, options: RequestOptions = {}): Promise<RepoSummary> {
  const wanted = repo.trim();
  const repos = await api.get('/repos', RepoList, options);
  const match = isUuid(wanted)
    ? repos.find((r) => r.id.toLowerCase() === wanted.toLowerCase())
    : repos.find((r) => r.full_name.toLowerCase() === wanted.toLowerCase());
  if (match) return match;
  const known = repos.slice(0, 10).map((r) => r.full_name);
  throw new ToolError(
    `Repository ${JSON.stringify(wanted)} is not in DevDigest. Add it in the studio first ` +
      `(Repositories → Add repository), then call this tool again with owner/name.` +
      (known.length > 0 ? ` Repositories in DevDigest: ${known.join(', ')}.` : ' DevDigest has no repositories yet.'),
  );
}

export async function resolvePull(
  api: ApiClient,
  repo: RepoSummary,
  number: number,
  options: RequestOptions = {},
): Promise<PrLookup> {
  try {
    return await api.get(`/repos/${encodeURIComponent(repo.id)}/pulls/${number}`, PrLookup, options);
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'not_found') {
      throw new ToolError(
        `Pull request #${number} of ${repo.full_name} is not imported in DevDigest. Import it in the studio ` +
          `by opening the repository's pull-request list, or check the number with \`gh pr list\`.`,
      );
    }
    throw error;
  }
}

export async function resolveAgent(api: ApiClient, agent: string, options: RequestOptions = {}): Promise<AgentSummary> {
  const wanted = agent.trim();
  const agents = await api.get('/agents', AgentList, options);

  if (isUuid(wanted)) {
    const byId = agents.find((a) => a.id.toLowerCase() === wanted.toLowerCase());
    if (byId) return byId;
  } else {
    // An exact name wins over a looser match, so two agents that differ only in
    // case or separators can still be told apart by their exact names.
    const exact = agents.filter((a) => a.name === wanted);
    if (exact.length === 1) return exact[0]!;
    const key = agentKey(wanted);
    const matches = key ? agents.filter((a) => agentKey(a.name) === key) : [];
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) {
      throw new ToolError(
        `Agent ${JSON.stringify(wanted)} is ambiguous; it matches ${matches
          .map((a) => `"${a.name}" (${a.id})`)
          .join(', ')}. Call again with the agent's id.`,
      );
    }
  }
  throw new ToolError(`Unknown agent ${JSON.stringify(wanted)}. Call list_agents to see the agents and their slugs.`);
}
