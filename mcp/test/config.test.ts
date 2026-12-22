import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_API_URL, loadConfig } from '../src/config.js';

describe('loadConfig — loopback guard', () => {
  it('defaults to the local API', () => {
    expect(loadConfig({}).apiUrl).toBe(DEFAULT_API_URL);
  });

  it.each(['http://127.0.0.1:3001', 'http://localhost:3001/', 'http://[::1]:3001', 'http://127.4.5.6:9000'])(
    'accepts the loopback URL %s',
    (url) => {
      expect(() => loadConfig({ DEVDIGEST_API_URL: url })).not.toThrow();
    },
  );

  it('refuses a remote host without the opt-in', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'https://devdigest.example.com' })).toThrow(ConfigError);
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'http://10.0.0.5:3001' })).toThrow(/DEVDIGEST_MCP_ALLOW_REMOTE=1/);
  });

  it('does not treat a host that only starts with 127 or localhost as loopback', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'http://127.0.0.1.evil.example' })).toThrow(ConfigError);
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'http://localhost.evil.example' })).toThrow(ConfigError);
  });

  it('allows a remote host only with DEVDIGEST_MCP_ALLOW_REMOTE=1', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: 'https://devdigest.example.com/api/', DEVDIGEST_MCP_ALLOW_REMOTE: '1' }).apiUrl).toBe(
      'https://devdigest.example.com/api',
    );
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'https://devdigest.example.com', DEVDIGEST_MCP_ALLOW_REMOTE: 'true' })).toThrow(
      ConfigError,
    );
  });

  it('refuses other protocols, credentials and invalid URLs', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'file:///etc/passwd' })).toThrow(/http or https/);
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'http://user:pw@127.0.0.1:3001' })).toThrow(/credentials/);
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'not a url' })).toThrow(/not a valid URL/);
  });

  it('never echoes an unparsable URL, which may hold credentials', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'http://user:s3cret@host:99999' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('s3cret') }),
    );
  });
});
