/**
 * resilience primitives: timeouts on every external call + retry with
 * exponential backoff on transient failures (rate-limit / 5xx).
 */

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Operation timed out after ${ms}ms`);
    this.name = 'TimeoutError';
  }
}

export async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  if (!ms || ms <= 0) return p;
  let handle: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    handle = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(handle!);
  }
}

/**
 * `withTimeout` that also cancels the work: `fn` receives a signal that aborts
 * at the deadline or when `parent` aborts, so the underlying request stops
 * instead of running on unobserved. The caller still gets a `TimeoutError` at
 * the deadline even if `fn` ignores the signal.
 */
export async function withAbortableTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  ms: number,
  parent?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parent!.reason);
  if (parent?.aborted) controller.abort(parent.reason);
  else parent?.addEventListener('abort', onParentAbort, { once: true });
  let handle: ReturnType<typeof setTimeout> | undefined;
  try {
    const work = fn(controller.signal);
    if (!ms || ms <= 0) return await work;
    const timeout = new Promise<never>((_, reject) => {
      handle = setTimeout(() => {
        const err = new TimeoutError(ms);
        reject(err);
        controller.abort(err);
      }, ms);
    });
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(handle);
    parent?.removeEventListener('abort', onParentAbort);
  }
}

export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Decide whether an error is retryable (rate-limit / 5xx by default). */
  isRetryable?: (err: unknown) => boolean;
  onRetry?: (attempt: number, err: unknown) => void;
  /** When it fires, no further attempt starts and the backoff wait ends. */
  signal?: AbortSignal;
}

/**
 * Stop awaiting `work` when `signal` fires: rejects with the signal's reason.
 * The work itself is not cancelled here. Without a signal, returns `work`.
 */
export function untilAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    void work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
}

function defaultIsRetryable(err: unknown): boolean {
  const status =
    (err as { status?: number })?.status ??
    (err as { statusCode?: number })?.statusCode ??
    (err as { response?: { status?: number } })?.response?.status;
  if (typeof status === 'number') return status === 429 || status >= 500;
  // network-ish errors
  const code = (err as { code?: string })?.code;
  return code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ENOTFOUND';
}

export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const retries = opts.retries ?? 3;
  const base = opts.baseDelayMs ?? 250;
  const max = opts.maxDelayMs ?? 8000;
  const isRetryable = opts.isRetryable ?? defaultIsRetryable;

  let lastErr: unknown;
  const signal = opts.signal;
  for (let attempt = 0; attempt <= retries; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn();
    } catch (err) {
      // Before the status: an aborted request can carry a retryable one (500).
      signal?.throwIfAborted();
      lastErr = err;
      if (attempt === retries || !isRetryable(err)) break;
      opts.onRetry?.(attempt + 1, err);
      const delay = Math.min(max, base * 2 ** attempt) + Math.random() * base;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await untilAborted(new Promise<void>((r) => (timer = setTimeout(r, delay))), signal);
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw lastErr;
}
