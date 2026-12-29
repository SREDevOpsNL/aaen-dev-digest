import { performance } from 'node:perf_hooks';
import {
  InvalidStructuredOutputError,
  lineFacts,
  type LLMProvider,
  type PrBrief,
  type PrBriefView,
  type StructuredRequest,
} from '@devdigest/shared';
import {
  BRIEF_PROMPT_VERSION,
  BriefTooLargeError,
  generateBrief,
  ProviderRequestError,
} from '@devdigest/reviewer-core';
import type { Container } from '../../platform/container.js';
import { ConfigError, NotFoundError } from '../../platform/errors.js';
import { TimeoutError, untilAborted } from '../../platform/resilience.js';
import { nextStartStamp } from '../_shared/start-stamp.js';
import { BlastService } from '../blast/service.js';
import { IntentService } from '../intent/service.js';
import { countDocumentTokens } from '../project-context/tokens.js';
import { ProjectContextService } from '../project-context/service.js';
import { readSnapshot, type RefreshDeadline } from '../pulls/repository.js';
import { refreshSnapshot, snapshotAgrees } from '../pulls/snapshot.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { BRIEF_TIMEOUT_MS } from './constants.js';
import { BriefError, BriefFailure } from './errors.js';
import { briefFingerprint, briefStaleReasons, finalInputs, storableJson } from './helpers.js';
import { gatherInputs, type CapturedPr, type InputServices } from './inputs.js';
import { BriefRepository, type LockedPull } from './repository.js';

/** Where the one record of a generation goes (pino-compatible). */
export interface BriefLog {
  info(record: object, msg: string): void;
}

/** The snapshot one request works from, read once. */
interface Capture extends CapturedPr {
  /** When it was fixed; later than the stored brief's start (AC-98). */
  startedAt: Date;
}

/** What a finished generation left stored. */
interface Outcome {
  brief: PrBrief;
  pull: LockedPull;
}

interface GenerationRecord {
  event: 'pr_brief_generation';
  pr_id: string;
  provider: string | null;
  model: string | null;
  http_requests: number;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
  duration_ms: number;
  outcome: string;
}

/** Postgres `lock_not_available`: here, only the lock wait that the deadline bounds. */
const LOCK_TIMEOUT_CODE = '55P03';
const isLockTimeout = (err: unknown) => (err as { code?: unknown } | null)?.code === LOCK_TIMEOUT_CODE;

/**
 * Running generations of one container, by PR, snapshot SHA and fingerprint, so
 * requests for the same inputs share one model request (AC-9). The API runs one
 * process per database.
 */
const inflight = new WeakMap<Container, Map<string, Promise<Outcome>>>();

/**
 * PR Brief (SPEC-07). `view` only reads. `generate` is the one way a brief is
 * made: at most one model request, within one deadline, and a failure of any
 * kind leaves the stored brief as it was. Its errors and its log record carry
 * codes and numbers only.
 */
export class BriefService {
  private readonly briefs: BriefRepository;
  private readonly inputs: InputServices;

  constructor(private readonly container: Container) {
    this.briefs = new BriefRepository(container.db);
    this.inputs = {
      intent: new IntentService(container),
      blast: new BlastService(container),
      context: new ProjectContextService(container),
    };
  }

  /** The stored brief and its freshness. No model or GitHub call, no write. */
  async view(workspaceId: string, prId: string): Promise<PrBriefView> {
    const { repo } = await this.owned(workspaceId, prId);
    return this.read(workspaceId, prId, repo, false);
  }

