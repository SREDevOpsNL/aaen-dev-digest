import { describe, expect, it } from 'vitest';
import { ToolError } from '../src/tools/shared.js';
import { resolveAgent, resolvePull, resolveRepo, slugify } from '../src/resolve.js';
import { GENERAL_ID, REPO_ID, SECURITY_ID, agents, fakeApi, fastify404, notFound, ok, prLookup, repos } from './helpers.js';

const repo = { id: REPO_ID, full_name: 'SREDevOpsNL/aaen-dev-digest' };

describe('resolveRepo', () => {
  it('matches owner/name case-insensitively, and a UUID', async () => {
    const { api } = fakeApi({ 'GET /repos': ok(repos) });
    await expect(resolveRepo(api, 'sredevopsnl/AAEN-dev-digest')).resolves.toEqual(repo);
    await expect(resolveRepo(api, REPO_ID.toUpperCase())).resolves.toEqual(repo);
  });

  it('names the next step for an unknown repo and lists the known ones', async () => {
    const { api } = fakeApi({ 'GET /repos': ok(repos) });
    const error = await resolveRepo(api, 'acme/demo').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ToolError);
    expect((error as Error).message).toMatch(/Add it in the studio/);
    expect((error as Error).message).toContain('SREDevOpsNL/aaen-dev-digest');
  });
});

describe('resolvePull', () => {
  it('reads the PR from the database-only lookup route', async () => {
    const { api, calls } = fakeApi({ [`GET /repos/${REPO_ID}/pulls/3`]: ok(prLookup) });
    await expect(resolvePull(api, repo, 3)).resolves.toEqual(prLookup);
    expect(calls).toEqual([{ method: 'GET', path: `/repos/${REPO_ID}/pulls/3`, body: undefined }]);
  });

  it('turns a not_found 404 into "import it in the studio or check gh pr list"', async () => {
    const { api } = fakeApi({ [`GET /repos/${REPO_ID}/pulls/9`]: notFound('Pull request #9 is not imported') });
    const error = (await resolvePull(api, repo, 9).catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(ToolError);
    expect(error.message).toMatch(/#9 .* is not imported/);
    expect(error.message).toContain('gh pr list');
  });

  it('says the route is missing when the server answers Fastify 404', async () => {
    const { api } = fakeApi({ [`GET /repos/${REPO_ID}/pulls/9`]: fastify404() });
    const error = (await resolvePull(api, repo, 9).catch((e: unknown) => e)) as Error;
    expect(error).not.toBeInstanceOf(ToolError);
    expect(error.message).toMatch(/does not exist on this DevDigest server version/);
  });
});

describe('resolveAgent', () => {
  it('slugifies names', () => {
    expect(slugify('Security Reviewer')).toBe('security-reviewer');
    expect(slugify('  API / Docs  Reviewer! ')).toBe('api-docs-reviewer');
  });

  it.each(['security-reviewer', 'Security Reviewer', 'SECURITY_REVIEWER', SECURITY_ID])('finds %s', async (input) => {
    const { api } = fakeApi({ 'GET /agents': ok(agents) });
    await expect(resolveAgent(api, input)).resolves.toMatchObject({ id: SECURITY_ID });
  });

  it('resolves a disabled agent: enabled only controls "run all"', async () => {
    const { api } = fakeApi({ 'GET /agents': ok(agents) });
    await expect(resolveAgent(api, 'security-reviewer')).resolves.toMatchObject({ id: SECURITY_ID, enabled: false });
  });

  it('refuses an ambiguous slug and lists the candidates', async () => {
    const twin = { ...agents[0], id: '77777777-7777-4777-8777-777777777777', name: 'general_reviewer' };
    const { api } = fakeApi({ 'GET /agents': ok([...agents, twin]) });
    const error = (await resolveAgent(api, 'general-reviewer').catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(ToolError);
    expect(error.message).toMatch(/ambiguous/);
    expect(error.message).toContain(GENERAL_ID);
    expect(error.message).toContain(twin.id);
    // The exact name still picks one.
    await expect(resolveAgent(api, 'General Reviewer')).resolves.toMatchObject({ id: GENERAL_ID });
  });

  it('points an unknown agent to list_agents', async () => {
    const { api } = fakeApi({ 'GET /agents': ok(agents) });
    await expect(resolveAgent(api, 'perf')).rejects.toThrow(/Call list_agents/);
    await expect(resolveAgent(api, '99999999-9999-4999-8999-999999999999')).rejects.toThrow(/Call list_agents/);
  });
});
