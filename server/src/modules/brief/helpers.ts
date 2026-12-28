import { createHash } from 'node:crypto';
import { PrBrief, type BriefCut, type BriefInput, type BriefInputs, type BriefStaleReason } from '@devdigest/shared';
import { BRIEF_INPUT_REASONS } from './constants.js';

/** Pure rules of the PR Brief: fingerprint, freshness and what was cut. */

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A hash of the title, description and file list with added and deleted counts. */
export function briefFingerprint(input: {
  title: string;
  body: string | null | undefined;
  files: readonly { path: string; additions: number; deletions: number }[];
}): string {
  const files = input.files
    .map((f) => [f.path, f.additions, f.deletions] as const)
    .sort((a, b) => byCodeUnit(a[0], b[0]) || a[1] - b[1] || a[2] - b[2]);
  return createHash('sha256')
    .update(JSON.stringify({ title: input.title, body: input.body ?? '', files }))
    .digest('hex');
}

/** The stored document as a brief, or null when there is none or it is not a valid one. */
export function readStoredBrief(json: unknown): PrBrief | null {
  const parsed = PrBrief.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** Why a brief no longer matches the PR; empty when fresh (AC-90). */
export function briefStaleReasons(
  meta: PrBrief['meta'],
  current: { filesHeadSha: string | null; headSha: string; promptVersion: number; fingerprint: string },
): BriefStaleReason[] {
  const reasons: BriefStaleReason[] = [];
  if (meta.snapshot_sha !== current.filesHeadSha) reasons.push('snapshot_changed');
  if (meta.snapshot_sha !== current.headSha) reasons.push('head_changed');
  if (meta.prompt_version !== current.promptVersion) reasons.push('prompt_changed');
  if (meta.fingerprint !== current.fingerprint) reasons.push('context_changed');
  return reasons;
}

/** An input as gathered, then as the token budget left it. */
function afterBudget<T extends BriefInput>(input: T, part: BriefCut['part'], cuts: readonly BriefCut[]): T {
  if (input.status !== 'used' && input.status !== 'partial') return input;
  const own = cuts.filter((cut) => cut.part === part);
  if (own.length === 0) return input;
  const gone = own.some((cut) => cut.action === 'omitted' && cut.item === null);
  return {
    ...input,
    status: gone ? 'missing' : 'partial',
    reason: gone ? BRIEF_INPUT_REASONS.overBudget : (input.reason ?? BRIEF_INPUT_REASONS.overBudget),
  };
}

/**
 * The stored `inputs` and `cuts`: what was gathered, what the budget then cut,
 * and which documents were sent. `documentsNotUsed` counts the documents the
 * loader could not use (missing, too large, empty, not text).
 */
export function finalInputs(
  gathered: Omit<BriefInputs, 'documents'> & { documents: BriefInput },
  engine: { cuts: readonly BriefCut[]; documents: readonly string[] },
  documentsNotUsed: number,
): { inputs: BriefInputs; cuts: BriefCut[] } {
  const skippedByEngine = engine.cuts
    .filter((cut) => cut.part === 'documents')
    .reduce((sum, cut) => sum + (cut.count ?? 0), 0);
  const skipped = documentsNotUsed + skippedByEngine;
  const cuts: BriefCut[] = engine.cuts.filter((cut) => cut.part !== 'documents');
  if (skipped > 0) cuts.push({ part: 'documents', action: 'skipped', item: 'documents', count: skipped });

  let documents = gathered.documents;
  if (skipped > 0 && (documents.status === 'used' || documents.status === 'partial')) {
    documents = {
      status: engine.documents.length ? 'partial' : 'missing',
      reason: BRIEF_INPUT_REASONS.documentsSkipped,
    };
  }
  return {
    cuts,
    inputs: {
      files: gathered.files,
      intent: afterBudget(gathered.intent, 'intent', engine.cuts),
      blast: afterBudget(gathered.blast, 'blast', engine.cuts),
      issue: afterBudget(gathered.issue, 'issue', engine.cuts),
      documents: { ...documents, sent: [...engine.documents] },
    },
  };
}

/**
 * A copy that Postgres `jsonb` accepts: it holds neither NUL nor a lone
 * surrogate, and a model's answer may contain both.
 */
export function storableJson<T>(value: T): T {
  if (typeof value === 'string') return value.replace(/[\u0000\p{Surrogate}]/gu, '\uFFFD') as T;
  if (Array.isArray(value)) return value.map((item) => storableJson(item)) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, storableJson(item)])) as T;
}
