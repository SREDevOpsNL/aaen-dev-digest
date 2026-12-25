import { createHash } from 'node:crypto';
import PQueue from 'p-queue';
import type { ContextSkipReason, GitClient, RepoRef } from '@devdigest/shared';
import type { Tokenizer } from '../../adapters/tokenizer/index.js';
import type { ProjectContextBudget } from '../../platform/config.js';
import { selectWithinBudget, type CandidateState } from './budget.js';
import type { ContextCandidate, ContextSource } from './candidates.js';
import { READ_CONCURRENCY } from './constants.js';
import { decodeDocument, documentEntries } from './discovery.js';
import { countDocumentTokens } from './tokens.js';

/**
 * The reusable loading operation (AC-53, 54): documents of one repository at
 * one commit, within the caller's budget. It does no fencing, writes no trace
 * and knows nothing about experiments; `text` is the committed body.
 */

export interface LoadContextInput {
  repo: RepoRef & { id: string };
  commitSha: string;
  attachments: readonly ContextCandidate[];
  budget: ProjectContextBudget;
}

interface Provenance {
  repo_id: string;
  path: string;
  commit_sha: string;
  source: ContextSource;
}

export interface IncludedContextDoc extends Provenance {
  content_sha256: string;
  tokens: number;
  text: string;
}

export interface SkippedContextDoc extends Provenance {
  content_sha256: string | null;
  tokens: number | null;
  reason: ContextSkipReason;
}

export interface LoadedContext {
  included: IncludedContextDoc[];
  skipped: SkippedContextDoc[];
}

/** The clone could not be read at the commit; the caller decides how to degrade. */
export class ContextUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The repository clone cannot be read', { cause });
    this.name = 'ContextUnavailableError';
  }
}

interface ReadCandidate {
  state: CandidateState;
  contentSha256: string | null;
  text: string | null;
}

export async function loadProjectContext(
  deps: { git: GitClient; tokenizer: Tokenizer },
  input: LoadContextInput,
): Promise<LoadedContext> {
  const { repo, commitSha, attachments, budget } = input;
  const ref: RepoRef = { owner: repo.owner, name: repo.name };

  // Only the git calls mean "the clone cannot be read"; other failures surface as they are.
  const fromGit = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      throw new ContextUnavailableError(error);
    }
  };

  const documents = new Map(
    documentEntries(await fromGit(() => deps.git.listFilesAt(ref, commitSha))).map((d) => [d.path, d]),
  );
  const queue = new PQueue({ concurrency: READ_CONCURRENCY });
  const read = (await queue.addAll(
    attachments.map(({ path }) => async (): Promise<ReadCandidate> => {
      const entry = documents.get(path);
      if (!entry) return { state: { reason: 'missing' }, contentSha256: null, text: null };
      if (entry.tooLarge) return { state: { reason: 'too_large' }, contentSha256: null, text: null };
      const bytes = await fromGit(() => deps.git.readFileAt(ref, commitSha, path));
      const contentSha256 = createHash('sha256').update(bytes).digest('hex');
      const text = decodeDocument(bytes);
      if (text === null) return { state: { reason: 'not_text' }, contentSha256, text: null };
      return { state: { tokens: countDocumentTokens(deps.tokenizer, text) }, contentSha256, text };
    }),
  )) as ReadCandidate[];

  const reasons = selectWithinBudget(
    read.map((r) => r.state),
    budget,
  );
  const result: LoadedContext = { included: [], skipped: [] };
  attachments.forEach(({ path, source }, i) => {
    const { state, contentSha256, text } = read[i]!;
    const provenance = { repo_id: repo.id, path, commit_sha: commitSha, source };
    const tokens = 'tokens' in state ? state.tokens : null;
    const reason = reasons[i];
    if (reason) {
      result.skipped.push({ ...provenance, content_sha256: contentSha256, tokens, reason });
    } else {
      result.included.push({ ...provenance, content_sha256: contentSha256!, tokens: tokens!, text: text! });
    }
  });
  return result;
}
