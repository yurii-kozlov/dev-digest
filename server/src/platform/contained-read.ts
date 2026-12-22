import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';

/** Upper bound for a single file read off a checkout (sources, configs, docs). */
export const MAX_CHECKOUT_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Read a repository-relative file from a clone, or `null` when it can't be
 * read safely. A cloned repo is untrusted input — it can commit a symlink such
 * as `src/config.ts -> ../../../.env` that a plain `readFile(join(clone, rel))`
 * follows straight out of the checkout and into prompts, traces and the index.
 * Here the path must resolve (after symlinks) inside the clone, be a regular
 * file, and be at most `maxBytes`.
 *
 * Returns `null` for every refusal (escape, missing, directory, too big,
 * unreadable) — callers treat "no content" as "skip this file".
 */
export async function readContainedFile(
  cloneRoot: string,
  rel: string,
  opts: { maxBytes?: number } = {},
): Promise<string | null> {
  const maxBytes = opts.maxBytes ?? MAX_CHECKOUT_FILE_BYTES;
  if (!rel || isAbsolute(rel) || rel.includes('\0')) return null;
  try {
    const realRoot = await realpath(cloneRoot);
    const real = await realpath(resolve(realRoot, rel));
    if (real === realRoot || !real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) {
      return null;
    }
    const info = await stat(real);
    if (!info.isFile() || info.size > maxBytes) return null;
    return await readFile(real, 'utf8');
  } catch {
    return null;
  }
}

/** Whether a checkout folder exists and can be listed. */
export async function isReadableDir(path: string): Promise<boolean> {
  try {
    await readdir(path);
    return true;
  } catch {
    return false;
  }
}

/** Real path of the closest directory above `path` that exists. */
async function realpathOfNearestAncestor(path: string): Promise<string> {
  const parent = dirname(path);
  try {
    return await realpath(parent);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path) throw err;
    return realpathOfNearestAncestor(parent);
  }
}

export type ContainedBytes =
  | { status: 'ok'; bytes: Buffer }
  | { status: 'too_large'; size: number }
  | { status: 'missing' | 'unreadable' | 'invalid_path' };

/**
 * Like `readContainedFile`, but returns the raw bytes and says WHY a read was
 * refused, so callers can decode strictly and report a precise status.
 * `invalid_path` = lexically unsafe or resolving (via symlinks) outside the clone.
 */
export async function readContainedBytes(
  cloneRoot: string,
  rel: string,
  opts: { maxBytes?: number } = {},
): Promise<ContainedBytes> {
  const maxBytes = opts.maxBytes ?? MAX_CHECKOUT_FILE_BYTES;
  if (!rel || isAbsolute(rel) || rel.includes('\0') || rel.split(/[\\/]/).includes('..')) {
    return { status: 'invalid_path' };
  }
  let real: string;
  try {
    const realRoot = await realpath(cloneRoot);
    const inRoot = (p: string) => p.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep);
    const target = resolve(realRoot, rel);
    try {
      real = await realpath(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      // A new path may still sit under a directory that is symlinked outside.
      const parent = await realpathOfNearestAncestor(target);
      return { status: parent === realRoot || inRoot(parent) ? 'missing' : 'invalid_path' };
    }
    if (real === realRoot || !inRoot(real)) return { status: 'invalid_path' };
  } catch (err) {
    return { status: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
  }
  try {
    const info = await stat(real);
    if (!info.isFile()) return { status: 'unreadable' };
    if (info.size > maxBytes) return { status: 'too_large', size: info.size };
    return { status: 'ok', bytes: await readFile(real) };
  } catch {
    return { status: 'unreadable' };
  }
}
