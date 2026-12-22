import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';
import { agents, deps, fakeApi, ok } from './helpers.js';

async function connect(routes: Parameters<typeof fakeApi>[0] = {}) {
  const fake = fakeApi(routes);
  const server = createServer(deps(fake.api));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, ...fake };
}

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };

describe('devdigest-mcp over the SDK client', () => {
  it('lists exactly five tools with their annotations and short descriptions', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'],
    );
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    for (const name of ['list_agents', 'get_findings', 'get_conventions', 'get_blast_radius']) {
      expect(byName[name]!.annotations).toMatchObject(READ_ONLY);
    }
    expect(byName.run_agent_on_pr!.annotations).toMatchObject({
      readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true,
    });
    for (const tool of tools) {
      expect(Buffer.byteLength(tool.description ?? '')).toBeLessThan(2048);
      expect(tool.inputSchema.type).toBe('object');
    }
    expect(byName.run_agent_on_pr!.inputSchema.required?.sort()).toEqual(['agent', 'pr', 'repo']);
  });

  it('calls list_agents through the protocol, disabled agents included', async () => {
    const { client } = await connect({ 'GET /agents': ok(agents) });
    const result = await client.callTool({ name: 'list_agents', arguments: {} });
    const body = JSON.parse((result.content as { text: string }[])[0]!.text);
    expect(body.agents).toContainEqual(expect.objectContaining({ name: 'Security Reviewer', slug: 'security-reviewer', enabled: false }));
  });

  it('validates arguments before any API call', async () => {
    const { client, calls } = await connect();
    const result = await client.callTool({ name: 'run_agent_on_pr', arguments: { repo: 'a/b', pr: -1, agent: 'x' } });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('get_blast_radius says it is not available, without calling the API', async () => {
    const { client, calls } = await connect();
    const result = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'a/b', pr: 4 } });
    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0]!.text).toMatch(/not available on this server version/);
    expect(calls).toHaveLength(0);
  });
});
