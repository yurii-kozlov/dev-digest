import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('uses defaults when env is empty or blank', () => {
    expect(loadConfig({})).toEqual({ apiUrl: 'http://127.0.0.1:3001', waitMs: 90_000 });
    expect(loadConfig({ DEVDIGEST_API_URL: '', DEVDIGEST_MCP_WAIT_MS: '' })).toEqual({
      apiUrl: 'http://127.0.0.1:3001',
      waitMs: 90_000,
    });
  });

  it('accepts a custom http/https URL and strips trailing slashes', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: 'https://api.example.com:8443//' }).apiUrl).toBe(
      'https://api.example.com:8443',
    );
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://localhost:4000' }).apiUrl).toBe('http://localhost:4000');
  });

  it.each(['ftp://host/x', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url', 'localhost:3001'])(
    'rejects non-http(s) URL %j',
    (url) => {
      expect(() => loadConfig({ DEVDIGEST_API_URL: url })).toThrow(/Invalid devdigest-mcp configuration: DEVDIGEST_API_URL/);
    },
  );

  it('parses DEVDIGEST_MCP_WAIT_MS as a number within 0..600000', () => {
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_MS: '45000' }).waitMs).toBe(45_000);
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_MS: '0' }).waitMs).toBe(0);
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_MS: '600000' }).waitMs).toBe(600_000);
  });

  it.each(['-1', '600001', '1.5', 'abc'])('rejects DEVDIGEST_MCP_WAIT_MS=%s', (v) => {
    expect(() => loadConfig({ DEVDIGEST_MCP_WAIT_MS: v })).toThrow(/DEVDIGEST_MCP_WAIT_MS/);
  });
});
