import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, readFile, access, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';

/**
 * SPEC-06 AC-13 — a folder at a repo's clone path means "this repo is cloned",
 * so the adapter may only let it appear there once the clone is complete.
 *
 * A `git` wrapper on PATH stands between the adapter and the real git: after the
 * real `clone` has written its files, but before the command reports back, it
 * records whether the final path already exists. It can then fail the command,
 * like a git process killed mid-write that could not clean up after itself.
 */

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    .toString()
    .trim();

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

let work: string;
let origin: string;
let realGit: string;
let originalPath: string | undefined;
let caseNo = 0;

/** Fresh clone dir, wrapper and ref for each test. */
let client: SimpleGitClient;
let finalPath: string;
let seenDuringClone: string;
let failFlag: string;
const ref = { owner: 'acme', name: 'widgets' };

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'dd-git-atomic-'));
  realGit = execFileSync('/bin/sh', ['-c', 'command -v git']).toString().trim();

  const upstream = join(work, 'upstream');
  await mkdir(upstream);
  run(upstream, 'init', '-q', '-b', 'main');
  run(upstream, 'config', 'user.email', 't@example.com');
  run(upstream, 'config', 'user.name', 't');
  await writeFile(join(upstream, 'README.md'), 'hello\n');
  run(upstream, 'add', '.');
  run(upstream, 'commit', '-q', '-m', 'init');
  origin = join(work, 'origin.git');
  run(work, 'clone', '-q', '--bare', upstream, origin);
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

beforeEach(async () => {
  const dir = join(work, `case-${++caseNo}`);
  const bin = join(dir, 'bin');
  await mkdir(bin, { recursive: true });
  client = new SimpleGitClient(join(dir, 'clones'));
  finalPath = client.clonePathFor(ref);
  seenDuringClone = join(dir, 'seen-during-clone');
  failFlag = join(dir, 'fail-clone');
  const wrapper = join(bin, 'git');
  await writeFile(
    wrapper,
    `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = clone ]; then
    "${realGit}" "$@" || exit $?
    if [ -e "${finalPath}" ]; then echo present; else echo absent; fi > "${seenDuringClone}"
    if [ -f "${failFlag}" ]; then echo 'fatal: simulated clone failure' >&2; exit 128; fi
    exit 0
  fi
done
exec "${realGit}" "$@"
`,
  );
  await chmod(wrapper, 0o755);
  originalPath = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${originalPath}`;
});

afterEach(() => {
  process.env.PATH = originalPath;
});

describe('SimpleGitClient.clone — the final path only holds a complete clone', () => {
  it('SPEC-06 AC-13: B-11 nothing exists at the final path while the clone is still running', async () => {
    const { path } = await client.clone(ref, origin);

    expect(await readFile(seenDuringClone, 'utf8')).toBe('absent\n');
    expect(path).toBe(finalPath);
    expect(await readFile(join(finalPath, 'README.md'), 'utf8')).toBe('hello\n');
  });

  it('SPEC-06 AC-13: B-11 a failed clone leaves nothing at the final path, and a retry works', async () => {
    await writeFile(failFlag, '');
    await expect(client.clone(ref, origin)).rejects.toThrow('simulated clone failure');
    expect(await exists(finalPath)).toBe(false);

    await rm(failFlag);
    await expect(client.clone(ref, origin)).resolves.toEqual({ path: finalPath });
    expect(await readFile(join(finalPath, 'README.md'), 'utf8')).toBe('hello\n');
  });

  it('SPEC-06 AC-13: B-11 cloning over a leftover partial folder replaces it with a complete clone', async () => {
    await mkdir(finalPath, { recursive: true });
    await writeFile(join(finalPath, 'leftover.txt'), 'partial\n');

    await client.clone(ref, origin);

    expect(await readFile(join(finalPath, 'README.md'), 'utf8')).toBe('hello\n');
    expect(await exists(join(finalPath, '.git'))).toBe(true);
    expect(await exists(join(finalPath, 'leftover.txt'))).toBe(false);
  });
});
