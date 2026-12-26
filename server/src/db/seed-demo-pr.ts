/**
 * Demo data of PR #482 (SPEC-07 AC-100 to AC-102): a patch for each stored file
 * and a PR Brief, so the brief and its line links can be tried without a key.
 * Every text is invented; the Stripe key is an obviously fake value that no key
 * scanner matches.
 */
import type { Risk, BriefFocusItem } from '@devdigest/shared';

/** The new-file patch of the limiter: 84 added lines. */
const RATELIMIT_LINES = [
  "import type { FastifyReply, FastifyRequest } from 'fastify';",
  "import { config } from '../config';",
  '',
  '/** A token bucket per client, kept in memory. */',
  'interface Bucket {',
  '  tokens: number;',
  '  updatedAt: number;',
  '}',
  '',
  'const buckets = new Map<string, Bucket>();',
  '',
  'export interface RateLimitOptions {',
  '  windowMs: number;',
  '  max: number;',
  '  burst: number;',
  '}',
  '',
  'export const defaultOptions: RateLimitOptions = {',
  '  windowMs: config.rateLimitWindowMs,',
  '  max: config.rateLimitMax,',
  '  burst: config.rateLimitBurst,',
  '};',
  '',
  '/** Who the request counts against. */',
  'export function clientKey(req: FastifyRequest): string {',
  "  const forwarded = req.headers['x-forwarded-for'];",
  "  if (typeof forwarded === 'string') {",
  "    return forwarded.split(',')[0]!.trim();",
  '  }',
  '  return req.ip;',
  '}',
  '',
  'function refill(bucket: Bucket, options: RateLimitOptions, now: number): void {',
  '  const elapsed = now - bucket.updatedAt;',
  '  const added = (elapsed / options.windowMs) * options.max;',
  '  bucket.tokens = Math.min(options.max + options.burst, bucket.tokens + added);',
  '  bucket.updatedAt = now;',
  '}',
  '',
  '/** Take one token; false when the client has none left. */',
  'export function take(',
  '  key: string,',
  '  options: RateLimitOptions = defaultOptions,',
  '  now: number = Date.now(),',
  '): boolean {',
  '  let bucket = buckets.get(key);',
  '  if (!bucket) {',
  '    bucket = { tokens: options.max + options.burst, updatedAt: now };',
  '    buckets.set(key, bucket);',
  '  }',
  '  refill(bucket, options, now);',
  '  if (bucket.tokens < 1) {',
  '    return false;',
  '  }',
  '  bucket.tokens -= 1;',
  '  return true;',
  '}',
  '',
  '/** Seconds until the next token is available. */',
  'export function retryAfter(key: string, options: RateLimitOptions = defaultOptions): number {',
  '  const bucket = buckets.get(key);',
  '  if (!bucket || bucket.tokens >= 1) {',
  '    return 0;',
  '  }',
  '  const missing = 1 - bucket.tokens;',
  '  return Math.ceil((missing / options.max) * (options.windowMs / 1000));',
  '}',
  '',
  'export function rateLimit(options: RateLimitOptions = defaultOptions) {',
  '  return async (req: FastifyRequest, reply: FastifyReply) => {',
  '    const key = clientKey(req);',
  '    if (take(key, options)) {',
  '      return;',
  '    }',
  '    reply',
  '      .code(429)',
  "      .header('Retry-After', String(retryAfter(key, options)))",
  "      .send({ error: 'rate_limited' });",
  '    return reply;',
  '  };',
  '}',
  '',
  '/** Test hook: forget every bucket. */',
  'export const resetBuckets = () => buckets.clear();',
];

const RATELIMIT_PATCH = [`@@ -0,0 +1,${RATELIMIT_LINES.length} @@`, ...RATELIMIT_LINES.map((l) => `+${l}`)].join('\n');

/** A blank context line is one space, written so that no editor strips it. */
const BLANK = ' ';

