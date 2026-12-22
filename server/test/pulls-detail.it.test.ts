/** `GET /pulls/:id` saves the head commit, body and files together (8/AC-7, AC-8). */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { PrDetail } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient, type MockGitHubOptions } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

let seq = 0;

const fresh = (sha: string, files: string[]): Partial<PrDetail> => ({
  head_sha: sha,
  body: `body of ${sha}`,
  additions: files.length,
  deletions: 0,
  files_count: files.length,
  files: files.map((path) => ({ path, additions: 1, deletions: 0, patch: `@@ -1 +1 @@\n+${sha}` })),
  commits: [{ sha, message: 'm', author: 'a', committed_at: '2026-12-01T00:00:00.000Z' }],
  linked_issue: { number: 7, title: 'Issue seven', body: 'why', state: 'open' },
});

d('PR detail refresh (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const appWith = (opts: MockGitHubOptions) =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { github: new MockGitHubClient(opts) },
    });

  async function setupPr(ws = workspaceId) {
    const name = `pulls-detail-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 5,
        title: 'x',
        author: 'a',
        branch: 'feat',
        base: 'main',
        headSha: 'sha-old',
        body: 'old body',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    await pg.handle.db
      .insert(t.prFiles)
      .values({ prId: pr!.id, path: 'old.ts', additions: 1, deletions: 0 });
    return pr!;
  }

  async function storedState(prId: string) {
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
    const commits = await pg.handle.db.select().from(t.prCommits).where(eq(t.prCommits.prId, prId));
    return {
      headSha: pr!.headSha,
      body: pr!.body,
      filesCount: pr!.filesCount,
      files: files.map((f) => f.path).sort(),
      commits: commits.map((c) => c.sha),
    };
  }

  it('8/AC-7: a new head commit, body and files are stored together, and the payload is unchanged', async () => {
    const app = await appWith({ detail: fresh('sha-new', ['a.ts', 'b.ts']) });
    const pr = await setupPr();

    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ...(await new MockGitHubClient({ detail: fresh('sha-new', ['a.ts', 'b.ts']) }).getPullRequest(
        { owner: 'acme', name: 'x' },
        5,
      )),
      id: pr.id,
    });
    expect(res.json().linked_issue).toEqual({ number: 7, title: 'Issue seven', body: 'why', state: 'open' });
    expect(await storedState(pr.id)).toEqual({
      headSha: 'sha-new',
      body: 'body of sha-new',
      filesCount: 2,
      files: ['a.ts', 'b.ts'],
      commits: ['sha-new'],
    });
    await app.close();
  });

  const STORED_AT = '2026-12-02T00:00:00.000Z';
  it.each([
    ['as new as', STORED_AT],
    ['newer than', '2026-12-03T00:00:00.000Z'],
    ['without an update time against', undefined],
  ])('saves a detail %s the stored PR', async (_case, updatedAt) => {
    const app = await appWith({ detail: { ...fresh('sha-new', ['a.ts']), updated_at: updatedAt } });
    const pr = await setupPr();
    await pg.handle.db
      .update(t.pullRequests)
      .set({ updatedAt: new Date(STORED_AT) })
      .where(eq(t.pullRequests.id, pr.id));

    expect((await app.inject({ method: 'GET', url: `/pulls/${pr.id}` })).statusCode).toBe(200);
    expect(await storedState(pr.id)).toEqual({
      headSha: 'sha-new',
      body: 'body of sha-new',
      filesCount: 1,
      files: ['a.ts'],
      commits: ['sha-new'],
    });
    await app.close();
  });

  it('two parallel refreshes leave no duplicate files or commits', async () => {
    const paths = Array.from({ length: 40 }, (_, i) => `f${String(i).padStart(2, '0')}.ts`);
    const app = await appWith({ detail: fresh('sha-new', paths) });
    const pr = await setupPr();

    for (let round = 0; round < 3; round++) {
      const results = await Promise.all(
        [0, 1].map(() => app.inject({ method: 'GET', url: `/pulls/${pr.id}` })),
      );
      expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
      const state = await storedState(pr.id);
      expect(state.files).toEqual(paths);
      expect(state.commits).toEqual(['sha-new']);
    }
    await app.close();
  });

  it('answers 404 for a PR of another workspace and writes nothing', async () => {
    const app = await appWith({ detail: fresh('sha-new', ['a.ts']) });
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const foreign = await setupPr(other!.id);

    const res = await app.inject({ method: 'GET', url: `/pulls/${foreign.id}` });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
    expect((await storedState(foreign.id)).headSha).toBe('sha-old');
    await app.close();
  });
});
