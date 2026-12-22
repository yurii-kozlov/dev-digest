/**
 * tokenizer adapter — token counter for the repo-map budget search (T3).
 *
 * The repo-map renderer (pipeline/repo-map.ts) binary-searches the largest set
 * of symbols that fits a token budget; that loop calls `count()` ≤ ~13 times.
 *
 * Default impl: js-tiktoken `cl100k_base` (pure-JS, no natives). The encoder is
 * lazy-initialised (loading the BPE ranks is the heavy part) and any failure
 * falls back to the `ceil(chars / 4)` heuristic — the renderer must never throw.
 *
 * Scope: in-process, ONLY under modules/repo-intel. Swappable in tests via a
 * mock counter (ContainerOverrides.tokenizer).
 */
import { getEncoding, type Tiktoken } from 'js-tiktoken';

export interface Tokenizer {
  count(text: string): number;
}

/** Heuristic fallback used before/instead of a real encoder. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * js-tiktoken's merge step is at least quadratic in the length of one piece (a run
 * the cl100k_base pattern does not split), and authors of PRs choose the text. A
 * run over MAX_RUN_BYTES is therefore encoded in short chunks; anything
 * shorter keeps its exact count, a split run may count slightly high.
 */
const MAX_RUN_BYTES = 256;
const CHUNK_BYTES = 96;
// One cl100k token holds up to 128 spaces: smaller chunks would over-count a lot.
const WHITESPACE_CHUNK_BYTES = 128;
// Runs of 64+ letters, symbols or whitespace: fewer code points cannot exceed
// MAX_RUN_BYTES. The upper bound matters too: on a run of millions of characters
// an open `{64,}` overflows the regex stack, so a longer run is matched in slices.
const LONG_RUN_RE = /\p{L}{64,1024}|[^\s\p{L}\p{N}]{64,1024}|\s{64,1024}/gu;

/** `text` cut inside its over-long runs only, never inside a surrogate pair. */
function splitLongRuns(text: string): string[] {
  const parts: string[] = [];
  let from = 0;
  for (const { 0: run, index } of text.matchAll(LONG_RUN_RE)) {
    if (Buffer.byteLength(run) <= MAX_RUN_BYTES) continue;
    const limit = /^\s/.test(run) ? WHITESPACE_CHUNK_BYTES : CHUNK_BYTES;
    let pos = index;
    let bytes = 0;
    for (const char of run) {
      const size = Buffer.byteLength(char);
      if (bytes + size > limit) {
        parts.push(text.slice(from, pos));
        from = pos;
        bytes = 0;
      }
      bytes += size;
      pos += char.length;
    }
  }
  parts.push(text.slice(from));
  return parts;
}

export class TiktokenTokenizer implements Tokenizer {
  private enc?: Tiktoken;
  private broken = false;

  count(text: string): number {
    if (this.broken) return approxTokens(text);
    try {
      this.enc ??= getEncoding('cl100k_base');
      // No special tokens: text such as `<|endoftext|>` in a diff or document is
      // ordinary text, not a reason to fail.
      // Chunks of a repeated character are identical: encode each one once.
      const seen = new Map<string, number>();
      let total = 0;
      for (const part of splitLongRuns(text)) {
        let n = seen.get(part);
        if (n === undefined) seen.set(part, (n = this.enc.encode(part, [], []).length));
        total += n;
      }
      return total;
    } catch {
      // BPE load failed once — don't retry per call; stick to the heuristic.
      this.broken = true;
      return approxTokens(text);
    }
  }
}
