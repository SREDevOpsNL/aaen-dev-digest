/** Limits and codes of the PR Brief (SPEC-07). */

/** The whole of one request: snapshot refresh, inputs, the model call and the save. */
export const BRIEF_TIMEOUT_MS = 60_000;
/** The one read of the linked issue. */
export const BRIEF_ISSUE_TIMEOUT_MS = 10_000;
/** A document larger than the whole documents part can never be sent. */
export const BRIEF_DOCUMENT_TOKENS = 3_000;
/** Generate bills a model call; GET never does. */
export const BRIEF_RATE_LIMIT = { max: 10, timeWindow: '1 minute' } as const;

/**
 * `meta.inputs.*.reason`: why an input is missing or partial. Codes only; the
 * client maps each to a text.
 */
export const BRIEF_INPUT_REASONS = {
  /** intent: none was derived yet. */
  intentNotGenerated: 'not_generated',
  /** intent: the last derivation failed and none is cached. */
  intentFailed: 'failed',
  /** intent: the cached one no longer matches the PR. */
  intentStale: 'stale',
  /** intent: its provider had no API key. */
  intentNoApiKey: 'no_api_key',
  /** blast: indexing is off. */
  blastFlagOff: 'flag_off',
  /** blast: the repository is not indexed. */
  blastNoData: 'no_data',
  /** blast: the last index run did not complete. */
  blastIndexFailed: 'index_failed',
  /** blast (partial): the index is partial. */
  blastIndexPartial: 'index_partial',
  /** issue: the description closes more than one issue. */
  issueSeveral: 'several_issues',
  /** issue: the read took longer than its limit. */
  issueTimeout: 'timeout',
  /** issue: no GitHub token is configured. */
  issueNoToken: 'no_token',
  /** issue: GitHub did not return it. */
  issueUnreadable: 'unreadable',
  /** documents: the repository clone cannot be read. */
  documentsClone: 'clone_unavailable',
  /** documents: some or all did not fit, or could not be used. */
  documentsSkipped: 'skipped',
  /** any input: shortened or left out to fit the token budget. */
  overBudget: 'over_budget',
  /** any input: reading it failed for another reason. */
  error: 'error',
} as const;
