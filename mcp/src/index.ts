import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConfigError, loadConfig } from './config.js';
import { log } from './log.js';
import { createDeps, createServer, SERVER_VERSION } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const server = createServer(createDeps(config.apiUrl));
  await server.connect(new StdioServerTransport());
  log('info', 'devdigest-mcp started', { version: SERVER_VERSION, apiUrl: config.apiUrl });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    log('error', error.message);
  } else {
    log('error', 'devdigest-mcp failed to start', { error: (error as Error)?.message });
  }
  process.exit(1);
});
