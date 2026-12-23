import { describe, it, expect, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';

/**
 * No-DB route smoke tests via app.inject(). `/health` and the validation/error
 * envelope don't touch the database (postgres-js connects lazily), so these run
 * without Docker. DB-backed routes are covered in integration.test.ts.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('routes (no DB)', () => {
  it('GET /health → ok', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('GET /health/ready → 503 {ready:false} when the database is unreachable', async () => {
    // The test DATABASE_URL is a closed loopback port, so `select 1` fails fast.
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ ready: false });
    await app.close();
  });

  it('POST /settings/test-connection (github) returns structured ConnTestResult', async () => {
    const app = await buildApp({
      config,
      overrides: { github: new MockGitHubClient({ login: 'octocat' }) },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'github' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.provider).toBe('github');
    expect(body.ok).toBe(true);
    expect(body.message).toContain('octocat');
    await app.close();
  });

  it('POST /settings/test-connection (openai) uses injected LLM listModels', async () => {
    const app = await buildApp({
      config,
      overrides: {
        llm: { openai: new MockLLMProvider('openai', { models: [{ id: 'gpt-4.1', provider: 'openai' }] }) },
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'openai' },
    });
    expect(res.json().ok).toBe(true);
    await app.close();
  });

  it('returns 422 structured error on invalid body', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'not-a-provider' },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
    await app.close();
  });

  it('rejects malformed skill config and ambiguous link operations before DB access', async () => {
    const app = await buildApp({ config });
    const invalidSkill = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: '   ', description: '', type: 'executable', body: '' },
    });
    expect(invalidSkill.statusCode).toBe(422);

    const spoofedSource = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: {
        name: 'Not really community-authored',
        description: '',
        type: 'custom',
        source: 'community',
        body: 'Text only.',
      },
    });
    expect(spoofedSource.statusCode).toBe(422);

    const ambiguousLink = await app.inject({
      method: 'POST',
      url: '/agents/00000000-0000-0000-0000-000000000000/skills',
      payload: {
        skill_ids: [],
        skill_id: '00000000-0000-0000-0000-000000000001',
      },
    });
    expect(ambiguousLink.statusCode).toBe(422);
    await app.close();
  });
});
