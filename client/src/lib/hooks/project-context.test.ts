import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, waitFor, act, cleanup } from "@testing-library/react";
import { deferred, doc, content, docList, fail, fakeApi, links, newClient, ok, providers, type Reply } from "../../test/project-context";
import {
  useAgentContextDocs,
  useCreateProjectDoc,
  useCreateProjectFolder,
  useProjectDoc,
  useProjectDocs,
  useRefreshProjectDocs,
  useSaveProjectDoc,
  useSetAgentContextDocs,
  useSetSkillContextDocs,
  useSkillContextDocs,
} from "./project-context";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const run = <T,>(hook: () => T, client = newClient()) => renderHook(hook, { wrapper: providers(client) });

describe("project-context hooks", () => {
  it("reads the catalog, a document (path encoded) and agent/skill links from their endpoints", async () => {
    const d = doc("docs/a & b.md");
    const api = fakeApi({
      "GET /repos/r1/context-docs": () => ok(docList([d])),
      "GET /repos/r1/context-docs/content": () => ok(content(d, "x")),
      "GET /agents/a1/context-docs": () => ok(links("docs/a.md")),
      "GET /skills/s1/context-docs": () => ok([]),
    });
    const { result } = run(() => ({
      list: useProjectDocs("r1"),
      one: useProjectDoc("r1", "docs/a & b.md"),
      agent: useAgentContextDocs("a1"),
      skill: useSkillContextDocs("s1"),
    }));
    await waitFor(() => {
      expect(result.current.list.data?.docs).toHaveLength(1);
      expect(result.current.one.data?.content).toBe("x");
      expect(result.current.agent.data).toEqual(links("docs/a.md"));
      expect(result.current.skill.data).toEqual([]);
    });
    expect(api.calls.map((c) => c.url)).toContain("/repos/r1/context-docs/content?path=docs%2Fa%20%26%20b.md");
  });

  it("sends nothing while the repo, path or owner id is missing", async () => {
    const api = fakeApi({});
    run(() => ({
      list: useProjectDocs(null),
      one: useProjectDoc("r1", null),
      agent: useAgentContextDocs(undefined),
      skill: useSkillContextDocs(undefined),
    }));
    await act(async () => {});
    expect(api.calls).toEqual([]);
  });

  it("sends save, create-file and create-folder bodies to their endpoints", async () => {
    const d = doc("docs/a.md");
    const api = fakeApi({
      "PUT /repos/r1/context-docs/content": () => ok(content(d, "new")),
      "POST /repos/r1/context-docs": () => ok(content(d, ""), 201),
      "POST /repos/r1/context-folders": () => ok({ path: "docs/x" }, 201),
    });
    const { result } = run(() => ({
      save: useSaveProjectDoc("r1"),
      create: useCreateProjectDoc("r1"),
      folder: useCreateProjectFolder("r1"),
    }));
    await act(async () => {
      await result.current.save.mutateAsync({ path: "docs/a.md", content: "new", base_version: "v1" });
      await result.current.create.mutateAsync({ path: "docs/b.md", content: "" });
      await result.current.folder.mutateAsync({ path: "docs/x" });
    });
    expect(api.calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["PUT", "/repos/r1/context-docs/content", { path: "docs/a.md", content: "new", base_version: "v1" }],
      ["POST", "/repos/r1/context-docs", { path: "docs/b.md", content: "" }],
      ["POST", "/repos/r1/context-folders", { path: "docs/x" }],
    ]);
  });

  it("polls the catalog while the index is running and stops once it is idle (SPEC-05 AC-15)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let state: "running" | "idle" = "running";
    const api = fakeApi({
      "GET /repos/r1/context-docs": () =>
        ok(docList([], { index: { state, indexed_files: 0, chunks: 0, indexed_at: null, error: null } })),
    });
    const { result } = run(() => useProjectDocs("r1"));
    await waitFor(() => expect(result.current.data?.index.state).toBe("running"));
    state = "idle";
    await act(() => vi.advanceTimersByTimeAsync(2100));
    await waitFor(() => expect(result.current.data?.index.state).toBe("idle"));
    const settled = api.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.calls).toHaveLength(settled);
  });

  it("seeds the list from the 202 refresh body, keeping the old docs when the body has none", async () => {
    const running = { state: "running" as const, indexed_files: 0, chunks: 0, indexed_at: null, error: null };
    let reply: Reply = ok(docList([doc("docs/b.md")], { index: running }), 202);
    fakeApi({
      "GET /repos/r1/context-docs": () => ok(docList([doc("docs/a.md")])),
      "POST /repos/r1/context-docs/refresh": () => reply,
    });
    const { result } = run(() => ({ list: useProjectDocs("r1"), refresh: useRefreshProjectDocs("r1") }));
    await waitFor(() => expect(result.current.list.data).toBeDefined());

    await act(() => result.current.refresh.mutateAsync().then(() => {}));
    await waitFor(() => expect(result.current.list.data?.docs[0]?.path).toBe("docs/b.md"));
    expect(result.current.list.data?.index.state).toBe("running");

    reply = ok({ index: { ...running, chunks: 7 } }, 202);
    await act(() => result.current.refresh.mutateAsync().then(() => {}));
    await waitFor(() => expect(result.current.list.data?.index.chunks).toBe(7));
    expect(result.current.list.data?.docs[0]?.path).toBe("docs/b.md");
  });

  it.each([
    ["agents", useSetAgentContextDocs, useAgentContextDocs],
    ["skills", useSetSkillContextDocs, useSkillContextDocs],
  ] as const)(
    "saves %s links without optimism; a 500 keeps the server list, and the next save clears the error",
    async (owner, useSet, useLinks) => {
      const server = links("docs/a.md");
      const gate = deferred<Reply>();
      let reply: Promise<Reply> | Reply = gate.promise;
      const api = fakeApi({
        [`GET /${owner}/o1/context-docs`]: () => ok(server),
        [`PUT /${owner}/o1/context-docs`]: () => reply,
      });
      const { result } = run(() => ({ links: useLinks("o1"), set: useSet() }));
      await waitFor(() => expect(result.current.links.data).toEqual(server));

      act(() => result.current.set.mutate({ id: "o1", paths: ["docs/a.md", "docs/b.md"] }));
      await waitFor(() => expect(result.current.set.saving).toBe(true));
      expect(result.current.links.data).toEqual(server);
      expect(api.of("PUT")[0]?.body).toEqual({ paths: ["docs/a.md", "docs/b.md"] });

      const gets = api.of("GET").length;
      await act(async () => gate.resolve(fail(500, "internal")));
      await waitFor(() => expect(result.current.set.saveFailed).toBe(true));
      await waitFor(() => expect(api.of("GET").length).toBeGreaterThan(gets));
      expect(result.current.links.data).toEqual(server);
      expect(result.current.set.savedCount).toBe(0);

      reply = ok(links("docs/b.md"));
      act(() => result.current.set.mutate({ id: "o1", paths: ["docs/b.md"] }));
      await waitFor(() => expect(result.current.set.savedCount).toBe(1));
      expect(result.current.set.saveFailed).toBe(false);
      expect(result.current.links.data).toEqual(links("docs/b.md"));
    },
  );
});
