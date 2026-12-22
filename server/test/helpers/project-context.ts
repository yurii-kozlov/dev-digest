import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as t from '../../src/db/schema.js';
import type { PgFixture } from './pg.js';

/** Real working copies and rows for the project-context integration tests. */

type Db = PgFixture['handle']['db'];
type Files = Record<string, string | Buffer>;

const dirs: string[] = [];

export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dd-pc-'));
  dirs.push(dir);
  return dir;
}

export async function cleanupTempDirs(): Promise<void> {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
}

export async function writeFiles(root: string, files: Files): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), content);
  }
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  );
}

export function commitAll(cwd: string, message: string): void {
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-m', message);
}

/** An upstream repo and a clone of it, both on `main`. */
export async function clonedRepo(files: Files): Promise<{ origin: string; clone: string }> {
  const base = await tempDir();
  const origin = join(base, 'origin');
  await mkdir(origin);
  git(origin, 'init', '-b', 'main');
  await writeFiles(origin, files);
  commitAll(origin, 'init');
  const clone = join(base, 'clone');
  git(base, 'clone', origin, clone);
  return { origin, clone };
}

let seq = 0;

export async function insertRepo(db: Db, workspaceId: string, clonePath: string | null) {
  const name = `pc-repo-${seq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath })
    .returning();
  return repo!;
}

export async function insertPr(db: Db, workspaceId: string, repoId: string) {
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId,
      number: 1000 + seq++,
      title: 'Change config',
      author: 'dev',
      branch: 'feat/x',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
    })
    .returning();
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  debug: true,\n   redisUrl: x,',
  });
  return pr!;
}
