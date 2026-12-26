import type { BriefErrorCode } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';

/** Every failure of a generation: a code and a fixed text, never an error's own message. */
const FAILURES: Record<BriefErrorCode | 'internal_error', { status: number; message: string }> = {
  files_not_loaded: { status: 409, message: 'No changed files are loaded for this PR' },
  snapshot_not_agreeing: {
    status: 409,
    message: "The PR's files could not be matched to its latest commit",
  },
  freshness_not_confirmed: {
    status: 409,
    message: 'It could not be confirmed that the brief matches the stored files',
  },
  no_api_key: { status: 422, message: 'No API key is configured for the brief model' },
  request_too_large: { status: 422, message: 'The PR is too large for the brief request' },
  rate_limited: { status: 429, message: 'Too many brief generations, try again in a minute' },
  provider_error: { status: 502, message: 'The model provider request failed' },
  invalid_answer: { status: 502, message: 'The model answer was not usable' },
  timeout: { status: 504, message: 'The brief generation took too long' },
  internal_error: { status: 500, message: 'The brief could not be generated' },
};

export type BriefFailureCode = keyof typeof FAILURES;

/**
 * Why a generation failed. It can be shared by requests that joined one
 * generation; each turns it into its own `BriefError`.
 */
export class BriefFailure extends Error {
  constructor(
    readonly code: BriefFailureCode,
    readonly provider?: string,
  ) {
    super(code);
    this.name = 'BriefFailure';
  }
}

/** `error.details` carries `snapshot_refreshed`, and the provider when a key is missing. */
export class BriefError extends AppError {
  constructor(failure: BriefFailure, snapshotRefreshed: boolean) {
    const { status, message } = FAILURES[failure.code];
    super(
      failure.code,
      failure.provider ? `No API key is configured for ${failure.provider}` : message,
      status,
      { snapshot_refreshed: snapshotRefreshed, ...(failure.provider ? { provider: failure.provider } : {}) },
    );
  }
}
