import OpenAI, { type ClientOptions } from 'openai';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { InvalidStructuredOutputError } from '@devdigest/shared';
import { ProviderRequestError, sendSingleRequest, strictAnswer } from '@devdigest/reviewer-core';
import { withAbortableTimeout, withRetry, withTimeout } from '../../platform/resilience.js';
import { toJsonSchema, parseWithRepair } from '../../platform/structured.js';
import { estimateCost } from './pricing.js';
import { ExternalServiceError } from '../../platform/errors.js';

const DEFAULT_TIMEOUT = 60_000;
const EMBED_MODEL = 'text-embedding-3-small';

/**
 * GPT-5 and the o-series reasoning models reject a custom `temperature` (only
 * the default is allowed) and use `max_completion_tokens` instead of
 * `max_tokens`. Detect them so we can omit/remap those params.
 */
function isReasoningModel(model: string): boolean {
  return /^(gpt-5|o1|o3|o4)/.test(model);
}

/** Build the temperature + token-cap params appropriate for the given model. */
function tuningParams(
  model: string,
  temperature: number | undefined,
  maxTokens: number | undefined,
): Record<string, number> {
  if (isReasoningModel(model)) {
    return maxTokens ? { max_completion_tokens: maxTokens } : {};
  }
  const p: Record<string, number> = { temperature: temperature ?? 0 };
  if (maxTokens) p.max_tokens = maxTokens;
  return p;
}

/**
 * OpenAI LLMProvider.
 * - listModels: dynamic via GET /models (not hardcoded).
 * - completeStructured: response_format json_schema + Zod validate + reprompt.
 * - embed: text-embedding-3-small (1536 dims).
 */
export class OpenAIProvider implements LLMProvider {
  readonly id = 'openai' as const;
  private client: OpenAI;
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.client = new OpenAI({ apiKey });
  }

  async listModels(): Promise<ModelInfo[]> {
    return withRetry(async () => {
      const res = await this.client.models.list();
      return res.data
        .filter((m) => m.id.startsWith('gpt') || m.id.includes('o1') || m.id.includes('o3'))
        .map((m) => ({ id: m.id, provider: 'openai' as const, created: m.created }));
    });
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return withRetry(() =>
      withTimeout(this.doComplete(req), req.timeoutMs ?? DEFAULT_TIMEOUT),
    );
  }

  private async doComplete(req: CompletionRequest): Promise<CompletionResult> {
    const res = await this.client.chat.completions.create({
      model: req.model,
      messages: req.messages,
      ...tuningParams(req.model, req.temperature ?? 0.2, req.maxTokens),
    });
    const text = res.choices?.[0]?.message?.content ?? '';
    const tokensIn = res.usage?.prompt_tokens ?? 0;
    const tokensOut = res.usage?.completion_tokens ?? 0;
    return {
      text,
      model: req.model,
      tokensIn,
      tokensOut,
      costUsd: estimateCost(req.model, tokensIn, tokensOut),
    };
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (req.singleRequest) return this.completeSingle(req);
    const jsonSchema = toJsonSchema(req.schema, req.schemaName);
    const maxRetries = req.maxRetries ?? 2;
    const messages = [...req.messages];
    let tokensIn = 0;
    let tokensOut = 0;
    let lastRaw = '';

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      // A cancelled call starts no further (billable) attempt.
      req.signal?.throwIfAborted();
      // The timeout aborts the request rather than abandoning it.
      const res = await withRetry(() =>
        withAbortableTimeout(
          (signal) =>
            this.client.chat.completions.create({
              model: req.model,
              messages,
              ...tuningParams(req.model, req.temperature, req.maxTokens),
              response_format: {
                type: 'json_schema',
                json_schema: { name: req.schemaName, schema: jsonSchema.schema, strict: true },
              },
            }, { signal }),
          req.timeoutMs ?? DEFAULT_TIMEOUT,
          req.signal,
        ),
      );
      lastRaw = res.choices?.[0]?.message?.content ?? '';
      tokensIn += res.usage?.prompt_tokens ?? 0;
      tokensOut += res.usage?.completion_tokens ?? 0;

      const parsed = parseWithRepair(req.schema, lastRaw);
      if (parsed.ok) {
        return {
          data: parsed.data,
          model: req.model,
          tokensIn,
          tokensOut,
          providerCostUsd: null,
          costUsd: estimateCost(req.model, tokensIn, tokensOut),
          raw: lastRaw,
          attempts: attempt,
        };
      }
      // reprompt-on-error
      messages.push({ role: 'assistant', content: lastRaw });
      messages.push({ role: 'user', content: parsed.repromptMessage });
    }

    throw new ExternalServiceError('OpenAI structured output failed schema validation', {
      raw: lastRaw,
    });
  }

  /**
   * One HTTP request for the whole call: no `withRetry`, no SDK resend, no
   * reprompt, no price estimate and no JSON repair.
   */
  private async completeSingle<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const jsonSchema = toJsonSchema(req.schema, req.schemaName);
    const res = await sendSingleRequest(
      {
        label: 'OpenAI',
        timeoutMs: req.timeoutMs ?? DEFAULT_TIMEOUT,
        signal: req.signal,
        onHttpRequest: req.singleRequest?.onHttpRequest,
      },
      ({ fetch, signal, sdkTimeoutMs }) =>
        new OpenAI({
          apiKey: this.apiKey,
          baseURL: this.client.baseURL,
          maxRetries: 0,
          timeout: sdkTimeoutMs,
          fetch: fetch as unknown as ClientOptions['fetch'],
        }).chat.completions.create(
          {
            model: req.model,
            messages: req.messages,
            ...tuningParams(req.model, req.temperature, req.maxTokens),
            response_format: {
              type: 'json_schema',
              json_schema: { name: req.schemaName, schema: jsonSchema.schema, strict: true },
            },
          },
          { signal },
        ),
    );
    const choice = res.choices?.[0];
    if (!choice) throw new ProviderRequestError('OpenAI', 200);
    const raw = choice.message?.content ?? '';
    const tokensIn = res.usage?.prompt_tokens ?? 0;
    const tokensOut = res.usage?.completion_tokens ?? 0;
    const usage = { tokensIn, tokensOut, providerCostUsd: null };
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new InvalidStructuredOutputError(usage);
    }
    return {
      data: strictAnswer(req.schema, json, usage),
      model: req.model,
      tokensIn,
      tokensOut,
      providerCostUsd: null,
      costUsd: null,
      raw,
      attempts: 1,
    };
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    return withRetry(async () => {
      const res = await withTimeout(
        this.client.embeddings.create({ model: EMBED_MODEL, input: texts }),
        DEFAULT_TIMEOUT,
      );
      return res.data.map((d) => d.embedding);
    });
  }
}
