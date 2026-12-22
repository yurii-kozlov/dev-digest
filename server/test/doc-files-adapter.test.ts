import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FsDocFileSource } from '../src/adapters/doc-files/index.js';

const files = new FsDocFileSource({ currentHead: async () => 'head' });

let base: string;
let root: string;

async function put(dir: string, rel: string, content: string | Buffer) {
  await mkdir(dirname(join(dir, rel)), { recursive: true });
  await writeFile(join(dir, rel), content);
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'dd-docfiles-'));
  root = join(base, 'clone');
  await put(base, 'secret.md', 'outside the clone');
  await mkdir(join(base, 'outside-dir'));
  await put(root, 'specs/a.md', 'Use `rateLimit`, `--pre=touch`, `onlyInDoc`.\n');
  await put(root, 'specs/latin1.md', Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
  await put(root, 'specs/big.md', 'a'.repeat(300 * 1024));
  await put(root, '.git/specs/hidden.md', 'x');
  await put(root, 'node_modules/pkg/docs/dep.md', 'x');
  await put(root, '.devdigest/specs/dot.md', 'x');
  await put(root, 'src/code.ts', 'export const rateLimit = 1; // --pre=touch\n');
  await symlink(join(base, 'secret.md'), join(root, 'specs/escape.md'));
  await symlink(join(base, 'outside-dir'), join(root, 'specs/outdir'));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('FsDocFileSource', () => {
  it('AC-4: a readable doc returns its text, size and a content hash', async () => {
    const res = await files.readDoc(root, '.devdigest/specs/dot.md');

    expect(res).toMatchObject({ status: 'ok', text: 'x', bytes: 1 });
    expect(res.status === 'ok' && res.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('AC-6: a symlink pointing outside the working copy is invalid_path, never read', async () => {
    expect(await files.readDoc(root, 'specs/escape.md')).toEqual({ status: 'invalid_path' });
    expect(await files.readDoc(root, '../secret.md')).toEqual({ status: 'invalid_path' });
  });

  it('AC-6: a new path under a directory symlinked outside the working copy is invalid_path', async () => {
    expect(await files.readDoc(root, 'specs/outdir/new.md')).toEqual({ status: 'invalid_path' });
  });

  it('AC-13: latin-1 text is unreadable, a 300 KB file is too_large with its real size, a gone file is missing', async () => {
    expect(await files.readDoc(root, 'specs/latin1.md')).toEqual({ status: 'unreadable' });
    expect(await files.readDoc(root, 'specs/big.md')).toEqual({ status: 'too_large', bytes: 300 * 1024 });
    expect(await files.readDoc(root, 'specs/nope.md')).toEqual({ status: 'missing' });
  });

  it('NFR-5: listing includes dot-directories but never .git/, node_modules/ or symlinked entries', async () => {
    const listed = (await files.listFiles(root)).files.sort();

    expect(listed).toEqual([
      '.devdigest/specs/dot.md',
      'specs/a.md',
      'specs/big.md',
      'specs/latin1.md',
      'src/code.ts',
    ]);
  });

  it('AC-13: literals are found only in non-excluded files', async () => {
    const found = await files.findLiterals(root, ['rateLimit', 'onlyInDoc', 'absent'], ['**/specs/**/*.md']);

    expect([...found]).toEqual(['rateLimit']);
  });

  it('AC-13: a literal starting with "-" is searched as text, not read as a flag', async () => {
    const found = await files.findLiterals(root, ['--pre=touch', '--files'], ['**/specs/**/*.md']);

    expect([...found]).toEqual(['--pre=touch']);
  });
});

/** chmod 000 does not stop root from reading. */
const isRoot = process.getuid?.() === 0;

describe.skipIf(isRoot)('FsDocFileSource with unreadable entries', () => {
  let locked: string;
  const warn = vi.fn();
  const source = new FsDocFileSource({ currentHead: async () => 'head' }, { warn });

  beforeAll(async () => {
    locked = join(base, 'locked-clone');
    await put(locked, 'specs/a.md', 'x');
    await put(locked, 'src/code.ts', 'const rateLimit = 1;\n');
    await put(locked, 'src/secret.ts', 'const hidden = 1;\n');
    await put(locked, 'private/b.md', 'x');
    await chmod(join(locked, 'src/secret.ts'), 0o000);
    await chmod(join(locked, 'private'), 0o000);
  });

  afterAll(async () => {
    await chmod(join(locked, 'private'), 0o700);
  });

  it('AC-1/NFR-2: listing returns the readable files and warns with a count only (B-30)', async () => {
    warn.mockClear();

    const listing = await source.listFiles(locked);

    expect(listing.complete).toBe(false);
    expect(listing.files.sort()).toEqual(['specs/a.md', 'src/code.ts', 'src/secret.ts']);
    expect(warn).toHaveBeenCalledWith({ errors: 1 }, expect.any(String));
  });

  it('AC-13: the code search still reports matches from the readable files (B-30)', async () => {
    const found = await source.findLiterals(locked, ['rateLimit', 'hidden'], []);

    expect(found && [...found]).toEqual(['rateLimit']);
  });
});
