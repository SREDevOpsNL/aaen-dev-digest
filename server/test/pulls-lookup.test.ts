import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/**
 * `GET /repos/:id/pulls/:number` parameter validation. Zod rejects bad params
 * before the handler runs, so these never touch the database. The lookup
 * itself is covered in pulls-lookup.it.test.ts.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const REPO = '00000000-0000-4000-8000-000000000001';

describe('GET /repos/:id/pulls/:number params (no DB)', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp({ config });
  });
  afterAll(async () => {
    await app.close();
  });

  it.each([
    ['a non-uuid repo id', '/repos/not-a-uuid/pulls/3'],
    ['a non-numeric PR number', `/repos/${REPO}/pulls/abc`],
    ['PR number 0', `/repos/${REPO}/pulls/0`],
    ['a negative PR number', `/repos/${REPO}/pulls/-3`],
    ['a fractional PR number', `/repos/${REPO}/pulls/3.5`],
  ])('rejects %s with 422', async (_label, url) => {
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: { code: expect.any(String) } });
  });
});
