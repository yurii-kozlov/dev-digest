import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { GitClient, RepoRef } from '@devdigest/shared';
import { readContainedBytes } from '../../platform/contained-read.js';

const execFileAsync = promisify(execFile);

/** Largest doc the studio reads (256 KB). */
export const DOC_MAX_BYTES = 262_144;

export type DocReadStatus = 'missing' | 'too_large' | 'unreadable' | 'invalid_path';

export type DocReadResult =
  | { status: 'ok'; text: string; bytes: number; sha256: string }
  | { status: DocReadStatus; /** Real size on disk when known (too_large); content was not read. */ bytes?: number };

/** `complete: false` when some entries could not be listed: an absent path may still exist. */
export interface DocListing {
  files: string[];
  complete: boolean;
}

/**
 * Port: read-only access to the docs of a cloned repo. Implemented here (outer
 * ring); the project-context module consumes it structurally.
 */
export interface DocFileSource {
  /**
   * Every repo-relative file under `root` (".git/" and "node_modules/" never listed, symlinks not followed).
   * Rejects when the listing failed with no output at all.
   */
  listFiles(root: string): Promise<DocListing>;
  readDoc(root: string, rel: string): Promise<DocReadResult>;
  /**
   * Which of `literals` occur in files under `root` outside `excludeGlobs` (fixed-string search).
   * Null when the search cannot be performed; a failed search may also reject.
   */
  findLiterals(root: string, literals: string[], excludeGlobs: string[]): Promise<Set<string> | null>;
  headSha(repo: RepoRef): Promise<string>;
}

let rgPathCache: string | null | undefined;
async function resolveRg(): Promise<string | null> {
  if (rgPathCache !== undefined) return rgPathCache;
  try {
    const mod = (await import(/* @vite-ignore */ '@vscode/ripgrep' as string)) as { rgPath?: string };
    rgPathCache = mod.rgPath ?? null;
  } catch {
    rgPathCache = null;
  }
  return rgPathCache;
}

const SKIP_DIRS = new Set(['.git', 'node_modules']);
const RG_BASE = ['--no-config', '--no-follow', '--hidden', '--no-ignore', '-g', '!.git', '-g', '!node_modules'];
const RG_MAX_BUFFER = 64 * 1024 * 1024;

/**
 * rg exits 2 when some files could not be read; stdout still lists the others.
 * Returns that partial output, or null when `err` is any other failure.
 */
function partialOutput(err: unknown): { stdout: string; errors: number } | null {
  const e = err as { code?: unknown; stdout?: unknown; stderr?: unknown };
  if (e.code !== 2 || typeof e.stdout !== 'string') return null;
  const errors = typeof e.stderr === 'string' ? e.stderr.split('\n').filter(Boolean).length : 0;
  return { stdout: e.stdout, errors };
}

/** Receives counts only: never paths or content. */
export interface DocFilesLog {
  warn(obj: Record<string, unknown>, msg: string): void;
}

const consoleLog: DocFilesLog = { warn: (obj, msg) => console.warn(msg, obj) };

async function walk(root: string, dir = ''): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  for (const e of entries) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...(await walk(root, rel)));
    } else if (e.isFile()) out.push(rel);
  }
  return out;
}

export class FsDocFileSource implements DocFileSource {
  constructor(
    private git: Pick<GitClient, 'currentHead'>,
    private log: DocFilesLog = consoleLog,
  ) {}

  async listFiles(root: string): Promise<DocListing> {
    const rg = await resolveRg();
    if (!rg) return { files: await walk(root), complete: true };
    let stdout: string;
    let complete = true;
    try {
      // argv array, no shell; the root is the cwd and the path operand follows `--`.
      ({ stdout } = await execFileAsync(rg, [...RG_BASE, '--files', '--', '.'], {
        cwd: root,
        maxBuffer: RG_MAX_BUFFER,
      }));
    } catch (err) {
      // rg exits 1 when nothing matched (empty repo).
      if ((err as { code?: number }).code === 1) return { files: [], complete: true };
      const partial = partialOutput(err);
      if (!partial) throw err;
      // No output at all cannot be told apart from a listing that did not run. The rg message names paths.
      if (!partial.stdout) throw new Error('project doc listing failed');
      complete = false;
      this.log.warn({ errors: partial.errors }, 'project doc listing skipped unreadable entries');
      stdout = partial.stdout;
    }
    const files = stdout
      .split('\n')
      .filter(Boolean)
      .map((p) => p.replace(/^\.\//, ''));
    return { files, complete };
  }

  async readDoc(root: string, rel: string): Promise<DocReadResult> {
    const res = await readContainedBytes(root, rel, { maxBytes: DOC_MAX_BYTES });
    if (res.status === 'too_large') return { status: 'too_large', bytes: res.size };
    if (res.status !== 'ok') return { status: res.status };
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(res.bytes);
      return {
        status: 'ok',
        text,
        bytes: res.bytes.length,
        sha256: createHash('sha256').update(res.bytes).digest('hex'),
      };
    } catch {
      return { status: 'unreadable' };
    }
  }

  async findLiterals(root: string, literals: string[], excludeGlobs: string[]): Promise<Set<string> | null> {
    const wanted = [...new Set(literals)].filter((l) => l.length > 0 && !/[\r\n\0]/.test(l));
    if (wanted.length === 0) return new Set();
    const rg = await resolveRg();
    if (!rg) return null;
    // Longest first so a long literal is not masked by a shorter prefix of itself.
    wanted.sort((a, b) => b.length - a.length);
    const dir = await mkdtemp(join(tmpdir(), 'dd-lits-'));
    try {
      const file = join(dir, 'patterns.txt');
      await writeFile(file, wanted.join('\n') + '\n', { mode: 0o600 });
      const args = [
        ...RG_BASE,
        '-F',
        '-o',
        '--no-filename',
        '--no-line-number',
        '--max-filesize',
        '1M',
        ...excludeGlobs.flatMap((g) => ['-g', `!${g}`]),
        '-f',
        file,
        '--',
        '.',
      ];
      let stdout = '';
      try {
        ({ stdout } = await execFileAsync(rg, args, { cwd: root, maxBuffer: RG_MAX_BUFFER }));
      } catch (err) {
        if ((err as { code?: number }).code !== 1) {
          const partial = partialOutput(err);
          if (!partial) throw err;
          this.log.warn({ errors: partial.errors }, 'project doc code search skipped unreadable entries');
          // Exit 2 with no output at all cannot be told apart from a search that did not run.
          if (!partial.stdout) return null;
          stdout = partial.stdout;
        }
      }
      const matched = new Set(stdout.split('\n').filter(Boolean));
      const found = new Set<string>();
      for (const lit of wanted) {
        if (matched.has(lit)) found.add(lit);
        else for (const m of matched) if (m.includes(lit)) { found.add(lit); break; }
      }
      return found;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  headSha(repo: RepoRef): Promise<string> {
    return this.git.currentHead(repo);
  }
}
