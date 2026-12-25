import { describe, expect, it } from 'vitest';
import { loadConfig, PROJECT_CONTEXT_DEFAULTS } from '../src/platform/config.js';

/** Project Context budgets (SPEC-06 AC-44, AC-45). */
const load = (env: Record<string, string> = {}) => loadConfig({ NODE_ENV: 'test', ...env } as NodeJS.ProcessEnv);

describe('project context budget configuration', () => {
  it('defaults to 8,000 total and 4,000 per document', () => {
    expect(PROJECT_CONTEXT_DEFAULTS).toEqual({ totalTokens: 8000, perDocumentTokens: 4000 });
    expect(load().projectContext).toEqual(PROJECT_CONTEXT_DEFAULTS);
    expect(load().configWarnings).toEqual([]);
  });

  it('takes valid overrides', () => {
    const config = load({ DEVDIGEST_CONTEXT_TOTAL_TOKENS: '1000', DEVDIGEST_CONTEXT_DOC_TOKENS: '300' });
    expect(config.projectContext).toEqual({ totalTokens: 1000, perDocumentTokens: 300 });
    expect(config.configWarnings).toEqual([]);
  });

  it('treats an empty string as unset, without a warning', () => {
    const config = load({ DEVDIGEST_CONTEXT_TOTAL_TOKENS: '', DEVDIGEST_CONTEXT_DOC_TOKENS: '' });
    expect(config.projectContext).toEqual(PROJECT_CONTEXT_DEFAULTS);
    expect(config.configWarnings).toEqual([]);
  });

  it.each([
    ['zero', { DEVDIGEST_CONTEXT_TOTAL_TOKENS: '0' }],
    ['negative', { DEVDIGEST_CONTEXT_DOC_TOKENS: '-5' }],
    ['fractional', { DEVDIGEST_CONTEXT_TOTAL_TOKENS: '1.5' }],
    ['text', { DEVDIGEST_CONTEXT_DOC_TOKENS: 'abc' }],
    ['both invalid', { DEVDIGEST_CONTEXT_TOTAL_TOKENS: 'x', DEVDIGEST_CONTEXT_DOC_TOKENS: 'y' }],
    ['per document above total', { DEVDIGEST_CONTEXT_TOTAL_TOKENS: '5000', DEVDIGEST_CONTEXT_DOC_TOKENS: '6000' }],
    ['total below the default per document', { DEVDIGEST_CONTEXT_TOTAL_TOKENS: '2000' }],
  ])('falls back to both defaults with one warning: %s', (_name, env) => {
    const config = load(env as Record<string, string>);
    expect(config.projectContext).toEqual(PROJECT_CONTEXT_DEFAULTS);
    expect(config.configWarnings).toHaveLength(1);
  });
});
