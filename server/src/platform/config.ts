import 'dotenv/config';
import { z } from 'zod';
import { homedir } from 'node:os';
import { join, isAbsolute, resolve } from 'node:path';

/**
 * Central, zod-validated environment config. Loaded once at startup.
 *
 * NOTE: secret keys (OPENAI/ANTHROPIC/OPENROUTER/GITHUB_TOKEN) are deliberately
 * NOT in this schema. Feature code must access secrets through SecretsProvider,
 * never via process.env or AppConfig — the SecretsProvider is the one chokepoint
 * that reads process.env directly (see adapters/secrets/local.ts). Listing them
 * here would be dead config that never reaches AppConfig.
 */
const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default('postgres://devdigest:devdigest@localhost:5432/devdigest'),
  // Memory/RAG embeddings run on OpenAI (text-embedding-3-small, 1536-dim — the
  // pgvector columns are locked to that). Default OFF so the app makes ZERO
  // OpenAI requests; set EMBEDDINGS_ENABLED=true to turn memory retrieval on.
  EMBEDDINGS_ENABLED: z.string().optional(),
  // repo-intel facade (Tier 1). Default ON — reviews get repo skeleton +
  // callers context. Set REPO_INTEL_ENABLED=false to opt out, in which case
  // every consumer degrades to ripgrep-identical behavior (acceptance #10).
  // Note: even when on, sections only populate once the repo is indexed; an
  // unindexed repo degrades gracefully. Per-agent override: agents.repo_intel.
  REPO_INTEL_ENABLED: z.string().optional(),
  // Project Context token budgets (L05). Read as strings: an invalid value must
  // fall back to the defaults with a warning, never stop the server.
  DEVDIGEST_CONTEXT_TOTAL_TOKENS: z.string().optional(),
  DEVDIGEST_CONTEXT_DOC_TOKENS: z.string().optional(),
  // Global API rate limit per client per minute. Read as a string: an invalid
  // value falls back to the default with a warning. Raised only by the e2e
  // stacks, whose whole browser suite shares one client address.
  DEVDIGEST_RATE_LIMIT_MAX: z.string().optional(),
  API_PORT: z.coerce.number().int().default(3001),
  WEB_PORT: z.coerce.number().int().default(3000),
  DEVDIGEST_CLONE_DIR: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // `.env` (and .env.example) ship `LOG_LEVEL=` empty; an empty string is not a
  // valid enum member, so coerce '' → undefined to fall through to the default.
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
});

export type AppConfig = {
  databaseUrl: string;
  apiPort: number;
  /**
   * Interface the API listens on: `0.0.0.0` normally, and loopback only
   * (`EXPERIMENT_API_HOST`) in experiment mode, whose runner and UI reach it at
   * 127.0.0.1. Not configurable, so an experiment stack cannot be exposed.
   */
  apiHost: string;
  webPort: number;
  /** Absolute path where repos are cloned (~/.devdigest/workspace by default). */
  cloneDir: string;
  /** Absolute path to the writable secrets store (BYO keys from the UI). */
  secretsPath: string;
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  /** Allowed CORS origin for the Next.js dev server. */
  webOrigin: string;
  /** Whether memory/RAG embeddings (OpenAI) are enabled. Default false. */
  embeddingsEnabled: boolean;
  /**
   * Whether the repo-intel facade (Tier 1: phantom-gate, callers-in-prompt) is
   * active. Default ON — set REPO_INTEL_ENABLED=false to opt out, in which case
   * every facade method returns its degraded result (`[]`) so consumers behave
   * EXACTLY like the ripgrep-only baseline.
   */
  repoIntelEnabled: boolean;
  /**
   * HW2 controlled-experiment mode, or null (the default). Set only on a
   * disposable experiment stack (`scripts/e2e.sh --serve`); see
   * `docs/plans/HW2-experiment-operator-guide.md`.
   */
  experiment: ExperimentConfig | null;
  /** Project Context token budgets of a review run (L05). */
  projectContext: ProjectContextBudget;
  /** Global API rate limit, requests per client per minute (default 120). */
  rateLimitMax: number;
  /** Ignored settings, logged once at startup. */
  configWarnings: string[];
};

export interface ProjectContextBudget {
  totalTokens: number;
  perDocumentTokens: number;
}

/** Project Context budgets when no valid override is set (SPEC-06 AC-44). */
export const PROJECT_CONTEXT_DEFAULTS: Readonly<ProjectContextBudget> = { totalTokens: 8000, perDocumentTokens: 4000 };
/** Room kept for the model's answer when a context length bounds the budget (AC-43). */
/** Default global API rate limit, requests per client per minute. */
export const RATE_LIMIT_MAX_DEFAULT = 120;

/** An unset or empty value means the default; anything but a positive integer adds one warning. */
function loadRateLimitMax(raw: string | undefined): { max: number; warning: string | null } {
  if (raw === undefined || raw === '') return { max: RATE_LIMIT_MAX_DEFAULT, warning: null };
  const value = /^[1-9]\d*$/.test(raw) ? Number(raw) : NaN;
  if (Number.isSafeInteger(value)) return { max: value, warning: null };
  return {
    max: RATE_LIMIT_MAX_DEFAULT,
    warning: `DEVDIGEST_RATE_LIMIT_MAX must be a positive integer; using the default ${RATE_LIMIT_MAX_DEFAULT}`,
  };
}

