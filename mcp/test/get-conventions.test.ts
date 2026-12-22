import { describe, expect, it } from 'vitest';
import { getConventions } from '../src/tools/get-conventions.js';
import { runTool } from '../src/tools/shared.js';
import { REPO_ID, deps, fakeApi, ok, repos, textOf } from './helpers.js';

const convention = (i: number, status: string) => ({
  id: `c${i}`, category: 'naming', rule: `Rule ${i}`, evidence_path: `src/${i}.ts`, evidence_snippet: 's', confidence: 0.8, status,
});

async function call(conventions: unknown[]) {
  const fake = fakeApi({ 'GET /repos': ok(repos), [`GET /repos/${REPO_ID}/conventions`]: ok(conventions) });
  const result = await runTool(getConventions, { repo: 'SREDevOpsNL/aaen-dev-digest' }, deps(fake.api), {});
  return JSON.parse(textOf(result));
}

describe('get_conventions', () => {
  it('puts accepted rules first, caps at 30 and keeps the real totals', async () => {
    const body = await call([...Array.from({ length: 35 }, (_, i) => convention(i, 'pending')), convention(99, 'accepted')]);
    expect(body.total).toBe(36);
    expect(body.status_counts).toEqual({ pending: 35, accepted: 1 });
    expect(body.conventions).toHaveLength(30);
    expect(body.conventions[0]).toEqual({ status: 'accepted', category: 'naming', rule: 'Rule 99', evidence_path: 'src/99.ts' });
    expect(body.truncated).toBe(true);
  });

  it('says how to get conventions when there are none', async () => {
    const body = await call([]);
    expect(body).toMatchObject({ total: 0, conventions: [] });
    expect(body.message).toMatch(/conventions extraction/);
  });
});
