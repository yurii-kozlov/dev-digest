/**
 * Cleaning of model (and repo) text before it is stored: no link and no fenced or
 * indented code survives in a section text, and inline code can be removed too.
 * The input is untrusted.
 */
import { MAX_ITEM_TEXT_CHARS, MAX_SECTION_BODY_CHARS, truncate } from './limits.js';

const HTML_TAG =
  /<\/?(?:a|img|script|iframe|pre|code|style|link|meta|base|form|input|button|object|embed|svg|video|audio|source|table|div|span|details|summary)\b[^<>]*>/gi;

/** A fence opener, also behind list or quote markers. */
const FENCE_OPEN = /^\s*(?:(?:[-*+]|\d{1,9}[.)]|>)\s*)*(`{3,}|~{3,})(.*)$/;
const LIST_PREFIX = /^\s*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)+/;
const INDENTED = /^(?: {4}| {0,3}\t)/;

function removeCodeBlocks(markdown: string): string {
  const out: string[] = [];
  let fence: { char: string; length: number } | null = null;
  // Whether an indented line would only continue the text above it.
  let afterText = false;

  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    // Quote markers go first, so quoted code is seen like any other code.
    const line = raw.replace(/^\s*(?:>[ \t]*)+/, '');
    if (fence) {
      const close = line.trim();
      if (close.length >= fence.length && close === fence.char.repeat(close.length)) fence = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    // Backticks later on the same line make it an inline span, not a fence.
    if (open && !(open[1]![0] === '`' && open[2]!.includes('`'))) {
      fence = { char: open[1]![0]!, length: open[1]!.length };
      afterText = false;
      continue;
    }

    // `-     x` is a code block inside a list item: keep one space after markers.
    const text = line.replace(LIST_PREFIX, (prefix) =>
      prefix.trimStart().replace(/[ \t]+/g, ' '),
    );
    if (text === line && INDENTED.test(line)) {
      if (afterText) out.push(line.trimStart());
      continue;
    }
    // A nested list item keeps a small indent; it can no longer become code.
    const nested = text !== line && /^[ \t]{2,}/.test(line) ? '  ' : '';
    out.push(nested + text);
    afterText = text.trim() !== '' && !/^\s*(?:#{1,6}\s|(?:[-*_]\s*){3,}$)/.test(text);
  }
  return out.join('\n');
}

function removeInlineCode(markdown: string): string {
  return markdown.replace(/(`+)(?:(?!\n[ \t]*\n)[\s\S])*?\1/g, '').replace(/`/g, '');
}

const LINK_RULES: ReadonlyArray<[RegExp, string]> = [
  [HTML_TAG, ''],
  // Inline links and images keep their label.
  [
    /!?\[((?:[^[\]]|\[[^[\]]*\])*)\]\(\s*(?:<[^<>\n]*>|(?:[^()\s]|\((?:[^()\s]|\([^()\s]*\))*\))*)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/g,
    '$1',
  ],
  // Reference definitions, then reference links.
  [/^[ \t]*(?:[-*+][ \t]+)?\[[^\]\n]+\]:.*$/gm, ''],
  [/!?\[([^[\]]*)\]\[[^[\]]*\]/g, '$1'],
  // Autolinks.
  [/<([a-z][a-z0-9+.-]{1,31}:[^<>\s]*)>/gi, '$1'],
  [/<([^<>\s@]+@[^<>\s]+)>/g, '$1'],
  // Bare URLs, `www.`, `//host` and e-mail addresses.
  [/[a-z][a-z0-9+.-]*:\/\//gi, ''],
  [/(?:mailto|javascript|vbscript|xmpp|data):(?=\S)/gi, ''],
  [/(?<![a-z0-9])www\./gi, ''],
  [/(^|[^A-Za-z0-9:/])\/\/(?=[A-Za-z0-9[])/gm, '$1'],
  [/([A-Za-z0-9._+-]+)@([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.[A-Za-z]{2,})/g, '$1 at $2'],
  // Whatever still looks like link syntax is broken apart.
  [/\]([([:])/g, '] $1'],
];

function neutraliseLinks(markdown: string): string {
  let text = markdown;
  // Removing one form can reveal another, so repeat until nothing changes.
  for (;;) {
    const next = LINK_RULES.reduce((value, [pattern, to]) => value.replace(pattern, to), text);
    if (next === text) return text;
    text = next;
  }
}

/** A section body: markdown without links and code blocks, within the limit. */
export function cleanBody(markdown: string, opts: { inlineCode: boolean }): string {
  // Cut oversized input early, so the rules never run over a huge text.
  let text = removeCodeBlocks(markdown.slice(0, MAX_SECTION_BODY_CHARS * 4));
  if (!opts.inlineCode) text = removeInlineCode(text);
  text = neutraliseLinks(text)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return truncate(text, MAX_SECTION_BODY_CHARS);
}

/** An item note or a link label: one line of plain text. */
export function plainText(value: string): string {
  const text = cleanBody(value, { inlineCode: true })
    .replace(/`|\*\*|__/g, '')
    .replace(/^\s*(?:#{1,6}|[-*+])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return truncate(text, MAX_ITEM_TEXT_CHARS);
}
