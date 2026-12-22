import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { renderHook, act, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { briefRecord, deferred } from "../../test/pr-brief";

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, get: h.get, post: h.post } };
});

import { usePrBrief, useGenerateBrief } from "./brief";

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const useBoth = ({ sha }: { sha?: string }) => ({ read: usePrBrief("p1", sha), gen: useGenerateBrief("p1") });
const mount = (sha?: string) => renderHook(useBoth, { wrapper, initialProps: { sha } });

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  h.get.mockReset();
  h.post.mockReset();
  h.get.mockResolvedValue({ brief: null });
});
afterEach(cleanup);

describe("PR brief hooks", () => {
  it("AC-1: reads the stored brief and sends no generation request on load", async () => {
    const { result } = mount("sha-1");
    await waitFor(() => expect(result.current.read.data).toEqual({ brief: null }));
    expect(h.get).toHaveBeenCalledWith("/pulls/p1/brief");
    expect(h.post).not.toHaveBeenCalled();
  });

  it("NFR-3: a double trigger sends one generation request", async () => {
    h.post.mockReturnValue(deferred().promise);
    const { result } = mount();
    act(() => {
      result.current.gen.generate();
      result.current.gen.generate();
    });
    await waitFor(() => expect(result.current.gen.isPending).toBe(true));
    act(() => result.current.gen.generate());
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(h.post).toHaveBeenCalledWith("/pulls/p1/brief");
  });

  it("NFR-3: the pending state survives a remount and the finished brief reaches the new reader", async () => {
    const request = deferred<unknown>();
    h.post.mockReturnValue(request.promise);
    const first = mount();
    await waitFor(() => expect(first.result.current.read.data).toBeDefined());
    act(() => first.result.current.gen.generate());
    await waitFor(() => expect(first.result.current.gen.isPending).toBe(true));
    first.unmount();

    const second = mount();
    expect(second.result.current.gen.isPending).toBe(true);
    expect(second.result.current.gen.startedAt).toEqual(expect.any(Number));
    act(() => second.result.current.gen.generate());
    expect(h.post).toHaveBeenCalledTimes(1);

    await act(async () => request.resolve(briefRecord()));
    await waitFor(() => expect(second.result.current.read.data?.brief?.summary).toBe(briefRecord().summary));
    expect(second.result.current.gen.isPending).toBe(false);
    expect(second.result.current.gen.isSuccess).toBe(true);
    expect(second.result.current.gen.startedAt).toBeNull();
  });

  it("AC-12: a successful generation marks the PR detail, intent, blast radius and Smart Diff for a new read", async () => {
    const keys = [["pull", "p1"], ["pr-intent", "p1"], ["blast", "p1"], ["smart-diff", "p1", "r1"]];
    for (const key of keys) client.setQueryData(key, {});
    client.setQueryData(["pull", "other"], {});
    h.post.mockResolvedValue(briefRecord());
    const { result } = mount();
    act(() => result.current.gen.generate());
    await waitFor(() => expect(result.current.gen.isSuccess).toBe(true));
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
    expect(client.getQueryState(["pull", "other"])?.isInvalidated).toBe(false);
  });

  it("AC-12: a brief read still in flight does not overwrite the new brief", async () => {
    const oldRead = deferred<unknown>();
    h.get.mockReturnValue(oldRead.promise);
    h.post.mockResolvedValue(briefRecord({ summary: "new brief" }));
    const { result } = mount();
    act(() => result.current.gen.generate());
    await waitFor(() => expect(result.current.read.data?.brief?.summary).toBe("new brief"));
    await act(async () => oldRead.resolve({ brief: briefRecord({ summary: "old brief" }) }));
    expect(result.current.read.data?.brief?.summary).toBe("new brief");
  });

  it("reports the failure of a generation", async () => {
    h.post.mockRejectedValue(new Error("model failed"));
    const { result } = mount();
    act(() => result.current.gen.generate());
    await waitFor(() => expect(result.current.gen.error?.message).toBe("model failed"));
    expect(result.current.gen.isPending).toBe(false);
  });

  it("AC-3: a changed list commit reads the brief again, an unchanged one does not", async () => {
    const hook = mount("sha-1");
    await waitFor(() => expect(hook.result.current.read.data).toBeDefined());
    hook.rerender({ sha: "sha-1" });
    expect(h.get).toHaveBeenCalledTimes(1);

    h.get.mockResolvedValue({ brief: briefRecord({ stale: true }) });
    hook.rerender({ sha: "sha-2" });
    await waitFor(() => expect(hook.result.current.read.data?.brief?.stale).toBe(true));
    expect(h.get).toHaveBeenCalledTimes(2);
  });

  it("AC-3: a commit that arrived while Overview was closed reads the brief again", async () => {
    const first = mount("sha-1");
    await waitFor(() => expect(first.result.current.read.data).toBeDefined());
    first.unmount();

    h.get.mockResolvedValue({ brief: briefRecord({ stale: true }) });
    const second = mount("sha-2");
    await waitFor(() => expect(second.result.current.read.data?.brief?.stale).toBe(true));
    expect(h.get).toHaveBeenCalledTimes(2);
  });
});
