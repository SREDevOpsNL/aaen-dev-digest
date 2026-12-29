/**
 * The Generate rate limit (SPEC-07 AC-11): 10 a minute per client. The limiter
 * is off under NODE_ENV=test, so it is exercised in development mode.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('PR Brief rate limit (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [pr] = await pg.handle.db.select().from(t.pullRequests);
    prId = pr!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function posts(nodeEnv: 'development' | 'test', n: number) {
    const llm = new MockLLMProvider('openai', { structured: { summary: 'S.', risks: [], review_focus: [] } });
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: nodeEnv, LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        secrets: new MockSecretsProvider({}),
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        llm: { openai: llm },
      },
    });
    try {
      const responses = [];
      for (let i = 0; i < n; i++) {
        responses.push(await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` }));
      }
      const read = await app.inject({ url: `/pulls/${prId}/brief` });
      return { responses, read, calls: llm.calls.length };
    } finally {
      await app.close();
    }
  }

  it('refuses the 11th generation in a minute without a model request', async () => {
    const { responses, read, calls } = await posts('development', 11);

    expect(responses.slice(0, 10).map((r) => r.statusCode)).toEqual(Array(10).fill(200));
    expect(responses[10]!.statusCode).toBe(429);
    expect(responses[10]!.json().error).toEqual({
      code: 'rate_limited',
      message: 'Too many brief generations, try again in a minute',
      details: { snapshot_refreshed: false },
    });
    expect(calls).toBe(10);
    // Reading is not limited by it.
    expect(read.statusCode).toBe(200);
  });

  it('is off under NODE_ENV=test', async () => {
    const { responses, calls } = await posts('test', 12);
    expect(responses.map((r) => r.statusCode)).toEqual(Array(12).fill(200));
    expect(calls).toBe(12);
  });
});
