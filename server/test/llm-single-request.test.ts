import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import v8 from 'node:v8';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { Container } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import type { Db } from '../src/db/client.js';

/** What the loopback provider answers to every request. */
type Reply = { status: number; body: unknown; headers?: Record<string, string> } | 'hang' | 'stall';

const BODY_MARKER = 'PROVIDER-BODY-MARKER';

v8.setFlagsFromString('--expose-gc');
const collectGarbage = vm.runInNewContext('gc') as () => void;

async function loopback(reply: Reply) {
  const requests: string[] = [];
  let onClose: () => void;
  /** Resolves when a request's connection closes. */
  const closed = new Promise<void>((resolve) => (onClose = resolve));
  const server: Server = createServer((req, res: ServerResponse) => {
    res.on('close', () => onClose());
    requests.push(`${req.method} ${req.url}`);
    req.resume();
    if (reply === 'hang') return;
    if (reply === 'stall') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"id":');
      return;
    }
    res.writeHead(reply.status, {
      'content-type': 'application/json',
      // Honoured by both SDKs: keeps their own resends short.
      'retry-after-ms': '1',
      ...reply.headers,
    });
    res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    closed,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

const failing = (status: number): Reply => ({
  status,
  body: { error: { message: BODY_MARKER, type: 'server_error' } },
});

const openaiAnswer = (content: string): Reply => ({
  status: 200,
  body: {
    id: 'chatcmpl-1',
    choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 11, completion_tokens: 7 },
  },
});

const anthropicAnswer = (input: unknown): Reply => ({
  status: 200,
  body: {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude',
    content: [{ type: 'tool_use', id: 'toolu_1', name: 'Result', input }],
    stop_reason: 'tool_use',
    usage: { input_tokens: 11, output_tokens: 7 },
  },
});

const structured = (extra: { timeoutMs?: number; signal?: AbortSignal; singleRequest?: { onHttpRequest?: () => void } } = {}) => ({
  model: 'gpt-4.1',
  schema: z.object({ ok: z.boolean() }),
  schemaName: 'Result',
  messages: [{ role: 'user' as const, content: 'return json' }],
  ...extra,
});

const providers = [
  {
    name: 'OpenAI',
    env: 'OPENAI_BASE_URL',
    path: '/v1',
    make: () => new OpenAIProvider('test-key'),
    valid: openaiAnswer('{"ok":true}'),
    invalid: openaiAnswer(`not json ${BODY_MARKER}`),
  },
  {
    name: 'Anthropic',
    env: 'ANTHROPIC_BASE_URL',
    path: '',
    make: () => new AnthropicProvider('test-key'),
    valid: anthropicAnswer({ ok: true }),
    invalid: anthropicAnswer({ ok: BODY_MARKER }),
  },
];

describe.each(providers)('$name adapter', ({ env, path, make, valid, invalid }) => {
  let srv: Awaited<ReturnType<typeof loopback>>;
  const previous = process.env[env];
  afterEach(async () => {
    if (previous === undefined) delete process.env[env];
    else process.env[env] = previous;
    await srv?.close();
  });

  async function provider(reply: Reply) {
    srv = await loopback(reply);
    process.env[env] = `${srv.url}${path}`; // read by the SDK constructor
    return make();
  }

  // AC-72: these are the counts of an ordinary call before the single-request
  // mode existed. 12 = 4 attempts of `withRetry`, each sent 3 times by the SDK.
  describe('an ordinary call keeps its repair and resend behaviour', () => {
    it.each([
      { outcome: 'a valid answer', reply: () => valid, requests: 1 },
      { outcome: 'an invalid answer', reply: () => invalid, requests: 3 },
      { outcome: '429', reply: () => failing(429), requests: 12 },
      { outcome: '500', reply: () => failing(500), requests: 12 },
    ])('$outcome: $requests request(s)', async ({ reply, requests }) => {
      const llm = await provider(reply());
      await llm.completeStructured(structured()).catch(() => undefined);
      expect(srv.requests).toHaveLength(requests);
    }, 20_000);

    it('no answer in time: 1 request', async () => {
      const llm = await provider('hang');
      await expect(llm.completeStructured(structured({ timeoutMs: 2_000 }))).rejects.toThrow();
      expect(srv.requests).toHaveLength(1);
    }, 20_000);
  });
});

const shown = (error: unknown) => `${String(error)} ${JSON.stringify(error)} ${inspect(error, { depth: 5 })}`;

describe.each(providers)('$name adapter: a single-request call (AC-70, AC-71)', ({ name, env, path, make, valid, invalid }) => {
  let srv: Awaited<ReturnType<typeof loopback>>;
  const previous = process.env[env];
  afterEach(async () => {
    if (previous === undefined) delete process.env[env];
    else process.env[env] = previous;
    await srv?.close();
  });

  async function single(reply: Reply, extra: { timeoutMs?: number; signal?: AbortSignal } = {}) {
    srv = undefined!; // the caller-abort case waits for this run's server
    srv = await loopback(reply);
    process.env[env] = `${srv.url}${path}`;
    let notified = 0;
    const outcome = await make()
      .completeStructured(structured({ ...extra, singleRequest: { onHttpRequest: () => (notified += 1) } }))
      .then(
        (result) => ({ result, error: undefined }),
        (error: unknown) => ({ result: undefined, error }),
      );
    // Long enough for a resend to arrive: `retry-after-ms` is 1.
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { ...outcome, notified };
  }

  // Fenced or embedded JSON: what an ordinary call repairs, this mode refuses.
  const wrapped =
    name === 'OpenAI'
      ? [
          { outcome: 'fenced JSON', reply: openaiAnswer('```json\n{"ok":true}\n```') },
          { outcome: 'wrapped JSON', reply: openaiAnswer('Here: {"ok":true}') },
        ]
      : [
          { outcome: 'a tool input that is a JSON string', reply: anthropicAnswer('{"ok":true}') },
          { outcome: 'a tool input that is fenced JSON', reply: anthropicAnswer('```json\n{"ok":true}\n```') },
        ];

  it.each([
    { outcome: 'an invalid answer', reply: invalid, error: 'InvalidStructuredOutputError' },
    ...wrapped.map((w) => ({ ...w, error: 'InvalidStructuredOutputError' })),
    { outcome: '429', reply: failing(429), error: 'ProviderRequestError' },
    { outcome: '500', reply: failing(500), error: 'ProviderRequestError' },
    { outcome: 'a body that is not JSON', reply: { status: 200, body: `{${BODY_MARKER}` } as Reply, error: 'ProviderRequestError' },
    { outcome: 'a redirect', reply: { status: 307, body: '', headers: { location: '/elsewhere' } } as Reply, error: 'ProviderRequestError' },
  ])('$outcome: fails after one request, with no provider text', async ({ reply, error }) => {
    const run = await single(reply);
    expect((run.error as Error).name).toBe(error);
    expect(shown(run.error)).not.toContain(BODY_MARKER);
    expect(srv.requests).toHaveLength(1);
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
      expect(srv.requests).toHaveLength(1);
      await srv.closed;
    }, 20_000);

    it("fails with the caller's reason when the caller aborts, and closes the connection", async () => {
      const controller = new AbortController();
      const reason = new Error('deadline of the brief');
      const running = single(reply, { signal: controller.signal });
      await vi.waitFor(() => expect(srv?.requests).toHaveLength(1), { timeout: 10_000 });
      // Time for the headers to reach the client and for some collections.
      await new Promise((resolve) => setTimeout(resolve, 300));
      controller.abort(reason);
      expect((await running).error).toBe(reason);
      expect(srv.requests).toHaveLength(1);
      await srv.closed;
    }, 20_000);
  });

  it('keeps the usage of a refused answer', async () => {
    const run = await single(invalid);
    expect(run.error).toMatchObject({ usage: { tokensIn: 11, tokensOut: 7, providerCostUsd: null } });
  });

  it('returns a valid answer without a cost estimate', async () => {
    const run = await single(valid);
    expect(run.result).toMatchObject({
      data: { ok: true },
      tokensIn: 11,
      tokensOut: 7,
      providerCostUsd: null,
      costUsd: null,
      attempts: 1,
    });
    expect(srv.requests).toHaveLength(1);
  });
});

