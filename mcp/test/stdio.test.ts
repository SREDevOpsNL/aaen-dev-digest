import { describe, expect, it, beforeAll } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist', 'index.js');

/** Starts the built server from `/`, writes the given lines, and collects stdout and stderr. */
function runBuilt(lines: string[], env: Record<string, string>): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [dist], { cwd: '/', env: { PATH: process.env.PATH ?? '', ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ stdout, stderr, code }));
    for (const line of lines) child.stdin.write(`${line}\n`);
    // Give the server time to answer, then close stdin so it exits.
    setTimeout(() => child.stdin.end(), 1500);
  });
}

const rpc = (id: number, method: string, params: unknown = {}) => JSON.stringify({ jsonrpc: '2.0', id, method, params });

describe('built dist/index.js', () => {
  beforeAll(() => {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'build.mjs')], { cwd: root, stdio: 'ignore' });
  }, 30_000);

  it('starts from / and writes only protocol frames to stdout', async () => {
    const { stdout, stderr } = await runBuilt(
      [
        rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } }),
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        rpc(2, 'tools/list'),
        rpc(3, 'tools/call', { name: 'list_agents', arguments: {} }),
      ],
      { DEVDIGEST_API_URL: 'http://127.0.0.1:9' },
    );
    const frames = stdout.trim().split('\n');
    expect(frames).toHaveLength(3);
    for (const frame of frames) expect(JSON.parse(frame)).toMatchObject({ jsonrpc: '2.0' });
    const [init, list, called] = frames.map((f) => JSON.parse(f));
    expect(init.result.serverInfo.name).toBe('devdigest-mcp');
    expect(list.result.tools).toHaveLength(5);
    expect(called.result.isError).toBe(true);
    // The log went to stderr.
    expect(stderr).toContain('devdigest-mcp started');
    expect(stderr).toContain('api unreachable');
  }, 15_000);

  it('refuses a non-loopback API at startup, on stderr only', async () => {
    const { stdout, stderr, code } = await runBuilt([], { DEVDIGEST_API_URL: 'https://example.com' });
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/not loopback/);
  }, 15_000);
});
