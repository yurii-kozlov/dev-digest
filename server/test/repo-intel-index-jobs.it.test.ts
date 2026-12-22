/**
 * Index jobs on a JobRunner with few slots and a short time limit: waiting for a
 * repo's turn takes neither a slot nor time (SPEC-06 NFR-3; user decision, B-5).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { cleanupTempDirs, insertRepo, tempDir } from './helpers/project-context.js';
import { Container } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import { JobRunner, type JobRunnerOptions } from '../src/platform/jobs.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { acquireRepoTurn } from '../src/modules/repo-intel/index-queue.js';
import {
  INDEX_JOB_KIND,
  REFRESH_JOB_KIND,
  RESYNC_JOB_KIND,
} from '../src/modules/repo-intel/constants.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > end) return false;
    await sleep(25);
  }
  return true;
}

d('index jobs and the repo turn (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  const releases: Array<() => void> = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterEach(() => {
    for (const release of releases.splice(0)) release();
  });
  afterAll(async () => {
    await pg?.stop();
    await cleanupTempDirs();
  });

  /** The real index job handlers on a small runner; `sync` is the slow part of a resync. */
  function setup(opts: JobRunnerOptions, sync: (repo: string) => Promise<void>) {
    const git = new MockGitClient();
    git.sync = async (ref) => {
      await sync(ref.name);
      return { head: 'sha-1' };
    };
    const container = new Container(
      loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      pg.handle.db,
      { git },
    );
    const jobs = new JobRunner(pg.handle.db, opts);
    (container as unknown as { jobs: JobRunner }).jobs = jobs;
    new RepoIntelService(container).registerIndexJobHandlers();
    return jobs;
  }

  const addRepo = async () => insertRepo(pg.handle.db, workspaceId, await tempDir());

  const statusOf = async (jobId: string) => {
    const [row] = await pg.handle.db.select().from(t.jobs).where(eq(t.jobs.id, jobId));
    return row!.status;
  };
  const finished = async (ids: string[]) => {
    const all = await Promise.all(ids.map(statusOf));
    return all.every((s) => s === 'done' || s === 'failed');
  };

  it('SPEC-06 NFR-3: B-5: jobs waiting on one repo do not stop a job of another repo', async () => {
    const a = await addRepo();
    const b = await addRepo();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    releases.push(open);
    const synced: string[] = [];
    const jobs = setup({ concurrency: 2, retries: 0, timeoutMs: 20_000 }, async (name) => {
      synced.push(name);
      if (name === a.name) await gate;
    });
    const enqueue = (kind: string, repoId: string) => jobs.enqueue(workspaceId, kind, { repoId });

    const onA = [(await enqueue(RESYNC_JOB_KIND, a.id)).id];
    expect(await until(() => synced.includes(a.name), 5000)).toBe(true);
    for (const kind of [REFRESH_JOB_KIND, INDEX_JOB_KIND, RESYNC_JOB_KIND]) {
      onA.push((await enqueue(kind, a.id)).id);
    }
    const onB = (await enqueue(RESYNC_JOB_KIND, b.id)).id;

    const ranWhileAWasBusy = await until(() => finished([onB]), 4000);
    open();
    expect(await until(() => finished([...onA, onB]), 15_000)).toBe(true);

    expect(ranWhileAWasBusy).toBe(true);
    expect(await Promise.all([...onA, onB].map(statusOf))).toEqual(Array(5).fill('done'));
  }, 30_000);

  it("SPEC-06 NFR-3: B-5: the time limit of a job starts when its repo's turn has come", async () => {
    const repo = await addRepo();
    const jobs = setup({ concurrency: 3, retries: 0, timeoutMs: 1600 }, () => sleep(1000));
    // The turn is taken, as during an onboarding fact collection.
    const release = await acquireRepoTurn(repo.id);
    releases.push(release);

    const job = await jobs.enqueue(workspaceId, RESYNC_JOB_KIND, { repoId: repo.id });
    await sleep(1200);
    releases.splice(0);
    release();

    expect(await until(() => finished([job.id]), 8000)).toBe(true);
    expect(await statusOf(job.id)).toBe('done');
  }, 20_000);
});
