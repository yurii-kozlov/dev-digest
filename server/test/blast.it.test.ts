import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { BlastRadiusResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import type { BlastResult, IndexState, RepoIntel } from '../src/modules/repo-intel/index.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

let seq = 0;

d('blast radius (Testcontainers pg)', () => {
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

  const BLAST: BlastResult = {
    changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
    callers: [{ file: 'src/api.ts', symbol: 'handler', viaSymbol: 'alpha', line: 12, rank: 0.7 }],
    impactedEndpoints: ['GET /x'],
    factsByFile: { 'src/api.ts': { endpoints: ['GET /x'], crons: ['nightly'] } },
  };

  /** Fake facade: only the two reads the blast module may use; anything else throws. */
  function fakeIntel(over: { blast?: Partial<BlastResult>; state?: Partial<IndexState> } = {}) {
    const calls: Array<{ repoId: string; files: string[] }> = [];
    const intel = {
      async getBlastRadius(repoId: string, files: string[]) {
        calls.push({ repoId, files });
        return { ...BLAST, ...over.blast };
      },
      async getIndexState() {
        return { status: 'full', ...over.state } as IndexState;
      },
    } as unknown as RepoIntel;
    return { intel, calls };
  }

  const app = (repoIntel: RepoIntel) =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { repoIntel },
    });

  async function setupPr(paths: string[], ws = workspaceId) {
    const name = `blast-${seq++}`;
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
    if (paths.length > 0) {
      await pg.handle.db
        .insert(t.prFiles)
        .values(paths.map((path) => ({ prId: pr!.id, path, additions: 2, deletions: 1, patch: '@@ -1 +1 @@\n+x' })));
    }
    return { pr: pr!, repoId: repo!.id };
  }

  it('returns a contract-valid blast radius and asks repo-intel once with the PR repo and changed paths', async () => {
    const { intel, calls } = fakeIntel();
    const a = await app(intel);
    const { pr, repoId } = await setupPr(['src/b.ts', 'src/a.ts']);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });
    expect(res.statusCode).toBe(200);
    const body = BlastRadiusResponse.parse(res.json());
    expect(body.degraded).toBe(false);
    expect(body.downstream).toEqual([
      {
        symbol: 'alpha',
        callers: [{ name: 'handler', file: 'src/api.ts', line: 12, endpoints: ['GET /x'], crons: ['nightly'] }],
        endpoints_affected: ['GET /x'],
        crons_affected: ['nightly'],
      },
    ]);
    expect(calls).toEqual([{ repoId, files: ['src/a.ts', 'src/b.ts'] }]);
    await a.close();
  });

  it('returns 404 not_found for an unknown PR and for a PR of another workspace', async () => {
    const { intel, calls } = fakeIntel();
    const a = await app(intel);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-blast' }).returning();
    const { pr: foreign } = await setupPr(['src/a.ts'], other!.id);
    for (const id of ['00000000-0000-4000-8000-000000000000', foreign.id]) {
      const res = await a.inject({ method: 'GET', url: `/pulls/${id}/blast` });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_found');
    }
    expect(calls).toEqual([]);
    await a.close();
  });

  it('passes a degraded index_failed result through', async () => {
    const { intel } = fakeIntel({
      blast: { degraded: true, reason: 'index_failed', callers: [], factsByFile: undefined },
      state: { status: 'failed', degradedReason: 'index_failed' },
    });
    const a = await app(intel);
    const { pr } = await setupPr(['src/a.ts']);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });
    expect(res.statusCode).toBe(200);
    expect(BlastRadiusResponse.parse(res.json())).toMatchObject({ degraded: true, reason: 'index_failed' });
    await a.close();
  });

  it('reports a partial index as degraded index_partial', async () => {
    const { intel } = fakeIntel({ blast: { degraded: false }, state: { status: 'partial' } });
    const a = await app(intel);
    const { pr } = await setupPr(['src/a.ts']);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });
    expect(BlastRadiusResponse.parse(res.json())).toMatchObject({ degraded: true, reason: 'index_partial' });
    await a.close();
  });

  it('answers 200 with an empty result and no repo-intel call for a PR without files', async () => {
    const { intel, calls } = fakeIntel();
    const a = await app(intel);
    const { pr } = await setupPr([]);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });
    expect(res.statusCode).toBe(200);
    expect(BlastRadiusResponse.parse(res.json())).toMatchObject({ changed_symbols: [], degraded: false });
    expect(calls).toEqual([]);
    await a.close();
  });
});
