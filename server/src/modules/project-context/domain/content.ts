import { MAX_DOC_BYTES } from './constants.js';

export type ContentCheck =
  | { ok: true; bytes: number }
  | { ok: false; code: 'invalid_doc_content' | 'doc_too_large'; reason: string };

/** True when a UTF-16 string holds an unpaired surrogate (cannot be encoded as UTF-8). */
function hasLoneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = s.charCodeAt(i + 1);
      if (n >= 0xdc00 && n <= 0xdfff) i++;
      else return true;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

/** Text of a created, uploaded or saved doc: `.md` path, no NUL, valid text, at most 256 KB. */
export function validateDocContent(path: string, content: string): ContentCheck {
  if (!path.toLowerCase().endsWith('.md')) {
    return { ok: false, code: 'invalid_doc_content', reason: 'only .md documents are supported' };
  }
  if (content.includes('\0')) {
    return { ok: false, code: 'invalid_doc_content', reason: 'content contains a NUL byte' };
  }
  if (hasLoneSurrogate(content)) {
    return { ok: false, code: 'invalid_doc_content', reason: 'content is not valid UTF-8 text' };
  }
  const bytes = new TextEncoder().encode(content).length;
  if (bytes > MAX_DOC_BYTES) {
    return { ok: false, code: 'doc_too_large', reason: `content is larger than ${MAX_DOC_BYTES} bytes` };
  }
  return { ok: true, bytes };
}