/** +31 -6 in two hunks. */
const WEBHOOKS_PATCH = `@@ -1,4 +1,7 @@
 import type { FastifyInstance } from 'fastify';
+import { rateLimit } from '../../middleware/ratelimit';
+import { config } from '../../config';
+import { verifySignature } from './signature';
 import { events } from '../../events';
 import { log } from '../../log';
${BLANK}
@@ -12,9 +15,31 @@ export async function webhooks(app: FastifyInstance) {
   const route = '/webhooks/payments';
${BLANK}
-  app.post(route, async (req, reply) => {
-    const event = req.body as PaymentEvent;
-    await events.publish(event.type, event);
-    log.info({ type: event.type }, 'webhook');
-    reply.code(200).send();
-  });
+  const limit = rateLimit({
+    windowMs: config.rateLimitWindowMs,
+    max: config.rateLimitMax,
+    burst: config.rateLimitBurst,
+  });
+
+  app.post(route, { preHandler: limit }, async (req, reply) => {
+    const signature = req.headers['stripe-signature'];
+    if (typeof signature !== 'string') {
+      reply.code(400).send({ error: 'missing_signature' });
+      return reply;
+    }
+    if (!verifySignature(req.body, signature, config.stripeKey)) {
+      reply.code(400).send({ error: 'bad_signature' });
+      return reply;
+    }
+
+    const event = req.body as PaymentEvent;
+    if (!event.type) {
+      reply.code(400).send({ error: 'bad_event' });
+      return reply;
+    }
+
+    await events.publish(event.type, event);
+    log.info({ type: event.type, id: event.id }, 'webhook');
+    reply.code(200).send({ received: true });
+    return reply;
+  });
 }`;

/** +4 -0: line 12 is the fake key. */
const CONFIG_PATCH = `@@ -9,4 +9,8 @@ export const config = {
   port: 3000,
   databaseUrl: process.env.DATABASE_URL,
+  rateLimitWindowMs: 60_000,
+  stripeKey: 'sk_live_xxx',
+  rateLimitMax: 100,
+  rateLimitBurst: 20,
   redisUrl: process.env.REDIS_URL,
 };`;

/** +7 -2: shows lines 45 to 52. */
const USERS_PATCH = `@@ -44,5 +44,10 @@ export async function listUsers(db: Database, page: Page) {
   const users = await db.users.list(page);
-  const orders = await db.orders.forUsers(users.map((u) => u.id));
-  return users.map((u) => ({ ...u, orders: orders.get(u.id) ?? [] }));
+  const result = [];
+  for (const user of users) {
+    // One query per user.
+    const orders = await db.orders.forUser(user.id);
+    result.push({ ...user, orders });
+  }
+  return result;
 }
${BLANK}`;

/** The stored files of the demo PR, in the order the seed inserts them. */
export const DEMO_FILES = [
  { path: 'src/middleware/ratelimit.ts', additions: 84, deletions: 0, patch: RATELIMIT_PATCH },
  { path: 'src/api/public/webhooks.ts', additions: 31, deletions: 6, patch: WEBHOOKS_PATCH },
  { path: 'src/config.ts', additions: 4, deletions: 0, patch: CONFIG_PATCH },
  { path: 'src/api/users.ts', additions: 7, deletions: 2, patch: USERS_PATCH },
];

/** What the demo brief says. It obeys the same rules as a generated one. */
export const DEMO_BRIEF: { summary: string; risks: Risk[]; review_focus: BriefFocusItem[] } = {
  summary:
    'Adds a token-bucket rate limiter to the public API endpoints to stop abuse by unauthenticated clients. The payment configuration changes too, which the description does not mention.',
  risks: [
    {
      kind: 'security',
      title: 'Payment configuration changes without being declared',
      explanation:
        'src/config.ts changes payment settings in a pull request about rate limiting. Check that no secret value is committed.',
      severity: 'high',
      file_refs: ['src/config.ts'],
    },
    {
      kind: 'reliability',
      title: 'Limits may not hold across instances',
      explanation:
        'A limiter that keeps its counters in one process allows more requests when several instances serve the API.',
      severity: 'medium',
      file_refs: ['src/middleware/ratelimit.ts', 'src/api/public/webhooks.ts'],
    },
    {
      kind: 'performance',
      title: 'The user list may slow down under load',
      explanation: 'The user list endpoint changes as well. Check how many queries it makes for one page.',
      severity: 'medium',
      file_refs: ['src/api/users.ts'],
    },
  ],
  review_focus: [
    { file: 'src/config.ts', line: 12, reason: 'A payment key setting: confirm that no real secret is committed.' },
    { file: 'src/middleware/ratelimit.ts', line: 26, reason: 'How a client is identified decides who is limited.' },
    { file: 'src/api/public/webhooks.ts', line: 23, reason: 'The public webhook now runs behind the limiter.' },
    { file: 'src/api/users.ts', line: 48, reason: 'A query inside a loop over the users.' },
  ],
};
