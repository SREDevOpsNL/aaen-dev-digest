import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { TEST_DATABASE_URL } from '../src/db/disposable.js';
import { loadConfig, RATE_LIMIT_MAX_DEFAULT } from '../src/platform/config.js';

/**
 * The global limit (120/min) is off under NODE_ENV=test, so only a stack run
 * in development mode shows it. In the 2026-10-24 simulation the X3 checks,
 * previews and the runner's 1/s polls exceeded it: polls and a pre-dispatch
 * check got 429. An experiment stack is loopback-only, so loopback is exempt
 * there; outside experiment mode the limit is unchanged.
 */
const EXPERIMENT = {
  DEVDIGEST_EXPERIMENT_STACK_ID: 'hw2f-rate0001', DEVDIGEST_EXPERIMENT_PROVIDER: 'deepinfra/fp8', DEVDIGEST_EXPERIMENT_MODEL: 'deepseek/deepseek-v4-flash',
  DEVDIGEST_EXPERIMENT_MAX_OUTPUT_TOKENS: '16000', DEVDIGEST_EXPERIMENT_PRICE_INPUT: '0.00000009', DEVDIGEST_EXPERIMENT_PRICE_OUTPUT: '0.00000018',
};
type Probe = { method?: 'GET' | 'POST'; url?: string; routeLimit?: number };
async function statuses(env: Record<string, string>, n: number, remoteAddress = '127.0.0.1', probe: Probe = {}) {
  const app = await buildApp({ config: loadConfig({ NODE_ENV: 'development', LOG_LEVEL: 'silent', DATABASE_URL: TEST_DATABASE_URL, ...env } as NodeJS.ProcessEnv) });
  try {
    // A route with no database work, registered like any module route, so the global limit covers it.
    const config = probe.routeLimit === undefined ? {} : { rateLimit: { max: probe.routeLimit, timeWindow: '1 minute' } };
    app.get('/__rate-probe', { config }, async () => ({ ok: true }));
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const res = await app.inject({ method: probe.method ?? 'GET', url: probe.url ?? '/__rate-probe', remoteAddress, ...(probe.method === 'POST' ? { payload: {} } : {}) });
      out.push(res.statusCode);
    }
    return out;
  } finally {
    await app.close();
  }
}

describe('rate limit on an experiment stack', () => {
  it('experiment mode: 150 loopback calls in a minute are never refused with 429', async () => {
    expect((await statuses(EXPERIMENT, 150)).filter((s) => s === 429)).toHaveLength(0);
  }, 60_000);

  it('experiment mode: a non-loopback client is still limited', async () => {
    expect((await statuses(EXPERIMENT, 125, '10.0.0.5')).filter((s) => s === 429).length).toBeGreaterThan(0);
  }, 60_000);

  it('outside experiment mode the limit is unchanged (loopback too)', async () => {
    const s = await statuses({}, 125);
    expect(s.slice(0, 120).filter((x) => x === 429)).toHaveLength(0);
    expect(s.slice(120).every((x) => x === 429)).toBe(true);
  }, 60_000);

  // @fastify/rate-limit copies the global allowList into every route with its
  // own `config.rateLimit`, so a plain loopback check would lift those limits too.
  it('experiment mode: a route with its own limit keeps it for loopback', async () => {
    const s = await statuses(EXPERIMENT, 6, '127.0.0.1', { routeLimit: 3 });
    expect(s).toEqual([200, 200, 200, 429, 429, 429]);
  }, 60_000);

  it('experiment mode: the paid dispatch POST /experiments/runs keeps its 10 per minute for loopback', async () => {
    // An empty body fails validation (422), which runs after the limiter, so no run is ever started.
    const s = await statuses(EXPERIMENT, 12, '127.0.0.1', { method: 'POST', url: '/experiments/runs' });
    expect(s.slice(0, 10).filter((x) => x === 429)).toHaveLength(0);
    expect(s.slice(10)).toEqual([429, 429]);
  }, 60_000);
});

/**
 * The e2e stacks run the whole browser suite from one client address; a
 * production build makes enough calls to pass 120 a minute (PR #109's CI run
 * got 429 on flow 15). DEVDIGEST_RATE_LIMIT_MAX raises the global limit there
 * only; the default and per-route limits are unchanged.
 */
describe('DEVDIGEST_RATE_LIMIT_MAX', () => {
  it('defaults to 120 when unset or empty', () => {
    expect(RATE_LIMIT_MAX_DEFAULT).toBe(120);
    expect(loadConfig({ NODE_ENV: 'development' } as NodeJS.ProcessEnv).rateLimitMax).toBe(120);
    expect(loadConfig({ NODE_ENV: 'development', DEVDIGEST_RATE_LIMIT_MAX: '' } as NodeJS.ProcessEnv).rateLimitMax).toBe(120);
  });

  it.each(['0', '-5', '1.5', 'abc', '99999999999999999999'])('falls back to 120 with one warning for %j', (raw) => {
    const config = loadConfig({ NODE_ENV: 'development', DEVDIGEST_RATE_LIMIT_MAX: raw } as NodeJS.ProcessEnv);
    expect(config.rateLimitMax).toBe(120);
    expect(config.configWarnings.filter((w) => w.includes('DEVDIGEST_RATE_LIMIT_MAX'))).toHaveLength(1);
  });

  it('a lower value limits a client sooner', async () => {
    expect(await statuses({ DEVDIGEST_RATE_LIMIT_MAX: '5' }, 7)).toEqual([200, 200, 200, 200, 200, 429, 429]);
  }, 60_000);

  it('a higher value lets 150 calls in a minute through', async () => {
    expect((await statuses({ DEVDIGEST_RATE_LIMIT_MAX: '1000' }, 150)).filter((s) => s === 429)).toHaveLength(0);
  }, 60_000);

  it('a route with its own limit keeps it under a raised global limit', async () => {
    const s = await statuses({ DEVDIGEST_RATE_LIMIT_MAX: '1000' }, 6, '127.0.0.1', { routeLimit: 3 });
    expect(s).toEqual([200, 200, 200, 429, 429, 429]);
  }, 60_000);
});
