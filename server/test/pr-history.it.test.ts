import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrHistoryResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

let seq = 0;

d('prior PRs (Testcontainers pg)', () => {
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

  const app = (github: MockGitHubClient) =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { github },
    });

  async function setupPr(paths: string[], ws = workspaceId) {
    const name = `history-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 9,
        title: 'x',
        author: 'a',
        branch: 'feat',
        base: 'main',
        headSha: 'sha-1',
        additions: 1,
        deletions: 0,
        filesCount: paths.length,
        status: 'needs_review',
      })
      .returning();
    if (paths.length > 0) {
      await pg.handle.db
        .insert(t.prFiles)
        .values(paths.map((path) => ({ prId: pr!.id, path, additions: 2, deletions: 1, patch: '' })));
    }
    return pr!;
  }

  it('returns a contract-valid list of merged PRs that touched the same files', async () => {
    const github = new MockGitHubClient({
      commitsByPath: { 'src/a.ts': ['c1', 'c2'], 'src/b.ts': ['c2'] },
      pullsByCommit: {
        c1: [{ number: 3, title: 'Add a', author: 'kim', merged_at: '2026-10-01T00:00:00Z' }],
        c2: [{ number: 5, title: 'Touch both', author: 'lee', merged_at: '2026-11-01T00:00:00Z' }],
      },
    });
    const a = await app(github);
    const pr = await setupPr(['src/a.ts', 'src/b.ts']);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/history` });
    expect(res.statusCode).toBe(200);
    const body = PrHistoryResponse.parse(res.json());
    expect(body.github_connected).toBe(true);
    expect(body.history.map((h) => [h.pr_number, h.files_overlap])).toEqual([
      [5, ['src/a.ts', 'src/b.ts']],
      [3, ['src/a.ts']],
    ]);
    await a.close();
  });

  it('404s for an unknown PR and for a PR from another workspace', async () => {
    const a = await app(new MockGitHubClient());
    const unknown = await a.inject({ method: 'GET', url: '/pulls/00000000-0000-4000-8000-000000000000/history' });
    expect(unknown.statusCode).toBe(404);

    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${seq++}` }).returning();
    const foreign = await setupPr(['src/a.ts'], other!.id);
    const res = await a.inject({ method: 'GET', url: `/pulls/${foreign.id}/history` });
    expect(res.statusCode).toBe(404);
    await a.close();
  });
});
