import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import v8 from 'node:v8';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { InvalidStructuredOutputError } from '@devdigest/shared';
import { OpenRouterProvider } from '../src/llm/openrouter.js';

/** What the loopback provider answers to every request. */
type Reply = { status: number; body: unknown; headers?: Record<string, string> } | 'hang' | 'stall';

const BODY_MARKER = 'PROVIDER-BODY-MARKER';

v8.setFlagsFromString('--expose-gc');
const collectGarbage = vm.runInNewContext('gc') as () => void;

let server: Server | undefined;
let requests: string[] = [];
/** Resolves when a request's connection closes. */
let closed: Promise<void>;

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

async function loopback(reply: Reply): Promise<string> {
  requests = [];
  let onClose: () => void;
  closed = new Promise<void>((resolve) => (onClose = resolve));
  server = createServer((req, res: ServerResponse) => {
    res.on('close', () => onClose());
    requests.push(`${req.method} ${req.url}`);
    req.resume();
    if (reply === 'hang') return;
    if (reply === 'stall') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"id":');
      return;
    }
    res.writeHead(reply.status, { 'content-type': 'application/json', 'retry-after-ms': '1', ...reply.headers });
    res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body));
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

const answer = (content: string): Reply => ({
  status: 200,
  body: {
    id: 'gen-1',
    choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 11, completion_tokens: 7, cost: 0.002 },
  },
});

const failing = (status: number): Reply => ({
  status,
  body: { error: { message: BODY_MARKER, metadata: { raw: BODY_MARKER } } },
});

const request = (extra: { timeoutMs?: number } = {}) => ({
  model: 'vendor/model',
  schema: z.object({ ok: z.boolean() }),
  schemaName: 'Result',
  messages: [{ role: 'user' as const, content: 'return json' }],
  ...extra,
});

// AC-72: the counts of an ordinary call before the single-request mode existed.
describe('OpenRouter: an ordinary call keeps its repair and resend behaviour', () => {
  it.each([
    { outcome: 'a valid answer', reply: answer('{"ok":true}'), count: 1 },
    { outcome: 'fenced JSON', reply: answer('```json\n{"ok":true}\n```'), count: 1 },
    { outcome: 'an invalid answer', reply: answer('not json'), count: 3 },
    { outcome: '429', reply: failing(429), count: 3 },
    { outcome: '500', reply: failing(500), count: 3 },
  ])('$outcome: $count request(s)', async ({ reply, count }) => {
    const provider = new OpenRouterProvider('test-key', { baseURL: await loopback(reply) });
    await provider.completeStructured(request()).catch(() => undefined);
    expect(requests).toHaveLength(count);
  });

  it('no answer in time: 3 requests (the SDK resends a timeout)', async () => {
    const provider = new OpenRouterProvider('test-key', { baseURL: await loopback('hang') });
    // Long enough for each request to arrive on a loaded machine.
    await expect(provider.completeStructured(request({ timeoutMs: 2_000 }))).rejects.toThrow();
    expect(requests).toHaveLength(3);
  }, 40_000);
});

/** Run one single-request call; report the HTTP requests and what was thrown. */
async function single(reply: Reply, extra: { timeoutMs?: number; signal?: AbortSignal } = {}) {
  const baseURL = await loopback(reply);
  let estimates = 0;
  let notified = 0;
  const provider = new OpenRouterProvider('test-key', {
    baseURL,
    estimateCost: () => {
      estimates += 1;
      return 1;
    },
  });
  const call = provider.completeStructured({
    ...request(),
    ...extra,
    singleRequest: { onHttpRequest: () => (notified += 1) },
  });
  const outcome = await call.then(
    (result) => ({ result, error: undefined }),
    (error: unknown) => ({ result: undefined, error }),
  );
  // Long enough for a resend to arrive: the SDK's own backoff here is 1 ms.
  await new Promise((resolve) => setTimeout(resolve, 50));
  return { ...outcome, notified, estimates: () => estimates };
}

/** Everything a log of this error could show. */
const shown = (error: unknown) =>
  `${String(error)} ${JSON.stringify(error)} ${inspect(error, { depth: 5 })}`;

