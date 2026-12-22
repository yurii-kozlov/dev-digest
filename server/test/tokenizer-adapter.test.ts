/** The default token counter (js-tiktoken cl100k_base) with its chars/4 fallback. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

describe('TiktokenTokenizer.count', () => {
  afterEach(() => {
    vi.doUnmock('js-tiktoken');
    vi.resetModules();
  });

  it('B-1: counts special-token text as ordinary text and stays exact afterwards', () => {
    const tokenizer = new TiktokenTokenizer();
    // cl100k_base counts; the chars/4 heuristic would give 4 and 3.
    expect([tokenizer.count('<|endoftext|>'), tokenizer.count('hello world')]).toEqual([7, 2]);
  });

  it('keeps the exact count of prose, code and short separator lines', () => {
    const tokenizer = new TiktokenTokenizer();
    const prose =
      'This pull request moves the retry logic into one helper, so every adapter backs off the same way.';
    const code =
      'export function approxTokens(text: string): number {\n  return Math.ceil(text.length / 4);\n}\n';

    expect({
      prose: tokenizer.count(prose),
      longProse: tokenizer.count(`${prose}\n`.repeat(100)),
      code: tokenizer.count(code),
      boxLine: tokenizer.count('─'.repeat(80)),
      equalsLine: tokenizer.count('='.repeat(80)),
    }).toEqual({ prose: 20, longProse: 2000, code: 21, boxLine: 10, equalsLine: 1 });
  });

  // `exact` is the cl100k_base count of the whole string. The count enforces a
  // token budget, so it may be a little above it but never far below.
  it.each([
    { char: '─', exact: 500 },
    { char: '=', exact: 63 },
    { char: 'a', exact: 500 },
  ])(
    'B-6: counts 4,000 unbroken "$char" quickly and close to the exact count',
    ({ char, exact }) => {
      const tokenizer = new TiktokenTokenizer();
      tokenizer.count('warm up'); // loading the ranks is not what is timed
      const text = char.repeat(4000);

      const started = performance.now();
      const count = tokenizer.count(text);
      const elapsed = performance.now() - started;

      expect(count).toBeGreaterThanOrEqual(Math.floor(exact * 0.9));
      expect(count).toBeLessThanOrEqual(Math.ceil(exact * 1.5));
      // Today: 12.7 s for "─" and about 1 s for the others; prose takes 1 ms.
      expect(elapsed).toBeLessThan(500);
    },
    30_000,
  );

  it('B-6: stays exact for ordinary text after an unbroken run of 4,000,000 characters', () => {
    const tokenizer = new TiktokenTokenizer();
    tokenizer.count('─'.repeat(4_000_000));
    // The chars/4 fallback would give 3.
    expect(tokenizer.count('hello world')).toBe(2);
  });

  // `exact` is the plain cl100k_base count, computed outside the test: the exact
  // encoder takes seconds on these runs.
  it.each([
    { name: 'mixed symbols', text: '─='.repeat(2000), exact: 4000 },
    { name: 'mixed whitespace', text: ' \t'.repeat(2000), exact: 1999 },
  ])('B-6: counts a 4,000-character run of $name quickly and not far below', ({ text, exact }) => {
    const tokenizer = new TiktokenTokenizer();
    tokenizer.count('warm up'); // loading the ranks is not what is timed

    const started = performance.now();
    const count = tokenizer.count(text);
    const elapsed = performance.now() - started;

    expect(count).toBeGreaterThanOrEqual(Math.floor(exact * 0.9));
    expect(elapsed).toBeLessThan(500);
  });

  it('falls back to chars/4 when the encoder cannot be loaded', async () => {
    vi.resetModules();
    vi.doMock('js-tiktoken', () => ({
      getEncoding: () => {
        throw new Error('no ranks');
      },
    }));
    const { TiktokenTokenizer: Unloadable } = await import('../src/adapters/tokenizer/index.js');
    expect(new Unloadable().count('hello world')).toBe(3);
  });
});
