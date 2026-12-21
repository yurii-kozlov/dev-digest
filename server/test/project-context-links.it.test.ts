import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('project context attach endpoints (Testcontainers pg)', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const makeApp = () => buildApp({ config: config(), db: pg.handle.db });
  type App = Awaited<ReturnType<typeof makeApp>>;
  type Kind = 'agents' | 'skills';

  let seq = 0;
  async function owner(app: App, kind: Kind): Promise<string> {
    const name = `links-${seq++}`;
    const payload =
      kind === 'agents'
        ? { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 's' }
        : { name, description: 'Flag when x', type: 'custom', body: 'b' };
    return (await app.inject({ method: 'POST', url: `/${kind}`, payload })).json().id;
  }
  const put = (app: App, kind: Kind, id: string, paths: string[]) =>
    app.inject({ method: 'PUT', url: `/${kind}/${id}/context-docs`, payload: { paths } });
  const get = (app: App, kind: Kind, id: string) =>
    app.inject({ method: 'GET', url: `/${kind}/${id}/context-docs` });
  const paths = async (app: App, kind: Kind, id: string) =>
    ((await get(app, kind, id)).json() as { path: string }[]).map((l) => l.path);

  for (const [kind, ac] of [
    ['agents', 'AC-7'],
    ['skills', 'AC-8'],
  ] as const) {
    it(`${ac}: PUT /${kind}/:id/context-docs replaces the list and GET returns the same order`, async () => {
      const app = await makeApp();
      const id = await owner(app, kind);
      await put(app, kind, id, ['specs/old.md']);

      const res = await put(app, kind, id, ['docs/b.md', 'specs/a.md']);

      expect(res.statusCode).toBe(200);
      const expected = [
        { path: 'docs/b.md', order: 0, type: 'docs' },
        { path: 'specs/a.md', order: 1, type: 'specs' },
      ];
      expect(res.json()).toEqual(expected);
      expect((await get(app, kind, id)).json()).toEqual(expected);
      await app.close();
    });

    it(`AC-6: an invalid path on ${kind} is 422 invalid_doc_path and the stored list is unchanged`, async () => {
      const app = await makeApp();
      const id = await owner(app, kind);
      await put(app, kind, id, ['specs/a.md']);

      for (const bad of ['../../etc/passwd', '/etc/x.md', 'src/x.md']) {
        const res = await put(app, kind, id, ['specs/b.md', bad]);
        expect(res.statusCode, bad).toBe(422);
        expect(res.json().error.code, bad).toBe('invalid_doc_path');
      }
      expect(await paths(app, kind, id)).toEqual(['specs/a.md']);
      await app.close();
    });

    it(`NFR-10: 51 paths or a duplicate on ${kind} is 422 validation_error`, async () => {
      const app = await makeApp();
      const id = await owner(app, kind);

      for (const bad of [Array.from({ length: 51 }, (_, i) => `specs/${i}.md`), ['specs/a.md', 'specs/a.md']]) {
        const res = await put(app, kind, id, bad);
        expect(res.statusCode).toBe(422);
        expect(res.json().error.code).toBe('validation_error');
      }
      expect(await paths(app, kind, id)).toEqual([]);
      await app.close();
    });

    it(`NFR-8: repeating the same PUT on ${kind} leaves the same list`, async () => {
      const app = await makeApp();
      const id = await owner(app, kind);

      await put(app, kind, id, ['specs/a.md', 'specs/b.md']);
      const again = await put(app, kind, id, ['specs/a.md', 'specs/b.md']);

      expect(again.statusCode).toBe(200);
      expect(await paths(app, kind, id)).toEqual(['specs/a.md', 'specs/b.md']);
      await app.close();
    });
  }

  it('NFR-4: an agent or skill of another workspace is 404 on GET and PUT', async () => {
    const app = await makeApp();
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-links' }).returning();
    const [agent] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId: ws!.id, name: 'foreign', provider: 'openai', model: 'gpt-4.1', systemPrompt: 's' })
      .returning();
    const [skill] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: ws!.id, name: 'foreign', description: 'd', type: 'custom', source: 'manual', body: 'b' })
      .returning();

    for (const [kind, id] of [
      ['agents', agent!.id],
      ['skills', skill!.id],
    ] as const) {
      for (const res of [await get(app, kind, id), await put(app, kind, id, ['specs/a.md'])]) {
        expect(res.statusCode).toBe(404);
        expect(res.json().error.code).toBe('not_found');
      }
    }
    await app.close();
  });

  it('AC-7: deleting an agent removes its attached documents (EC-14)', async () => {
    const app = await makeApp();
    const id = await owner(app, 'agents');
    await put(app, 'agents', id, ['specs/a.md']);

    await app.inject({ method: 'DELETE', url: `/agents/${id}` });

    expect(
      await pg.handle.db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, id)),
    ).toEqual([]);
    await app.close();
  });

  it('AC-8: deleting a skill removes its attached documents (EC-14)', async () => {
    const app = await makeApp();
    const id = await owner(app, 'skills');
    await put(app, 'skills', id, ['specs/a.md']);

    await app.inject({ method: 'DELETE', url: `/skills/${id}` });

    expect(
      await pg.handle.db.select().from(t.skillContextDocs).where(eq(t.skillContextDocs.skillId, id)),
    ).toEqual([]);
    await app.close();
  });
});