describe('a single-request call through the container', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('OpenRouter: one request and no model-list lookup', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (input: unknown) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify(
          String(input).endsWith('/models')
            ? { data: [] }
            : { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } },
        ),
        { headers: { 'content-type': 'application/json' } },
      );
    });
    const container = new Container(loadConfig({}), {} as Db, {
      secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'test-key' }),
    });
    const llm = await container.llm('openrouter');
    await llm.completeStructured(structured({ singleRequest: {} }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(urls).toEqual(['https://openrouter.ai/api/v1/chat/completions']);

    // Positive control: the price lookup an estimate starts is seen by this stub.
    container.priceBook.estimate('vendor/model', 1, 1);
    await vi.waitFor(() => expect(urls).toContain('https://openrouter.ai/api/v1/models'));
  });

  it('the mock provider reports one request, and only in this mode', async () => {
    const llm = new MockLLMProvider('openai', { structured: { ok: true } });
    let notified = 0;
    await llm.completeStructured(structured({ singleRequest: { onHttpRequest: () => (notified += 1) } }));
    await llm.completeStructured(structured());
    expect(notified).toBe(1);

    const bad = new MockLLMProvider('openai', { structured: { ok: 'no' } });
    await expect(bad.completeStructured(structured({ singleRequest: {} }))).rejects.toMatchObject({
      name: 'InvalidStructuredOutputError',
    });
  });
});
