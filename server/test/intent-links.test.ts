import { describe, it, expect } from 'vitest';
import { extractLinkRefs, MAX_LINKS } from '../src/modules/intent/domain/links.js';

const one = (url: string) => extractLinkRefs(`see ${url}`)[0]!;

describe('extractLinkRefs: what resolves', () => {
  it('resolves github issues, pulls and blob files, and raw.githubusercontent.com files', () => {
    expect(one('https://github.com/acme/api/issues/12')).toMatchObject({ type: 'issue', kind: 'linked_issue', number: 12, repo: { owner: 'acme', name: 'api' } });
    expect(one('https://github.com/acme/api/pull/13')).toMatchObject({ type: 'issue', kind: 'linked_pr', number: 13 });
    expect(one('https://github.com/acme/api/blob/main/docs/spec.md')).toMatchObject({ type: 'file', ref: 'main', path: 'docs/spec.md', sourceKind: 'spec' });
    expect(one('https://github.com/acme/api/blob/main/docs/PLAN.md')).toMatchObject({ sourceKind: 'plan' });
    expect(one('https://raw.githubusercontent.com/acme/api/main/docs/spec.md')).toMatchObject({ type: 'file', path: 'docs/spec.md' });
  });

  it('parses closes #N and owner/repo#N', () => {
    expect(extractLinkRefs('Closes #7 and acme/other#9')).toMatchObject([
      { type: 'issue', number: 7 },
      { type: 'issue', number: 9, repo: { owner: 'acme', name: 'other' } },
    ]);
  });
});

describe('extractLinkRefs: SSRF-safe rejection', () => {
  it.each([
    ['lookalike host', 'https://github.com.evil.io/acme/api/issues/1'],
    ['lookalike prefix host', 'https://evilgithub.com/acme/api/issues/1'],
    ['userinfo', 'https://user:pw@github.com/acme/api/issues/1'],
    ['port', 'https://github.com:8443/acme/api/issues/1'],
    ['ipv4', 'https://127.0.0.1/acme/api/issues/1'],
    ['http', 'http://github.com/acme/api/issues/1'],
    ['gist', 'https://gist.github.com/acme/abc123'],
    ['gist with issue-shaped path', 'https://gist.github.com/acme/api/issues/1'],
    ['subdomain', 'https://api.github.com/acme/api/issues/1'],
    ['jira', 'https://acme.atlassian.net/browse/ABC-1'],
    ['github non-issue path', 'https://github.com/acme/api/settings'],
    ['path traversal', 'https://github.com/acme/api/blob/main/%2e%2e/secret'],
  ])('%s is unsupported', (_n, url) => {
    expect(one(url).type).toBe('unsupported');
  });

  it('keeps no query, fragment or userinfo on an unsupported url', () => {
    const ref = one('https://user:pw@jira.acme.io/browse/A-1?token=SECRET&x=1#frag');
    expect(ref.type).toBe('unsupported');
    const url = (ref as { url: string }).url;
    expect(url).toBe('https://jira.acme.io/browse/A-1');
    for (const bad of ['SECRET', 'pw', 'user', 'frag', '?']) expect(url).not.toContain(bad);
  });

  it('never echoes any part of an unparseable url', () => {
    const refs = extractLinkRefs('see https://[bad/path?token=SECRET');
    expect(JSON.stringify(refs)).not.toContain('SECRET');
  });

  it('never resolves a bracketed ipv6 host', () => {
    const refs = extractLinkRefs('see https://[::1]/acme/api/issues/1');
    expect(refs.filter((r) => r.type !== 'unsupported')).toEqual([]);
  });
});

describe('extractLinkRefs: limits', () => {
  it('dedupes and caps at MAX_LINKS', () => {
    const body = Array.from({ length: 12 }, (_, i) => `#${i + 1}`).join(' ') + ' #1 #1';
    const refs = extractLinkRefs(body);
    expect(refs).toHaveLength(MAX_LINKS);
    expect(new Set(refs.map((r) => JSON.stringify(r))).size).toBe(MAX_LINKS);
    expect(extractLinkRefs('#3 #3 https://github.com/Acme/Api/issues/3 #3')).toHaveLength(2);
  });
  it('returns nothing for an empty body', () => {
    expect(extractLinkRefs(null)).toEqual([]);
    expect(extractLinkRefs('')).toEqual([]);
  });
});
