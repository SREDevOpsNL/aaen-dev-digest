import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

// ---- Intent Layer (L03) ----
// The classifier answers "why was this PR opened?" from bounded evidence. Its
// raw output is validated before anyone sees it: every cited line must be one
// the model was actually shown. Citations prove presence, not correctness.

/** A cited range in the sampled diff excerpts (`new` = head side, `old` = base side). */
export const IntentEvidenceRef = z.object({
  file: z.string(),
  side: z.enum(['new', 'old']),
  start_line: z.number().int(),
  end_line: z.number().int(),
});
export type IntentEvidenceRef = z.infer<typeof IntentEvidenceRef>;

export const IntentConfidence = z.enum(['low', 'medium', 'high']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const IntentPoint = z.object({
  statement: z.string(),
  evidence: z.array(IntentEvidenceRef),
});
export type IntentPoint = z.infer<typeof IntentPoint>;

export const IntentDiscrepancy = z.object({
  kind: z.enum(['unsupported_claim', 'undeclared_change']),
  statement: z.string(),
  evidence: z.array(IntentEvidenceRef),
});
export type IntentDiscrepancy = z.infer<typeof IntentDiscrepancy>;

/** What the classifier model returns (structured output). */
export const IntentAnalysisRaw = z.object({
  /** What the author claims (title, description, linked issue); empty when nothing is claimed. */
  claimed_purpose: z.string(),
  /** What the evidence supports, each point with citations into the sampled excerpts. */
  supported_points: z.array(IntentPoint),
  discrepancies: z.array(IntentDiscrepancy),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
  confidence: IntentConfidence,
});
export type IntentAnalysisRaw = z.infer<typeof IntentAnalysisRaw>;

export const UnverifiedStatement = z.object({
  statement: z.string(),
  origin: z.enum(['supported_point', 'discrepancy']),
  reason: z.enum(['no_citation', 'file_not_sampled', 'lines_not_sampled', 'invalid_range']),
});
export type UnverifiedStatement = z.infer<typeof UnverifiedStatement>;

/** Validated analysis — what reviewers, traces and the UI receive. Never filled by the model. */
export const IntentAnalysis = IntentAnalysisRaw.extend({
  unverified_statements: z.array(UnverifiedStatement),
});
export type IntentAnalysis = z.infer<typeof IntentAnalysis>;

/** Size of the evidence the classifier saw, for display and the trace. */
export const IntentEvidenceStats = z.object({
  files_listed: z.number().int(),
  files_excerpted: z.number().int(),
  truncated: z.boolean(),
  invalid_citations: z.number().int(),
});
export type IntentEvidenceStats = z.infer<typeof IntentEvidenceStats>;

export const IntentStaleReason = z.enum(['head_changed', 'context_changed', 'prompt_changed', 'legacy']);
export type IntentStaleReason = z.infer<typeof IntentStaleReason>;

/**
 * `GET /pulls/:id/intent` — the PR-level cached intent. `missing` means nothing
 * has been generated yet; `failed` / `skipped_no_key` only appear when no valid
 * analysis exists (a failed recompute keeps the previous analysis and reports
 * `last_error` instead).
 */
export const PrIntentView = z.object({
  pr_id: z.string(),
  state: z.enum(['missing', 'ready', 'failed', 'skipped_no_key']),
  stale: z.boolean(),
  stale_reasons: z.array(IntentStaleReason),
  analysis: IntentAnalysis.nullable(),
  head_sha: z.string().nullable(),
  current_head_sha: z.string(),
  linked_issue: z.object({ number: z.number().int(), title: z.string() }).nullable(),
  evidence: IntentEvidenceStats.nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  derived_at: z.string().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  /** Provider-reported cost of the derivation shown; null when unknown, 0 when reported as zero. */
  provider_cost_usd: z.number().nonnegative().nullable(),
  last_error: z.string().nullable(),
  last_attempt_at: z.string().nullable(),
});
export type PrIntentView = z.infer<typeof PrIntentView>;

/**
 * The exact intent a review run used, copied into its immutable trace. A later
 * Recompute changes the PR cache, never this snapshot. Classifier cost here is
 * shared pre-work for the batch (`attribution: 'shared'`): it is not part of
 * the run's own cost, and aggregators must dedupe by `derivation_id`.
 */
export const IntentRunSnapshot = z.object({
  /** `cache` = reused, `derived` = generated for this batch, `none` = reviewed without intent. */
  source: z.enum(['cache', 'derived', 'none']),
  /** `superseded`: a newer derivation won the cache, so this run used no intent rather than a stale one. */
  status: z.enum(['used', 'skipped_no_key', 'failed', 'not_started', 'superseded']),
  derivation_id: z.string().nullable(),
  head_sha: z.string().nullable(),
  prompt_version: z.number().int().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  derived_at: z.string().nullable(),
  analysis: IntentAnalysis.nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  provider_cost_usd: z.number().nonnegative().nullable(),
  error: z.string().nullable(),
  attribution: z.literal('shared'),
});
export type IntentRunSnapshot = z.infer<typeof IntentRunSnapshot>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Blast Radius route (L04, specs/05-blast-radius.md) ----
// GET /pulls/:id/blast-radius. Read from the repo-intel index only: no LLM,
// no GitHub, no clone. Extends BlastRadius so a later PR Brief can reuse it.

export const BlastRadiusReason = z.enum(['flag_off', 'no_data', 'index_failed', 'index_partial', 'no_pr_files', 'stale_pr_files']);
export type BlastRadiusReason = z.infer<typeof BlastRadiusReason>;

export const BlastRadiusCaller = BlastCaller.extend({
  /** The caller lives in test code; test callers are listed after the others. */
  is_test: z.boolean(),
});
export type BlastRadiusCaller = z.infer<typeof BlastRadiusCaller>;

export const BlastRadiusDownstream = DownstreamImpact.extend({
  /** Declaring (changed) file of `symbol`, so equal names in two files stay apart. */
  file: z.string(),
  callers: z.array(BlastRadiusCaller),
  /** Direct callers before the per-symbol cap. */
  callers_total: z.number().int().nonnegative(),
});
export type BlastRadiusDownstream = z.infer<typeof BlastRadiusDownstream>;

export const BlastRadiusTotals = z.object({
  symbols: z.number().int().nonnegative(),
  callers: z.number().int().nonnegative(),
  test_callers: z.number().int().nonnegative(),
  caller_files: z.number().int().nonnegative(),
  endpoints: z.number().int().nonnegative(),
});
export type BlastRadiusTotals = z.infer<typeof BlastRadiusTotals>;

export const BlastRadiusIndex = z.object({
  status: z.enum(['full', 'partial', 'degraded', 'failed']),
  sha: z.string(),
  updated_at: z.string(),
});
export type BlastRadiusIndex = z.infer<typeof BlastRadiusIndex>;

export const BlastRadiusResponse = BlastRadius.extend({
  downstream: z.array(BlastRadiusDownstream),
  /** Endpoints in direct (non-test) caller files. */
  endpoints_affected: z.array(z.string()),
  /** Endpoints declared in changed files: file-level, the handler may be unchanged. */
  endpoints_in_changed_files: z.array(z.string()),
  /** Counts before any cap. */
  totals: BlastRadiusTotals,
  /** A cap removed callers. */
  truncated: z.boolean(),
  /** Changed source files with no index entry (added, vendored or skipped). */
  files_not_indexed: z.array(z.string()),
  /** The PR has more files than DevDigest stores for it. */
  pr_files_incomplete: z.boolean(),
  index: BlastRadiusIndex.nullable(),
  degraded: z.boolean(),
  reason: BlastRadiusReason.nullable(),
  /** Server time spent answering, in milliseconds. */
  elapsed_ms: z.number().nonnegative(),
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'wiring', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- Composed PR Brief (pr_brief.json), SPEC-07 ----

/** What the model returns (structured output); checked before it is stored. */
export const PrBriefAnswer = z.object({
  summary: z.string(),
  risks: z.array(Risk),
  review_focus: z.array(z.object({ file: z.string(), line: z.number().int(), reason: z.string() })),
});
export type PrBriefAnswer = z.infer<typeof PrBriefAnswer>;

/** A stored Review focus item: a PR file, a line of its patch and why to read it. */
export const BriefFocusItem = z.object({
  file: z.string().min(1),
  line: z.number().int().positive(),
  reason: z.string().min(1),
});
export type BriefFocusItem = z.infer<typeof BriefFocusItem>;

/** `partial`: used, but not complete. `none`: there was nothing to use. */
export const BriefInputStatus = z.enum(['used', 'partial', 'missing', 'none']);
export type BriefInputStatus = z.infer<typeof BriefInputStatus>;

export const BriefInput = z.object({
  status: BriefInputStatus,
  /** A code saying why the input is partial or missing; never free text. */
  reason: z.string().nullable(),
});
export type BriefInput = z.infer<typeof BriefInput>;

export const BriefInputs = z.object({
  /** Files DevDigest holds for the PR, out of the number the PR has. */
  files: z.object({ loaded: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
  intent: BriefInput,
  blast: BriefInput,
  issue: BriefInput,
  /** `sent`: repository paths of the documents that went into the request. */
  documents: BriefInput.extend({ sent: z.array(z.string()) }),
});
export type BriefInputs = z.infer<typeof BriefInputs>;

/** One input, or part of one, that did not go into the request whole. */
export const BriefCut = z.object({
  part: z.enum(['title', 'description', 'issue', 'intent', 'blast', 'files', 'documents']),
  action: z.enum(['shortened', 'omitted', 'skipped']),
  /** What was cut, when a part holds several kinds of items (e.g. `callers`). */
  item: z.string().nullable(),
  /** How many items were left out; null for shortened text. */
  count: z.number().int().positive().nullable(),
});
export type BriefCut = z.infer<typeof BriefCut>;

export const BriefOmissionReason = z.enum([
  'blank_title',
  'blank_reason',
  'no_files',
  'unknown_file',
  'duplicate',
  'ambiguous_line',
  'no_usable_line',
  'over_limit',
]);
export type BriefOmissionReason = z.infer<typeof BriefOmissionReason>;

/** How many items of the model's answer were removed, by reason. */
export const BriefOmission = z.object({
  target: z.enum(['risk', 'risk_file', 'focus']),
  reason: BriefOmissionReason,
  count: z.number().int().positive(),
});
export type BriefOmission = z.infer<typeof BriefOmission>;

export const PrBriefMeta = z.object({
  snapshot_sha: z.string(),
  prompt_version: z.number().int(),
  fingerprint: z.string(),
  started_at: z.string(),
  finished_at: z.string(),
  provider: z.string(),
  model: z.string(),
  tokens_in: z.number().int().nonnegative(),
  tokens_out: z.number().int().nonnegative(),
  /** Provider-reported USD cost; null when the provider reported none. */
  cost_usd: z.number().nonnegative().nullable(),
  inputs: BriefInputs,
  cuts: z.array(BriefCut),
  omitted: z.array(BriefOmission),
  /** Seeded demo data, not the answer of a model. */
  demo: z.boolean(),
});
export type PrBriefMeta = z.infer<typeof PrBriefMeta>;

export const PrBrief = z.object({
  summary: z.string().min(1),
  risks: z.array(Risk),
  review_focus: z.array(BriefFocusItem),
  /** Not stored: Intent and Blast Radius are live cards, PR history is not built. */
  intent: Intent.optional(),
  blast: BlastRadius.optional(),
  history: PrHistory.optional(),
  meta: PrBriefMeta,
});
export type PrBrief = z.infer<typeof PrBrief>;

export const BriefStaleReason = z.enum(['snapshot_changed', 'head_changed', 'prompt_changed', 'context_changed']);
export type BriefStaleReason = z.infer<typeof BriefStaleReason>;

/** `GET` and `POST /pulls/:id/brief`. */
export const PrBriefView = z.object({
  state: z.enum(['missing', 'ready']),
  brief: PrBrief.nullable(),
  stale: z.boolean(),
  stale_reasons: z.array(BriefStaleReason),
  /** The brief was generated without a fresh intent and one is fresh now. */
  intent_available: z.boolean(),
  snapshot_sha: z.string().nullable(),
  /** The stored PR snapshot was replaced while answering this request. */
  snapshot_refreshed: z.boolean(),
});
export type PrBriefView = z.infer<typeof PrBriefView>;

/** `error.code` of a failed generation; `error.details.snapshot_refreshed` comes with it. */
export const BriefErrorCode = z.enum([
  'files_not_loaded',
  'snapshot_not_agreeing',
  'freshness_not_confirmed',
  'no_api_key',
  'request_too_large',
  'rate_limited',
  'provider_error',
  'invalid_answer',
  'timeout',
  'internal_error',
]);
export type BriefErrorCode = z.infer<typeof BriefErrorCode>;