describe('OpenRouter: a single-request call (AC-70, AC-71)', () => {
  it.each([
    { outcome: 'invalid JSON', reply: answer(`no ${BODY_MARKER}`), error: 'InvalidStructuredOutputError' },
    { outcome: 'fenced JSON', reply: answer('```json\n{"ok":true}\n```'), error: 'InvalidStructuredOutputError' },
    { outcome: 'wrapped JSON', reply: answer('Here: {"ok":true}'), error: 'InvalidStructuredOutputError' },
    { outcome: 'JSON of another shape', reply: answer(`{"ok":"${BODY_MARKER}"}`), error: 'InvalidStructuredOutputError' },
    { outcome: '429', reply: failing(429), error: 'ProviderRequestError' },
    { outcome: '500', reply: failing(500), error: 'ProviderRequestError' },
    { outcome: 'a 200 with only an error', reply: { status: 200, body: { error: { message: BODY_MARKER } } } as Reply, error: 'ProviderRequestError' },
    { outcome: 'a body that is not JSON', reply: { status: 200, body: `{${BODY_MARKER}` } as Reply, error: 'ProviderRequestError' },
    { outcome: 'a redirect', reply: { status: 307, body: '', headers: { location: '/elsewhere' } } as Reply, error: 'ProviderRequestError' },
  ])('$outcome: fails after one request, with no provider text', async ({ reply, error }) => {
    const run = await single(reply);
    expect((run.error as Error).name).toBe(error);
    expect(shown(run.error)).not.toContain(BODY_MARKER);
    expect(requests).toEqual(['POST /chat/completions']);
    expect(run.notified).toBe(1);
  });

  // Node 22: once the headers are in and the request object is collected,
  // `fetch` no longer aborts the body by itself. So garbage is collected all
  // along, and the server must see the connection close.
  describe.each([
    { outcome: 'no answer', reply: 'hang' as Reply },
    { outcome: 'headers, then a stalled body', reply: 'stall' as Reply },
  ])('$outcome, while garbage is collected', ({ reply }) => {
    let collector: NodeJS.Timeout;
    beforeEach(() => {
      collector = setInterval(collectGarbage, 20);
    });
    afterEach(() => clearInterval(collector));

    it('fails at the deadline with a TimeoutError and closes the connection', async () => {
      // Long enough for the request to arrive on a loaded machine.
      const run = await single(reply, { timeoutMs: 2_000 });
      expect((run.error as Error).name).toBe('TimeoutError');
      expect(requests).toHaveLength(1);
      await closed;
    }, 20_000);

    it("fails with the caller's reason when the caller aborts, and closes the connection", async () => {
      const controller = new AbortController();
      const reason = new Error('deadline of the brief');
      requests = [];
      const running = single(reply, { signal: controller.signal });
      await vi.waitFor(() => expect(requests).toHaveLength(1), { timeout: 10_000 });
      // Time for the headers to reach the client and for some collections.
      await new Promise((resolve) => setTimeout(resolve, 300));
      controller.abort(reason);
      expect((await running).error).toBe(reason);
      expect(requests).toHaveLength(1);
      await closed;
    }, 20_000);
  });

  it('sends nothing when the signal has already fired', async () => {
    const run = await single(answer('{"ok":true}'), { signal: AbortSignal.abort(new Error('late')) });
    expect((run.error as Error).message).toBe('late');
    expect(requests).toHaveLength(0);
    expect(run.notified).toBe(0);
  });

  it('keeps usage and cost on a refused answer', async () => {
    const run = await single(answer('nope'));
    expect((run.error as InvalidStructuredOutputError).usage).toEqual({
      tokensIn: 11,
      tokensOut: 7,
      providerCostUsd: 0.002,
    });
  });

  it('returns a valid answer with the provider cost and never estimates', async () => {
    const run = await single(answer('{"ok":true}'));
    expect(run.result).toMatchObject({
      data: { ok: true },
      tokensIn: 11,
      tokensOut: 7,
      providerCostUsd: 0.002,
      costUsd: 0.002,
      attempts: 1,
    });
    expect(run.estimates()).toBe(0);
    expect(requests).toHaveLength(1);
  });
});
