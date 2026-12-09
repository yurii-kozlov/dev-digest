import { describe, it, expect } from 'vitest';
import type { IntentSource } from '@devdigest/shared';
import {
  truncate,
  clip,
  extractHunkHeaders,
  buildIntentUserMessage,
  finalizeConfidence,
  mergeMissingContext,
  isStale,
} from '../src/modules/intent/domain/intent.js';

describe('truncate / clip', () => {
  it('truncate never exceeds max, marker included, and leaves short text alone', () => {
    expect(truncate('short', 100)).toBe('short');
    const out = truncate('x'.repeat(500), 100);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.endsWith('[truncated]')).toBe(true);
    expect(truncate('x'.repeat(50), 5).length).toBe(5);
  });
  it('clip never exceeds max, ellipsis included', () => {
    expect(clip('abc', 10)).toBe('abc');
    const out = clip('y'.repeat(900), 500);
    expect(out.length).toBe(500);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('extractHunkHeaders', () => {
  it('keeps hunk headers only, never bodies', () => {
    const patch = '@@ -1,2 +1,3 @@ fn a\n context\n+SECRET_BODY\n-old\n@@ -9 +10 @@\n+more';
    expect(extractHunkHeaders(patch)).toEqual(['@@ -1,2 +1,3 @@ fn a', '@@ -9 +10 @@']);
    expect(extractHunkHeaders(null)).toEqual([]);
  });
});

describe('buildIntentUserMessage', () => {
  it('contains hunk headers but no diff body lines, and wraps blocks as untrusted', () => {
    const { message, sections } = buildIntentUserMessage({
      title: 'Add limiter',
      description: 'Adds a limiter',
      sources: [{ kind: 'spec', ref: 'a/b@main:s.md', status: 'fetched', text: 'SPEC TEXT' }],
      files: [{ path: 'src/a.ts', additions: 2, deletions: 1, patch: '@@ -1,2 +1,3 @@ ctx\n+BODY_ADDED\n-BODY_REMOVED' }],
    });
    expect(message).toContain('src/a.ts (+2/-1)');
    expect(message).toContain('@@ -1,2 +1,3 @@ ctx');
    expect(message).not.toContain('BODY_ADDED');
    expect(message).not.toContain('BODY_REMOVED');
    expect(message).toContain('<untrusted');
    expect(sections.map((s) => s.name)).toEqual(['pr_title', 'pr_description', 'linked_source_1', 'changed_files']);
  });

  it('marks an empty description and an unfetched source without inventing text', () => {
    const { message, sections } = buildIntentUserMessage({
      title: 't',
      description: null,
      sources: [{ kind: 'linked_issue', ref: 'a/b#1', status: 'unreachable' }],
      files: [],
    });
    expect(message).toContain('(empty)');
    expect(message).toContain('### linked_issue a/b#1 [unreachable]');
    expect(sections.find((s) => s.name === 'linked_source_1')!.source).toBe('unresolved_link');
  });
});

describe('finalizeConfidence', () => {
  it('caps by description and degraded sources, never raises', () => {
    expect(finalizeConfidence('high', { descriptionEmpty: true, fetchedCount: 0, degradedCount: 0 })).toBe('low');
    expect(finalizeConfidence('high', { descriptionEmpty: true, fetchedCount: 1, degradedCount: 0 })).toBe('medium');
    expect(finalizeConfidence('high', { descriptionEmpty: false, fetchedCount: 0, degradedCount: 1 })).toBe('medium');
    expect(finalizeConfidence('low', { descriptionEmpty: false, fetchedCount: 2, degradedCount: 0 })).toBe('low');
    expect(finalizeConfidence('high', { descriptionEmpty: false, fetchedCount: 0, degradedCount: 0 })).toBe('high');
  });
});

describe('mergeMissingContext', () => {
  it('adds a line per unreadable source, dedupes case-insensitively and caps at 10', () => {
    const sources: IntentSource[] = [
      { kind: 'spec', ref: 'a/b@m:s.md', status: 'unreachable', note: 'boom' },
      { kind: 'other', ref: 'https://x.io/p', status: 'unsupported' },
      { kind: 'pr_title', ref: '#1', status: 'included' },
    ];
    const out = mergeMissingContext(['Why?', 'why?'], sources, true);
    expect(out).toContain('The PR description is empty.');
    expect(out.filter((x) => x.toLowerCase() === 'why?')).toHaveLength(1);
    expect(out.some((x) => x.includes('spec a/b@m:s.md') && x.includes('boom'))).toBe(true);
    expect(out.some((x) => x.includes('https://x.io/p') && x.includes('unsupported'))).toBe(true);
    expect(mergeMissingContext(Array.from({ length: 15 }, (_, i) => `q${i}`), [], false)).toHaveLength(10);
  });
});

describe('isStale', () => {
  it('is stale when the head moved or the row has no sha', () => {
    expect(isStale('a', 'a')).toBe(false);
    expect(isStale('a', 'b')).toBe(true);
    expect(isStale(null, 'b')).toBe(true);
  });
});
