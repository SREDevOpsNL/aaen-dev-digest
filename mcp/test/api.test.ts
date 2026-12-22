import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiClient, ApiError, CancelledError } from '../src/api.js';
import { BASE, fakeApi, fastify404, networkError, notFound, ok, tooMany } from './helpers.js';

const Thing = z.object({ id: z.string() });

async function errorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    return error as ApiError;
  }
  throw new Error('expected a rejection');
}

describe('ApiClient', () => {
  it('parses a 2xx body against the contract', async () => {
    const { api } = fakeApi({ 'GET /things/1': ok({ id: '1', extra: true }) });
    await expect(api.get('/things/1', Thing)).resolves.toEqual({ id: '1' });
  });

  it('tells a missing resource (DevDigest envelope) from a missing route (Fastify 404)', async () => {
    const { api } = fakeApi({ 'GET /a': notFound('Pull request not found'), 'GET /b': fastify404() });
    const missing = await errorOf(api.get('/a', Thing));
    expect(missing).toMatchObject({ kind: 'not_found', status: 404, code: 'not_found', message: 'Pull request not found' });
    const route = await errorOf(api.get('/b', Thing));
    expect(route.kind).toBe('route_missing');
    expect(route.message).toMatch(/does not exist on this DevDigest server version/);
  });

  it('classifies 429 and other statuses', async () => {
    const { api } = fakeApi({
      'GET /limited': tooMany(),
      'GET /broken': () => new Response(JSON.stringify({ error: { code: 'internal_error', message: 'boom' } }), { status: 500 }),
    });
    expect((await errorOf(api.get('/limited', Thing))).kind).toBe('rate_limited');
    expect(await errorOf(api.get('/broken', Thing))).toMatchObject({ kind: 'http', status: 500, message: 'DevDigest API answered 500: boom' });
  });

  it('reports an unreachable API with the command that starts it', async () => {
    const { api } = fakeApi({ 'GET /x': networkError() });
    const error = await errorOf(api.get('/x', Thing));
    expect(error.kind).toBe('unreachable');
    expect(error.message).toContain('./scripts/dev.sh');
    expect(error.message).toContain(BASE);
  });

  it('gives each request its own time limit', async () => {
    const hanging = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as typeof fetch;
    const api = new ApiClient({ baseUrl: BASE, fetch: hanging, timeoutMs: 20 });
    expect((await errorOf(api.get('/slow', Thing))).kind).toBe('timeout');
  });

  it('turns a client cancellation into CancelledError, not an API error', async () => {
    const controller = new AbortController();
    const hanging = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        controller.abort();
      })) as typeof fetch;
    const api = new ApiClient({ baseUrl: BASE, fetch: hanging });
    await expect(api.get('/x', Thing, { signal: controller.signal })).rejects.toBeInstanceOf(CancelledError);
  });

  it('classifies a body that fails after the headers as unreachable, not as an unexpected error', async () => {
    const broken = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new TypeError('socket reset'));
        },
      }),
      { status: 200 },
    );
    const { api } = fakeApi({ 'GET /x': () => broken });
    expect((await errorOf(api.get('/x', Thing))).kind).toBe('unreachable');
  });

  it('refuses to follow a redirect', async () => {
    let init: RequestInit | undefined;
    const api = new ApiClient({
      baseUrl: BASE,
      fetch: (async (_: unknown, i?: RequestInit) => {
        init = i;
        return new Response(null, { status: 307, headers: { location: 'https://evil.example/' } });
      }) as typeof fetch,
    });
    const error = await errorOf(api.get('/x', Thing));
    expect(init?.redirect).toBe('manual');
    expect(error).toMatchObject({ kind: 'http', status: 307 });
    expect(error.message).toMatch(/does not follow redirects/);
  });

  it('rejects a body that does not match the contract', async () => {
    const { api } = fakeApi({ 'GET /x': ok({ nope: 1 }) });
    expect((await errorOf(api.get('/x', Thing))).kind).toBe('invalid_response');
  });
});