export const PROJECT_CONTEXT_OUTPUT_CAP_TOKENS = 8000;
/** Safety margin for the same calculation (AC-43). */
export const PROJECT_CONTEXT_MARGIN_TOKENS = 1000;

/**
 * Both budgets come from the environment or both from the defaults: a value that
 * is not a positive integer, or a per-document budget above the total, adds one
 * warning. An unset or empty variable means its default.
 */
function loadProjectContextBudget(
  totalRaw: string | undefined,
  perDocumentRaw: string | undefined,
): { budget: ProjectContextBudget; warning: string | null } {
  const parse = (raw: string | undefined, fallback: number): number | null => {
    if (raw === undefined || raw === '') return fallback;
    const value = /^[1-9]\d*$/.test(raw) ? Number(raw) : NaN;
    return Number.isSafeInteger(value) ? value : null;
  };
  const totalTokens = parse(totalRaw, PROJECT_CONTEXT_DEFAULTS.totalTokens);
  const perDocumentTokens = parse(perDocumentRaw, PROJECT_CONTEXT_DEFAULTS.perDocumentTokens);
  if (totalTokens !== null && perDocumentTokens !== null && perDocumentTokens <= totalTokens) {
    return { budget: { totalTokens, perDocumentTokens }, warning: null };
  }
  return {
    budget: { ...PROJECT_CONTEXT_DEFAULTS },
    warning:
      'DEVDIGEST_CONTEXT_TOTAL_TOKENS and DEVDIGEST_CONTEXT_DOC_TOKENS must be positive integers with the ' +
      `per-document budget at most the total; using the defaults ${PROJECT_CONTEXT_DEFAULTS.totalTokens} and ` +
      `${PROJECT_CONTEXT_DEFAULTS.perDocumentTokens}`,
  };
}

/** Frozen experiment settings; every field comes from DEVDIGEST_EXPERIMENT_* variables. */
export interface ExperimentConfig {
  /** Disposable stack identity, e.g. `hw2f-1a2b3c4d`; the runner must see the same id. */
  stackId: string;
  /** The one OpenRouter routing slug (`provider.order` and `provider.only`). */
  provider: string;
  /** Expected serving-provider display name; null until exploration freezes it. */
  providerName: string | null;
  /** The requested model slug; the chat response's `model` echoes it. */
  model: string;
  /**
   * The served model version OpenRouter's own records name (router
   * `selected.model`, generation `model`, each response's `model_permaslug`),
   * e.g. `deepseek/deepseek-v4-flash-20260423`; null until exploration freezes it.
   */
  servedModel: string | null;
  maxOutputTokens: number;
  /** Frozen prices: USD per input token, per output token, per request. */
  prices: { input: number; output: number; request: number };
  /** Generation-metadata polling, or null to skip the lookup. */
  generationLookup: { attempts: number; delayMs: number } | null;
  /**
   * The spending capability the operator writes when a paid phase is
   * authorized (Gate 3 or 4). Without a valid one every slot is refused.
   */
  capabilityPath: string;
}

/** The only interface an experiment-mode API listens on. */
export const EXPERIMENT_API_HOST = '127.0.0.1';

const EXPERIMENT_REQUIRED = [
  'DEVDIGEST_EXPERIMENT_STACK_ID',
  'DEVDIGEST_EXPERIMENT_PROVIDER',
  'DEVDIGEST_EXPERIMENT_MODEL',
  'DEVDIGEST_EXPERIMENT_MAX_OUTPUT_TOKENS',
  'DEVDIGEST_EXPERIMENT_PRICE_INPUT',
  'DEVDIGEST_EXPERIMENT_PRICE_OUTPUT',
] as const;

const ExperimentEnv = z.object({
  DEVDIGEST_EXPERIMENT_STACK_ID: z.string().regex(/^hw2f-[a-z0-9]{4,32}$/),
  DEVDIGEST_EXPERIMENT_PROVIDER: z.string().regex(/^[a-z0-9][a-z0-9._/-]*$/),
  DEVDIGEST_EXPERIMENT_PROVIDER_NAME: z.string().min(1).optional(),
  DEVDIGEST_EXPERIMENT_MODEL: z.string().min(1),
  DEVDIGEST_EXPERIMENT_SERVED_MODEL: z.string().min(1).optional(),
  DEVDIGEST_EXPERIMENT_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().max(200_000),
  DEVDIGEST_EXPERIMENT_PRICE_INPUT: z.coerce.number().positive(),
  DEVDIGEST_EXPERIMENT_PRICE_OUTPUT: z.coerce.number().positive(),
  DEVDIGEST_EXPERIMENT_PRICE_REQUEST: z.coerce.number().nonnegative().default(0),
  DEVDIGEST_EXPERIMENT_GENERATION_LOOKUP: z.enum(['0', '1']).default('1'),
  DEVDIGEST_EXPERIMENT_CAPABILITY_PATH: z.string().min(1).optional(),
});

