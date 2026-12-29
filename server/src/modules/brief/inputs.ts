/**
 * Gather the inputs of one brief. Each degrades on its own: a failure makes
 * that input missing with a code, and only the request's deadline ends the
 * gathering. Nothing here calls a model, derives an intent or reads the PR
 * again: everything is judged against the captured snapshot.
 */
import type { BlastRadiusResponse, BriefInput, IntentAnalysis, RepoRef } from '@devdigest/shared';
import type * as schema from '../../db/schema.js';
import type { Container } from '../../platform/container.js';
import { ConfigError } from '../../platform/errors.js';
import { TimeoutError, untilAborted, withAbortableTimeout } from '../../platform/resilience.js';
import type { BlastService } from '../blast/service.js';
import { identifyLinkedIssue } from '../intent/helpers.js';
import type { IntentService } from '../intent/service.js';
import { loadProjectContext, ContextUnavailableError } from '../project-context/loader.js';
import type { ProjectContextService } from '../project-context/service.js';
import { BRIEF_DOCUMENT_TOKENS, BRIEF_INPUT_REASONS as REASON, BRIEF_ISSUE_TIMEOUT_MS } from './constants.js';

export interface CapturedPr {
  workspaceId: string;
  pull: typeof schema.pullRequests.$inferSelect;
  repo: typeof schema.repos.$inferSelect;
  files: (typeof schema.prFiles.$inferSelect)[];
}

export interface InputServices {
  intent: IntentService;
  blast: BlastService;
  context: ProjectContextService;
}

export interface GatheredInputs {
  intent: IntentAnalysis | null;
  blast: BlastRadiusResponse | null;
  issue: { title: string; body: string | null } | null;
  documents: { path: string; content: string }[];
  /** Documents the loader found but could not use. */
  documentsNotUsed: number;
  status: { intent: BriefInput; blast: BriefInput; issue: BriefInput; documents: BriefInput };
}

const used: BriefInput = { status: 'used', reason: null };
const none: BriefInput = { status: 'none', reason: null };
const missing = (reason: string): BriefInput => ({ status: 'missing', reason });

/** `work`, but never awaited past the deadline; its failure then stays the caller's. */
async function degrading<T>(work: () => Promise<T>, fallback: (err: unknown) => T, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  try {
    return await untilAborted(work(), signal);
  } catch (err) {
    signal.throwIfAborted();
    return fallback(err);
  }
}

async function intentInput(services: InputServices, captured: CapturedPr) {
  const { workspaceId, pull, repo, files } = captured;
  const view = await services.intent.viewOfSnapshot(workspaceId, pull, repo, files);
  if (view.analysis && !view.stale) return { intent: view.analysis, status: used };
  const reason = view.analysis
    ? REASON.intentStale
    : view.state === 'failed'
      ? REASON.intentFailed
      : view.state === 'skipped_no_key'
        ? REASON.intentNoApiKey
        : REASON.intentNotGenerated;
  return { intent: null, status: missing(reason) };
}

async function blastInput(services: InputServices, captured: CapturedPr) {
  const { pull, repo, files } = captured;
  const blast = await services.blast.forFiles(
    repo.id,
    files.map((f) => f.path),
    pull.filesCount,
  );
  if (blast.reason === 'index_partial' || (!blast.degraded && blast.index?.status === 'partial')) {
    return { blast, status: { status: 'partial', reason: REASON.blastIndexPartial } as BriefInput };
  }
  if (blast.degraded) return { blast: null, status: missing(blast.reason ?? REASON.error) };
  return { blast, status: used };
}

async function issueInput(container: Container, captured: CapturedPr, deadline: AbortSignal) {
  const { pull, repo } = captured;
  const ref: RepoRef = { owner: repo.owner, name: repo.name };
  const linked = identifyLinkedIssue(pull.body, ref);
  if (linked.status !== 'identified') {
    return { issue: null, status: linked.status === 'none' ? none : missing(REASON.issueSeveral) };
  }
  const { number } = linked;
  return degrading<{ issue: GatheredInputs['issue']; status: BriefInput }>(
    async () => {
      // The limit aborts the read itself; a missing token counts inside it too.
      const issue = await withAbortableTimeout(
        async (signal) => (await container.github()).getIssue(ref, number, { signal }),
        BRIEF_ISSUE_TIMEOUT_MS,
        deadline,
      );
      return { issue: { title: issue.title, body: issue.body ?? null }, status: used };
    },
    (err) => ({
      issue: null,
      status: missing(
        err instanceof TimeoutError
          ? REASON.issueTimeout
          : err instanceof ConfigError
            ? REASON.issueNoToken
            : REASON.issueUnreadable,
      ),
    }),
    deadline,
  );
}

async function documentsInput(container: Container, services: InputServices, captured: CapturedPr) {
  const { workspaceId, repo } = captured;
  const empty = { documents: [] as GatheredInputs['documents'], documentsNotUsed: 0 };
  const candidates = await services.context.candidatesForEnabledAgents(workspaceId, repo.id);
  if (candidates.length === 0) return { ...empty, status: none };
  const ref = { id: repo.id, owner: repo.owner, name: repo.name };
  let commitSha: string;
  try {
    commitSha = await container.git.currentHead({ owner: repo.owner, name: repo.name });
  } catch {
    return { ...empty, status: missing(REASON.documentsClone) };
  }
  try {
    // No total limit here: the engine fits whole documents with their markers.
    const loaded = await loadProjectContext(
      { git: container.git, tokenizer: container.tokenizer },
      {
        repo: ref,
        commitSha,
        attachments: candidates,
        budget: { totalTokens: Number.MAX_SAFE_INTEGER, perDocumentTokens: BRIEF_DOCUMENT_TOKENS },
      },
    );
    return {
      documents: loaded.included.map((doc) => ({ path: doc.path, content: doc.text })),
      documentsNotUsed: loaded.skipped.length,
      status: used,
    };
  } catch (error) {
    if (!(error instanceof ContextUnavailableError)) throw error;
    return { ...empty, status: missing(REASON.documentsClone) };
  }
}

export async function gatherInputs(
  container: Container,
  services: InputServices,
  captured: CapturedPr,
  deadline: AbortSignal,
): Promise<GatheredInputs> {
  const [intent, blast, issue, documents] = await Promise.all([
    degrading(
      () => intentInput(services, captured),
      () => ({ intent: null, status: missing(REASON.error) }),
      deadline,
    ),
    degrading(
      () => blastInput(services, captured),
      () => ({ blast: null, status: missing(REASON.error) }),
      deadline,
    ),
    issueInput(container, captured, deadline),
    degrading(
      () => documentsInput(container, services, captured),
      () => ({ documents: [], documentsNotUsed: 0, status: missing(REASON.error) }),
      deadline,
    ),
  ]);
  return {
    intent: intent.intent,
    blast: blast.blast,
    issue: issue.issue,
    documents: documents.documents,
    documentsNotUsed: documents.documentsNotUsed,
    status: { intent: intent.status, blast: blast.status, issue: issue.status, documents: documents.status },
  };
}