  async generate(workspaceId: string, prId: string, log: BriefLog): Promise<PrBriefView> {
    const { pull, repo } = await this.owned(workspaceId, prId);

    // The deadline covers everything from here on. Signal and `at` are one moment.
    const controller = new AbortController();
    const deadline: RefreshDeadline = { signal: controller.signal, at: performance.now() + BRIEF_TIMEOUT_MS };
    const timer = setTimeout(() => controller.abort(new TimeoutError(BRIEF_TIMEOUT_MS)), BRIEF_TIMEOUT_MS);

    const started = performance.now();
    let refreshed = false;
    /** False once this request waits for a generation: that one writes the record. */
    let ownsRecord = true;
    let outcome: Outcome | undefined;
    try {
      let capture = await this.capture(workspaceId, prId, repo, deadline.signal);
      if (!snapshotAgrees(capture.pull)) {
        let lockedOut = false;
        const refresh = await refreshSnapshot({
          db: this.container.db,
          github: () => this.container.github(),
          repo: { owner: repo.owner, name: repo.name },
          prId,
          number: pull.number,
          deadline,
          onError: (err) => {
            lockedOut = isLockTimeout(err);
          },
        });
        refreshed = refresh.status === 'stored' || refresh.status === 'superseded';
        if (lockedOut || expired(deadline)) throw new BriefFailure('timeout');
        capture = await this.capture(workspaceId, prId, repo, deadline.signal);
        if (!snapshotAgrees(capture.pull)) throw new BriefFailure('snapshot_not_agreeing');
      }

      const fingerprint = briefFingerprint({
        title: capture.pull.title,
        body: capture.pull.body,
        files: capture.files,
      });
      let running = inflight.get(this.container);
      if (!running) inflight.set(this.container, (running = new Map()));
      const key = `${prId}:${capture.pull.filesHeadSha}:${fingerprint}`;
      // No `await` from the lookup to the registration.
      const joined = running.get(key);
      ownsRecord = false;
      if (joined) {
        // Stops waiting at this request's deadline; the generation goes on.
        outcome = await untilAborted(joined, deadline.signal);
      } else {
        const generation = this.generation(capture, fingerprint, deadline, log).finally(() => running.delete(key));
        running.set(key, generation);
        // Not raced against the signal: its save must be awaited.
        outcome = await generation;
      }
    } catch (err) {
      const failure = toFailure(err, deadline);
      if (ownsRecord) {
        log.info(
          { ...emptyRecord(prId), duration_ms: Math.round(performance.now() - started), outcome: failure.code },
          'pr_brief_generation',
        );
      }
      clearTimeout(timer);
      throw new BriefError(failure, refreshed);
    }

    // The brief is stored: a slow or failing read must not turn that into a failure.
    try {
      return await untilAborted(this.read(workspaceId, prId, repo, refreshed), deadline.signal);
    } catch {
      return fromOutcome(outcome, refreshed);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- internals -----------------------------------------------------------

  private async owned(workspaceId: string, prId: string) {
    const pull = await this.container.reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.container.reviewRepo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return { pull, repo };
  }

  /** The PR row and files, read once and together, and the stored brief's start. */
  private async capture(
    workspaceId: string,
    prId: string,
    repo: CapturedPr['repo'],
    signal: AbortSignal,
  ): Promise<Capture> {
    signal.throwIfAborted();
    const [snapshot, stored] = await untilAborted(
      Promise.all([readSnapshot(this.container.db, prId), this.briefs.get(prId)]),
      signal,
    );
    if (!snapshot) throw new BriefFailure('internal_error');
    // An unreadable stamp must not reach the process-wide clock.
    const previous = Date.parse(stored?.meta.started_at ?? '');
    const startedAt = nextStartStamp(Number.isFinite(previous) ? new Date(previous) : null);
    return { workspaceId, repo, pull: snapshot.pr, files: snapshot.files, startedAt };
  }

  private async read(
    workspaceId: string,
    prId: string,
    repo: CapturedPr['repo'],
    refreshed: boolean,
  ): Promise<PrBriefView> {
    const snapshot = await readSnapshot(this.container.db, prId);
    if (!snapshot) throw new NotFoundError('Pull request not found');
    const { pr, files } = snapshot;
    const brief = await this.briefs.get(prId);
    if (!brief) {
      return {
        state: 'missing',
        brief: null,
        stale: false,
        stale_reasons: [],
        intent_available: false,
        snapshot_sha: pr.filesHeadSha,
        snapshot_refreshed: refreshed,
      };
    }
    const reasons = briefStaleReasons(brief.meta, {
      filesHeadSha: pr.filesHeadSha,
      headSha: pr.headSha,
      promptVersion: BRIEF_PROMPT_VERSION,
      fingerprint: briefFingerprint({ title: pr.title, body: pr.body, files }),
    });
    // An intent cut for the budget was fresh then; regenerating would not add it.
    const { status, reason } = brief.meta.inputs.intent;
    let intentAvailable = false;
    if (status === 'missing' && reason !== 'over_budget') {
      const intent = await this.inputs.intent.viewOfSnapshot(workspaceId, pr, repo, files);
      intentAvailable = intent.analysis !== null && !intent.stale;
    }
    return {
      state: 'ready',
      brief,
      stale: reasons.length > 0,
      stale_reasons: reasons,
      intent_available: intentAvailable,
      snapshot_sha: pr.filesHeadSha,
      snapshot_refreshed: refreshed,
    };
  }

  /** One generation from one captured snapshot, with its one log record. */
  private async generation(
    capture: Capture,
    fingerprint: string,
    deadline: RefreshDeadline,
    log: BriefLog,
  ): Promise<Outcome> {
    const started = performance.now();
    const record = emptyRecord(capture.pull.id);
    try {
      const outcome = await this.run(capture, fingerprint, deadline, record);
      return outcome;
    } catch (err) {
      const failure = toFailure(err, deadline);
      record.outcome = failure.code;
      throw failure;
    } finally {
      record.duration_ms = Math.round(performance.now() - started);
      log.info(record, 'pr_brief_generation');
    }
  }

  private async run(
    capture: Capture,
    fingerprint: string,
    deadline: RefreshDeadline,
    record: GenerationRecord,
  ): Promise<Outcome> {
    const { signal } = deadline;
    const { workspaceId, pull, repo, files } = capture;
    if (files.length === 0) throw new BriefFailure('files_not_loaded');

    signal.throwIfAborted();
    const choice = await untilAborted(resolveFeatureModel(this.container, workspaceId, 'risk_brief'), signal);
    record.provider = choice.provider;
    record.model = choice.model;
    let llm;
    try {
      llm = await untilAborted(this.container.llm(choice.provider), signal);
    } catch (err) {
      if (err instanceof ConfigError) throw new BriefFailure('no_api_key', choice.provider);
      throw err;
    }

    const gathered = await gatherInputs(this.container, this.inputs, capture, signal);
    // Numbers only from here on: nothing below sees patch text.
    const fileFacts = files.map((f) => ({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      lines: lineFacts(f.patch),
    }));
    const filesTotal = Math.max(pull.filesCount, files.length);

    if (expired(deadline)) throw new BriefFailure('timeout');
    let answered = false;
    // The one method the engine calls, watched to tell the provider's failure from ours.
    const watched = {
      completeStructured: async <T>(req: StructuredRequest<T>) => {
        const result = await llm.completeStructured(req);
        answered = true;
        return result;
      },
    } as unknown as LLMProvider;
    let answer;
    try {
      answer = await untilAborted(
        generateBrief({
          llm: watched,
          model: choice.model,
          countTokens: (text) => countDocumentTokens(this.container.tokenizer, text),
          title: pull.title,
          description: pull.body,
          issue: gathered.issue,
          intent: gathered.intent,
          blast: gathered.blast,
          files: fileFacts,
          filesTotal,
          documents: gathered.documents,
          signal,
          onHttpRequest: () => {
            record.http_requests += 1;
          },
          sessionId: `${repo.owner}/${repo.name}#${pull.number}:brief`,
        }),
        signal,
      );
    } catch (err) {
      if (err instanceof InvalidStructuredOutputError) {
        record.tokens_in = err.usage.tokensIn;
        record.tokens_out = err.usage.tokensOut;
        record.cost_usd = err.usage.providerCostUsd;
        throw err;
      }
      if (err instanceof BriefTooLargeError || err instanceof ProviderRequestError || expired(deadline)) throw err;
      // By name: the adapters' own timer throws a DOMException, not our class.
      if ((err as Error | null)?.name === 'TimeoutError') throw err;
      // Anything else is the provider's failure only between the HTTP request and
      // the answer; before or after that it is an error of our own code.
      throw record.http_requests > 0 && !answered ? new BriefFailure('provider_error') : err;
    }
    record.tokens_in = answer.tokensIn;
    record.tokens_out = answer.tokensOut;
    record.cost_usd = answer.providerCostUsd;

    const { inputs, cuts } = finalInputs(
      { files: { loaded: files.length, total: filesTotal }, ...gathered.status },
      answer,
      gathered.documentsNotUsed,
    );
    const brief: PrBrief = storableJson({
      summary: answer.summary,
      risks: answer.risks,
      review_focus: answer.review_focus,
      meta: {
        snapshot_sha: pull.filesHeadSha!,
        prompt_version: answer.promptVersion,
        fingerprint,
        started_at: capture.startedAt.toISOString(),
        finished_at: new Date().toISOString(),
        provider: choice.provider,
        model: answer.model,
        tokens_in: answer.tokensIn,
        tokens_out: answer.tokensOut,
        cost_usd: answer.providerCostUsd,
        inputs,
        cuts,
        omitted: answer.omitted,
        demo: false,
      },
    });

    const saved = await this.briefs.save(pull.id, brief, deadline);
    if (saved.kind === 'unconfirmed' || saved.kind === 'gone') throw new BriefFailure('freshness_not_confirmed');
    record.outcome = saved.kind === 'superseded' ? 'superseded' : 'ok';
    return { brief: saved.brief, pull: saved.pull };
  }
}

function emptyRecord(prId: string): GenerationRecord {
  return {
    event: 'pr_brief_generation',
    pr_id: prId,
    provider: null,
    model: null,
    http_requests: 0,
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    duration_ms: 0,
    outcome: 'ok',
  };
}

/** The signal's timer can run a moment after `at`, and a bounded lock wait can end there. */
function expired(deadline: RefreshDeadline): boolean {
  return deadline.signal.aborted || performance.now() >= deadline.at;
}

/** Any error as a code. Its message is dropped: it can quote PR or provider text. */
function toFailure(err: unknown, deadline: RefreshDeadline): BriefFailure {
  if (err instanceof BriefFailure) return err;
  if (err instanceof BriefTooLargeError) return new BriefFailure('request_too_large');
  if (err instanceof InvalidStructuredOutputError) return new BriefFailure('invalid_answer');
  if (expired(deadline) || isLockTimeout(err) || (err as Error | null)?.name === 'TimeoutError') {
    return new BriefFailure('timeout');
  }
  if (err instanceof ProviderRequestError) return new BriefFailure('provider_error');
  return new BriefFailure('internal_error');
}

/** The view from what the save saw, for when it cannot be read again. */
function fromOutcome({ brief, pull }: Outcome, refreshed: boolean): PrBriefView {
  const reasons = briefStaleReasons(brief.meta, {
    filesHeadSha: pull.filesHeadSha,
    headSha: pull.headSha,
    promptVersion: BRIEF_PROMPT_VERSION,
    fingerprint: brief.meta.fingerprint,
  });
  return {
    state: 'ready',
    brief,
    stale: reasons.length > 0,
    stale_reasons: reasons,
    intent_available: false,
    snapshot_sha: pull.filesHeadSha,
    snapshot_refreshed: refreshed,
  };
}