/**
 * Generation-metadata polling: OpenRouter's record appeared 29–38 s after the
 * response in HW2 Gate 3, so up to 13 reads 5 s apart (60 s, plus one read's
 * timeout; `generationLookupDeadlineMs` in reviewer-core).
 */
export const EXPERIMENT_GENERATION_LOOKUP = { attempts: 13, delayMs: 5_000 } as const;

/**
 * Timeout of one experiment request (the SDK's whole-request timeout; a
 * non-streamed answer arrives only when it is complete).
 * - In HW2 Gate 3, DeepInfra produced 8.8–14.4 tokens/s.
 * - Complete reviews from this model have run to about 2,750 output tokens.
 * - The 90 s default would end any answer longer than about 790 tokens at the
 *   slowest rate; 360 s covers about 3,100.
 */
export const EXPERIMENT_REQUEST_TIMEOUT_MS = 360_000;

/**
 * Experiment mode is all-or-nothing: no variable set → null; some set but a
 * required one missing or invalid → a startup error, never a half-enabled mode.
 */
export function loadExperimentConfig(env: NodeJS.ProcessEnv): ExperimentConfig | null {
  const present = Object.keys(env).filter((key) => key.startsWith('DEVDIGEST_EXPERIMENT_') && env[key] !== '');
  if (present.length === 0) return null;
  const missing = EXPERIMENT_REQUIRED.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(`Partial experiment configuration: missing ${missing.join(', ')}`);
  }
  const parsed = ExperimentEnv.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid experiment configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  }
  const e = parsed.data;
  return {
    stackId: e.DEVDIGEST_EXPERIMENT_STACK_ID,
    provider: e.DEVDIGEST_EXPERIMENT_PROVIDER,
    providerName: e.DEVDIGEST_EXPERIMENT_PROVIDER_NAME ?? null,
    model: e.DEVDIGEST_EXPERIMENT_MODEL,
    servedModel: e.DEVDIGEST_EXPERIMENT_SERVED_MODEL ?? null,
    maxOutputTokens: e.DEVDIGEST_EXPERIMENT_MAX_OUTPUT_TOKENS,
    prices: {
      input: e.DEVDIGEST_EXPERIMENT_PRICE_INPUT,
      output: e.DEVDIGEST_EXPERIMENT_PRICE_OUTPUT,
      request: e.DEVDIGEST_EXPERIMENT_PRICE_REQUEST,
    },
    generationLookup: e.DEVDIGEST_EXPERIMENT_GENERATION_LOOKUP === '1' ? { ...EXPERIMENT_GENERATION_LOOKUP } : null,
    capabilityPath:
      e.DEVDIGEST_EXPERIMENT_CAPABILITY_PATH ??
      join(homedir(), '.devdigest', 'hw2-experiments', e.DEVDIGEST_EXPERIMENT_STACK_ID, 'capability.json'),
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  const cloneDirRaw =
    parsed.DEVDIGEST_CLONE_DIR ?? join(homedir(), '.devdigest', 'workspace');
  const cloneDir = isAbsolute(cloneDirRaw) ? cloneDirRaw : resolve(process.cwd(), cloneDirRaw);
  const experiment = loadExperimentConfig(env);
  const context = loadProjectContextBudget(
    parsed.DEVDIGEST_CONTEXT_TOTAL_TOKENS,
    parsed.DEVDIGEST_CONTEXT_DOC_TOKENS,
  );
  const rateLimit = loadRateLimitMax(parsed.DEVDIGEST_RATE_LIMIT_MAX);
  return {
    databaseUrl: parsed.DATABASE_URL,
    apiPort: parsed.API_PORT,
    apiHost: experiment ? EXPERIMENT_API_HOST : '0.0.0.0',
    webPort: parsed.WEB_PORT,
    cloneDir,
    // An experiment stack reads only its dedicated key file (no env fallback, see
    // container.ts), so it can never spend through the everyday key.
    // A test run never reads the developer's key files: it gets the test-owned
    // file from test/setup/isolate-database.ts, or nothing (/dev/null).
    secretsPath:
      parsed.NODE_ENV === 'test' || env.VITEST || process.env.VITEST
        ? (env.DEVDIGEST_TEST_SECRETS_PATH ?? process.env.DEVDIGEST_TEST_SECRETS_PATH ?? '/dev/null')
        : experiment
          ? join(homedir(), '.devdigest', 'hw2-experiments', 'secrets.json')
          : join(homedir(), '.devdigest', 'secrets.json'),
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL ?? (parsed.NODE_ENV === 'test' ? 'silent' : 'info'),
    webOrigin: `http://localhost:${parsed.WEB_PORT}`,
    embeddingsEnabled: parsed.EMBEDDINGS_ENABLED === 'true',
    repoIntelEnabled: parsed.REPO_INTEL_ENABLED !== 'false',
    experiment,
    projectContext: context.budget,
    rateLimitMax: rateLimit.max,
    configWarnings: [context.warning, rateLimit.warning].filter((w): w is string => w !== null),
  };
}
