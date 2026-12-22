/**
 * Startup configuration. The server needs no secret: it talks to a local
 * DevDigest API over plain HTTP. A non-loopback API host is refused unless the
 * operator opts in, so a mistyped URL cannot send PR data off the machine.
 */

export const DEFAULT_API_URL = 'http://127.0.0.1:3001';

export interface Config {
  /** Base URL of the DevDigest API, without a trailing slash. */
  apiUrl: string;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const LOOPBACK_HOSTS = new Set(['localhost', '::1', '[::1]']);

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) return true;
  // The whole 127.0.0.0/8 block is loopback.
  return /^127(\.\d{1,3}){3}$/.test(host);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const raw = env.DEVDIGEST_API_URL?.trim() || DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // The raw value is not echoed: it may hold credentials.
    throw new ConfigError('DEVDIGEST_API_URL is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError(`DEVDIGEST_API_URL must use http or https, got ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new ConfigError('DEVDIGEST_API_URL must not contain credentials');
  }
  if (!isLoopbackHost(url.hostname) && env.DEVDIGEST_MCP_ALLOW_REMOTE !== '1') {
    throw new ConfigError(
      `DEVDIGEST_API_URL host ${url.hostname} is not loopback. ` +
        'Set DEVDIGEST_MCP_ALLOW_REMOTE=1 to allow a remote DevDigest API.',
    );
  }
  return { apiUrl: url.origin + url.pathname.replace(/\/+$/, '') };
}
