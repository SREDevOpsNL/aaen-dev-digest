import type { z } from 'zod';
import { log } from './log.js';

/**
 * A small HTTP client for the DevDigest API. It is the only way this package
 * reaches DevDigest: no server module, database or adapter is imported.
 *
 * Every request has its own time limit. Errors are classified so that each
 * tool can name the next step, and every response is parsed against the
 * shared contract before a tool sees it.
 */

export type ApiErrorKind =
  | 'unreachable' // network error: the API is not running
  | 'timeout' // this request took longer than its own limit
  | 'not_found' // 404 with the DevDigest envelope: the resource is missing
  | 'route_missing' // 404 without the envelope: the route is missing on this server version
  | 'rate_limited' // 429
  | 'http' // any other non-2xx
  | 'invalid_response'; // 2xx whose body does not match the contract

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** The MCP client cancelled the call. Not an API failure: stop quietly. */
export class CancelledError extends Error {
  override name = 'CancelledError';
  constructor() {
    super('The call was cancelled by the client');
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  /** Per-request limit in milliseconds. */
  timeoutMs?: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export const REQUEST_TIMEOUT_MS = 10_000;

interface ErrorEnvelope {
  error?: { code?: unknown; message?: unknown } | string;
}

export class ApiClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  get<S extends z.ZodTypeAny>(path: string, schema: S, options: RequestOptions = {}): Promise<z.output<S>> {
    return this.request('GET', path, undefined, schema, options);
  }

  post<S extends z.ZodTypeAny>(
    path: string,
    body: unknown,
    schema: S,
    options: RequestOptions = {},
  ): Promise<z.output<S>> {
    return this.request('POST', path, body, schema, options);
  }

  private async request<S extends z.ZodTypeAny>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    schema: S,
    options: RequestOptions,
  ): Promise<z.output<S>> {
    if (options.signal?.aborted) throw new CancelledError();
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

    let response: Response;
    let text: string;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: body === undefined ? { accept: 'application/json' } : {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        // Never follow a redirect: the loopback guard checked only the configured URL.
        redirect: 'manual',
      });
      // Read the body inside the same guard: a stalled or reset body is a
      // timeout or a lost response, exactly like a failure before the headers.
      text = await response.text();
    } catch (error) {
      if (options.signal?.aborted) throw new CancelledError();
      if (timeout.aborted) {
        log('warn', 'api request timed out', { method, path });
        throw new ApiError('timeout', `${method} ${path} took longer than ${this.timeoutMs / 1000} s`);
      }
      log('warn', 'api unreachable', { method, path, cause: (error as Error)?.name });
      throw new ApiError(
        'unreachable',
        `The DevDigest API is not reachable at ${this.baseUrl}. Start it with ./scripts/dev.sh, ` +
          'or point DEVDIGEST_API_URL at it.',
      );
    }

    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (response.status >= 300 && response.status < 400) {
      log('warn', 'api redirect refused', { method, path, status: response.status });
      throw new ApiError('http', `DevDigest API answered ${response.status} (a redirect); devdigest-mcp does not follow redirects.`, response.status);
    }
    if (!response.ok) throw classify(method, path, response.status, json);

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      log('error', 'api response did not match the contract', {
        method,
        path,
        issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      throw new ApiError(
        'invalid_response',
        `${method} ${path} returned a response this tool does not understand. ` +
          'The DevDigest server and devdigest-mcp may be different versions.',
      );
    }
    return parsed.data;
  }
}

function classify(method: string, path: string, status: number, json: unknown): ApiError {
  const envelope = json as ErrorEnvelope | undefined;
  const error = envelope && typeof envelope.error === 'object' ? envelope.error : undefined;
  const code = typeof error?.code === 'string' ? error.code : undefined;
  const message = typeof error?.message === 'string' ? error.message : undefined;

  log('warn', 'api error', { method, path, status, code });

  if (status === 404) {
    // DevDigest's own 404s carry {error:{code:"not_found"}}. Fastify's default
    // 404 for an unknown route has a string `error` and no code.
    if (code === 'not_found') return new ApiError('not_found', message ?? 'Not found', status, code);
    return new ApiError(
      'route_missing',
      `${method} ${path.replace(/[0-9a-f-]{36}/gi, ':id')} does not exist on this DevDigest server version. ` +
        'Update DevDigest to a version that has it.',
      status,
    );
  }
  if (status === 429) {
    return new ApiError('rate_limited', 'The DevDigest API rate limit was reached. Wait a minute and try again.', status, code);
  }
  return new ApiError('http', `DevDigest API answered ${status}${message ? `: ${message}` : ''}`, status, code);
}
