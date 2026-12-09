import { describe, it, expect } from 'vitest';
import { buildPromptLogEvent, redactSecrets, type PromptSectionInput } from '../src/platform/prompt-log.js';
import { resolvePromptLog } from '../src/platform/config.js';

const SK = 'sk-abcdefghijklmnopqrstuvwx';
const GHP = 'ghp_abcdefghijklmnopqrstuvwxyz0123';
const count = (t: string) => Math.ceil(t.length / 4);

const sections: PromptSectionInput[] = [
  { name: 'system', source: 'template', text: `You are a reviewer. api_key=${SK} token: ${GHP}` },
  { name: 'pr_description', source: 'pr_author', text: `Body with ${SK} and https://x.io/a?token=SECRETVAL` },
  { name: 'linked_source_1', source: 'spec', text: 'SPEC-BODY-TEXT' },
  { name: 'diff', source: 'diff', text: '+const secret = "DIFF-BODY-LINE";' },
  { name: 'empty', source: 'memory', text: '' },
];

function build(mode: 'standard' | 'verbose') {
  return buildPromptLogEvent({
    correlationId: 'corr-1',
    call: 'review',
    provider: 'openai',
    model: 'gpt-4.1',
    mode,
    sections,
    countTokens: count,
  });
}

describe('buildPromptLogEvent', () => {
  it.each(['standard', 'verbose'] as const)('%s mode leaks no secret, diff, spec or PR text', (mode) => {
    const json = JSON.stringify(build(mode));
    for (const needle of [SK, GHP, 'SECRETVAL', 'DIFF-BODY-LINE', 'SPEC-BODY-TEXT', 'Body with']) {
      expect(json).not.toContain(needle);
    }
  });

  it('describes every non-empty section with name, source, chars and tokensEst, plus identity fields', () => {
    const ev = build('standard');
    expect(ev).toMatchObject({
      event: 'prompt.assembled',
      correlationId: 'corr-1',
      model: 'gpt-4.1',
      provider: 'openai',
      mode: 'standard',
    });
    expect(ev.sections.map((s) => s.name)).toEqual(['system', 'pr_description', 'linked_source_1', 'diff']);
    for (const s of ev.sections) {
      expect(s.chars).toBeGreaterThan(0);
      expect(s.tokensEst).toBe(count('x'.repeat(s.chars)));
      expect(s.sha256).toBeUndefined();
      expect(s.preview).toBeUndefined();
    }
    expect(ev.totals.chars).toBe(ev.sections.reduce((n, s) => n + s.chars, 0));
  });

  it('verbose mode previews only the template source, with secrets redacted', () => {
    const ev = build('verbose');
    const withPreview = ev.sections.filter((s) => s.preview !== undefined);
    expect(withPreview.map((s) => s.name)).toEqual(['system']);
    expect(withPreview[0]!.preview).toContain('You are a reviewer');
    expect(withPreview[0]!.preview).toContain('[REDACTED]');
    expect(ev.sections.every((s) => /^[0-9a-f]{12}$/.test(s.sha256 ?? ''))).toBe(true);
  });
});

describe('redactSecrets', () => {
  it('redacts key, token, bearer and private-key shapes', () => {
    const out = redactSecrets(`${SK} ${GHP} Bearer abcdefghijklmnop password=hunter2 -----BEGIN PRIVATE KEY-----\nAAA\n-----END PRIVATE KEY-----`);
    expect(out).not.toMatch(/abcdefghijklmnopqrstuvwx|hunter2|AAA|Bearer abcdefghijklmnop/);
  });
});

describe('resolvePromptLog', () => {
  it('standard unless verbose is requested', () => {
    expect(resolvePromptLog(undefined, 'development', '127.0.0.1')).toEqual({ mode: 'standard' });
    expect(resolvePromptLog('standard', 'development', '127.0.0.1')).toEqual({ mode: 'standard' });
  });
  it.each(['127.0.0.1', 'localhost', '::1', 'LOCALHOST'])('allows verbose on loopback %s', (host) => {
    expect(resolvePromptLog('verbose', 'development', host).mode).toBe('verbose');
  });
  it('refuses verbose in production', () => {
    const r = resolvePromptLog('verbose', 'production', '127.0.0.1');
    expect(r.mode).toBe('standard');
    expect(r.verboseRefused).toMatch(/production/);
  });
  it.each(['0.0.0.0', '192.168.1.5', 'example.com', '::'])('refuses verbose on non-loopback host %s', (host) => {
    const r = resolvePromptLog('verbose', 'development', host);
    expect(r.mode).toBe('standard');
    expect(r.verboseRefused).toContain(host);
  });
});
