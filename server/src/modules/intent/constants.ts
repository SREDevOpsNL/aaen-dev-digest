/** Per-request classifier timeout: each provider HTTP request is aborted after this. */
export const INTENT_TIMEOUT_MS = 30_000;
/**
 * Extra margin for the whole derivation's deadline (loading the diff and retries
 * included, so a slow load leaves the classifier less time). At the deadline the service aborts the in-flight request, not just stops waiting.
 */
export const INTENT_TIMEOUT_MARGIN_MS = 5_000;
/**
 * How long loading the diff may wait for git, which fetches from GitHub, inside
 * the same deadline. After this the stored patches are used.
 */
export const INTENT_GIT_TIMEOUT_MS = 10_000;
/** How long to wait for the linked issue, which is read before that deadline starts. */
export const INTENT_ISSUE_TIMEOUT_MS = 10_000;
/** One structured-output retry; a slow or failing classifier must not delay reviews for long. */
export const INTENT_MAX_RETRIES = 1;
/** Generation endpoints can bill a model call; GET never does. */
export const INTENT_RATE_LIMIT = { max: 10, timeWindow: '1 minute' } as const;
