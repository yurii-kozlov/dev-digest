import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { SmartDiffResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

let seq = 0;

d('smart-diff (Testcontainers pg)', () => {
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

  const app = () =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
    });

  async function setupPr(paths: string[], ws = workspaceId) {
    const name = `smart-diff-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 1,
        title: 'x',
        author: 'a',
        branch: 'feat',
        base: 'main',
        headSha: 'sha-1',
        additions: paths.length,
        deletions: 0,
        filesCount: paths.length,
        status: 'needs_review',
      })
      .returning();
    await pg.handle.db
      .insert(t.prFiles)
      .values(paths.map((path) => ({ prId: pr!.id, path, additions: 2, deletions: 1, patch: '@@ -1 +1 @@\n+x' })));
    return pr!;
  }

  async function addReview(prId: string, createdAt: Date, lines: Array<[string, number]>) {
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId, kind: 'review', createdAt })
      .returning();
    if (lines.length > 0) {
      await pg.handle.db.insert(t.findings).values(
        lines.map(([file, startLine]) => ({
          reviewId: review!.id,
          file,
          startLine,
          endLine: startLine,
          severity: 'WARNING',
          category: 'bug',
          title: 'T',
          rationale: 'R',
          confidence: 0.9,
        })),
      );
    }
    return review!;
  }

  const ALL_ROLES = [
    'src/modules/a.ts',
    'src/a.test.ts',
    'src/index.ts',
    'README.md',
    'pnpm-lock.yaml',
    'e2e/README.md',
  ];

  it('groups all 5 roles in display order, keeps lock files in boilerplate, and reports split_suggestion', async () => {
    const a = await app();
    const pr = await setupPr(ALL_ROLES);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SmartDiffResponse;
    expect(body.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const by = Object.fromEntries(body.groups.map((g) => [g.role, g.files.map((x) => x.path)]));
    expect(by.boilerplate).toEqual(['pnpm-lock.yaml']);
    // e2e/README.md stays under tests (conscious ordering decision, see smart-diff-classify.test.ts)
    expect(by.tests).toEqual(['e2e/README.md', 'src/a.test.ts']);
    expect(body.split_suggestion).toEqual({ too_big: false, total_lines: 18, proposed_splits: [] });
    await a.close();
  });

  it('counts only the newest review: older review findings on other lines are ignored', async () => {
    const a = await app();
    const pr = await setupPr(['src/a.ts', 'src/b.ts']);
    await addReview(pr.id, new Date('2024-01-01T00:00:00Z'), [['src/b.ts', 99], ['src/a.ts', 1]]);
    await addReview(pr.id, new Date('2024-02-01T00:00:00Z'), [['src/a.ts', 12], ['src/a.ts', 5]]);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    const files = (res.json() as SmartDiffResponse).groups.flatMap((g) => g.files);
    expect(files.find((x) => x.path === 'src/a.ts')!.finding_lines).toEqual([5, 12]);
    expect(files.find((x) => x.path === 'src/b.ts')!.finding_lines).toEqual([]);
    await a.close();
  });

  it('returns empty finding_lines when the PR has no reviews', async () => {
    const a = await app();
    const pr = await setupPr(['src/a.ts']);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(200);
    expect((res.json() as SmartDiffResponse).groups[0]!.files[0]!.finding_lines).toEqual([]);
    await a.close();
  });

  it('returns 404 for an unknown PR and for a PR of another workspace', async () => {
    const a = await app();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-sd' }).returning();
    const foreign = await setupPr(['src/a.ts'], other!.id);
    for (const id of ['00000000-0000-4000-8000-000000000000', foreign.id]) {
      expect((await a.inject({ method: 'GET', url: `/pulls/${id}/smart-diff` })).statusCode).toBe(404);
    }
    await a.close();
  });
});
