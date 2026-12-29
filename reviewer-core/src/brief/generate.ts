/**
 * Generate a PR Brief with one structured model request (SPEC-07). The model
 * call through the injected LLMProvider is the only side effect.
 */
import {
  InvalidStructuredOutputError,
  PrBriefAnswer,
  type BriefCut,
  type BriefFocusItem,
  type BriefOmission,
  type LLMProvider,
  type Risk,
} from '@devdigest/shared';
import { checkBriefAnswer } from './check.js';
import { BRIEF_PROMPT_VERSION, BRIEF_SCHEMA_NAME } from './prompt.js';
import { buildBriefRequest, type BriefBudget, type BriefRequestInput, type CountTokens } from './request.js';

export const BRIEF_MAX_OUTPUT_TOKENS = 4_000;
/** Without a limit a reasoning model can spend the whole output budget reasoning. */
export const BRIEF_REASONING = { effort: 'low' } as const;

export interface GenerateBriefInput extends BriefRequestInput {
  llm: LLMProvider;
  model: string;
  countTokens: CountTokens;
  budget?: BriefBudget;
  /** Aborts the request, e.g. at the caller's deadline. */
  signal?: AbortSignal;
  /** Called for each HTTP request actually sent to the provider. */
  onHttpRequest?: () => void;
  sessionId?: string;
}

export interface GenerateBriefOutcome {
  summary: string;
  risks: Risk[];
  review_focus: BriefFocusItem[];
  omitted: BriefOmission[];
  cuts: BriefCut[];
  /** Paths of the documents that were sent. */
  documents: string[];
  promptVersion: number;
  model: string;
  tokensIn: number;
  tokensOut: number;
  /** Provider-reported USD cost; null when not reported. */
  providerCostUsd: number | null;
}

/**
 * Throws `BriefTooLargeError` before any request, `InvalidStructuredOutputError`
 * for an answer that does not match the schema or has a blank summary, and the
 * provider's error otherwise. It never asks twice.
 */
export async function generateBrief(input: GenerateBriefInput): Promise<GenerateBriefOutcome> {
  const request = buildBriefRequest(input, input.countTokens, input.budget);
  const result = await input.llm.completeStructured({
    model: input.model,
    schema: PrBriefAnswer,
    schemaName: BRIEF_SCHEMA_NAME,
    messages: request.messages,
    temperature: 0,
    maxTokens: BRIEF_MAX_OUTPUT_TOKENS,
    reasoning: BRIEF_REASONING,
    singleRequest: { ...(input.onHttpRequest ? { onHttpRequest: input.onHttpRequest } : {}) },
    ...(input.signal ? { signal: input.signal } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
  });
  const usage = {
    tokensIn: result.tokensIn,
    tokensOut: result.tokensOut,
    providerCostUsd: result.providerCostUsd,
  };
  const { summary, risks, review_focus, omitted } = checkBriefAnswer(result.data, {
    files: input.files,
    riskFiles: request.riskFiles,
  });
  if (!summary) throw new InvalidStructuredOutputError(usage);
  return {
    summary,
    risks,
    review_focus,
    omitted,
    cuts: request.cuts,
    documents: request.documents,
    promptVersion: BRIEF_PROMPT_VERSION,
    model: result.model,
    ...usage,
  };
}
