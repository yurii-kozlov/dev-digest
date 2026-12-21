import { CHUNK_MAX_TOKENS } from './constants.js';

export interface DocChunk {
  /** Nearest preceding heading text, or null before the first heading. */
  heading: string | null;
  text: string;
  tokens: number;
}

type Count = (s: string) => number;

/** Split an oversized block on paragraph, then line, then character boundaries. */
function splitToFit(text: string, count: Count, max: number): string[] {
  if (count(text) <= max) return [text];
  for (const sep of ['\n\n', '\n']) {
    const parts = text.split(sep);
    if (parts.length > 1) {
      const out: string[] = [];
      let cur = '';
      for (const part of parts) {
        const next = cur ? cur + sep + part : part;
        if (cur && count(next) > max) {
          out.push(...splitToFit(cur, count, max));
          cur = part;
        } else cur = next;
      }
      if (cur) out.push(...splitToFit(cur, count, max));
      return out;
    }
  }
  if (text.length <= 1) return [text];
  // A single huge line: halve until it fits.
  const mid = Math.ceil(text.length / 2);
  return [...splitToFit(text.slice(0, mid), count, max), ...splitToFit(text.slice(mid), count, max)];
}

/** Split markdown into heading sections, each at most `maxTokens` (default 800) tokens. */
export function chunkDoc(text: string, count: Count, maxTokens = CHUNK_MAX_TOKENS): DocChunk[] {
  const sections: { heading: string | null; lines: string[] }[] = [{ heading: null, lines: [] }];
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    const f = /^(```|~~~)/.exec(line)?.[1];
    if (f) fence = fence === null ? f : fence === f ? null : fence;
    const h = fence === null ? /^#{1,6}\s+(.*)$/.exec(line) : null;
    if (h) sections.push({ heading: (h[1] as string).trim(), lines: [line] });
    else (sections[sections.length - 1] as { lines: string[] }).lines.push(line);
  }
  const chunks: DocChunk[] = [];
  for (const s of sections) {
    const body = s.lines.join('\n').trim();
    if (!body) continue;
    for (const piece of splitToFit(body, count, maxTokens)) {
      const t = piece.trim();
      if (t) chunks.push({ heading: s.heading, text: t, tokens: count(t) });
    }
  }
  return chunks;
}
