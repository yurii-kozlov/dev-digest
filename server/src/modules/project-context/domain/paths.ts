import { MAX_PATH } from './constants.js';

export type PathCheck = { ok: true } | { ok: false; reason: string };

/** Syntactic rules shared by doc and folder paths (no fs access; symlinks are the adapter's job). */
function checkSyntax(p: string): PathCheck {
  if (p.length === 0) return { ok: false, reason: 'path is empty' };
  if (p.length > MAX_PATH) return { ok: false, reason: `path is longer than ${MAX_PATH} characters` };
  if (p.includes('\0')) return { ok: false, reason: 'path contains a NUL byte' };
  if (p.includes('\\')) return { ok: false, reason: 'path contains a backslash' };
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p)) return { ok: false, reason: 'path is absolute' };
  const segments = p.split('/');
  if (segments.some((s) => s === '..')) return { ok: false, reason: 'path contains ".."' };
  if (segments.some((s) => s === '' || s === '.')) return { ok: false, reason: 'path has an empty or "." segment' };
  if (segments.includes('.git')) return { ok: false, reason: 'path is inside .git' };
  if (segments.includes('node_modules')) return { ok: false, reason: 'path is inside node_modules' };
  return { ok: true };
}

/** A repo-relative doc path: safe syntax and matches the configured doc globs. */
export function validateDocPath(p: string, isDocPath: (path: string) => boolean): PathCheck {
  const syntax = checkSyntax(p);
  if (!syntax.ok) return syntax;
  if (!isDocPath(p)) return { ok: false, reason: 'path does not match the project-context globs' };
  return { ok: true };
}

/**
 * A folder path must lie under a search root: a doc directly inside it would be
 * a doc path. Probing with a placeholder file keeps this glob-agnostic.
 */
export function validateFolderPath(p: string, isDocPath: (path: string) => boolean): PathCheck {
  const syntax = checkSyntax(p);
  if (!syntax.ok) return syntax;
  if (!isDocPath(`${p}/placeholder.md`)) {
    return { ok: false, reason: 'folder is not under a project-context search root' };
  }
  return { ok: true };
}
