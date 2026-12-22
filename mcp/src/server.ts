import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { z } from 'zod';
import { ApiClient } from './api.js';
import { getBlastRadius } from './tools/get-blast-radius.js';
import { getConventions } from './tools/get-conventions.js';
import { getFindings } from './tools/get-findings.js';
import { listAgents } from './tools/list-agents.js';
import { runAgentOnPr } from './tools/run-agent-on-pr.js';
import { defaultSleep, runTool, type ToolDefinition, type ToolDeps } from './tools/shared.js';

export const SERVER_NAME = 'devdigest-mcp';
export const SERVER_VERSION = '0.1.0';

export const TOOLS: ToolDefinition<any>[] = [listAgents, runAgentOnPr, getFindings, getConventions, getBlastRadius];

export function createDeps(apiUrl: string, overrides: Partial<ToolDeps> = {}): ToolDeps {
  return {
    api: overrides.api ?? new ApiClient({ baseUrl: apiUrl }),
    sleep: overrides.sleep ?? defaultSleep,
    now: overrides.now ?? Date.now,
  };
}

export function createServer(deps: ToolDeps): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { title: tool.title, ...tool.annotations },
      },
      (args: z.objectOutputType<z.ZodRawShape, z.ZodTypeAny>, extra: { signal: AbortSignal }) =>
        runTool(tool, args, deps, { signal: extra.signal }),
    );
  }
  return server;
}
