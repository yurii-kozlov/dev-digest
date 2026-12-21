/* Shared helpers for the Project context (M5) tests: a fetch stub playing the API
   (real hooks + real QueryClient run against it), providers and fixtures. */
import React from "react";
import { render, type RenderResult } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { vi } from "vitest";
import type { ContextDocLink, ProjectDoc, ProjectDocContent, ProjectDocList } from "@devdigest/shared";
import agents from "../../messages/en/agents.json";
import context from "../../messages/en/context.json";
import skills from "../../messages/en/skills.json";
import runs from "../../messages/en/runs.json";
import { ToastProvider } from "../lib/toast";

export interface Call {
  method: string;
  /** Path including the query string. */
  url: string;
  body: any;
}
export interface Reply {
  status?: number;
  body?: unknown;
}
export type Handler = (call: Call) => Reply | Promise<Reply>;

export const ok = (body: unknown, status = 200): Reply => ({ status, body });
export const fail = (status: number, code: string, message = code): Reply => ({
  status,
  body: { error: { code, message } },
});

/** Routes are keyed "METHOD /path" (query string ignored for matching). */
export function fakeApi(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const u = new URL(input);
    const call: Call = {
      method: init?.method ?? "GET",
      url: u.pathname + u.search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const handler = routes[`${call.method} ${u.pathname}`];
    const reply = handler ? await handler(call) : fail(404, "not_found", `no route ${call.method} ${u.pathname}`);
    return new Response(JSON.stringify(reply.body ?? null), { status: reply.status ?? 200 });
  });
  return {
    calls,
    routes,
    of: (method: string, path?: string) =>
      calls.filter((c) => c.method === method && (!path || c.url.split("?")[0] === path)),
  };
}

/** A promise resolved by the test, to hold a request in flight. */
export function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

export function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

export function providers(client: QueryClient = newClient()) {
  return function Providers({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={{ agents, context, skills, runs }}>
          <ToastProvider>{children}</ToastProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
  };
}

export function renderApp(ui: React.ReactElement, client?: QueryClient): RenderResult {
  return render(ui, { wrapper: providers(client) });
}

export function doc(path: string, over: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    path,
    type: "specs",
    size_bytes: 100,
    tokens: 10,
    used_by_agents: 0,
    coverage: null,
    version: `v-${path}`,
    origin: "repo",
    upstream_changed: false,
    ...over,
  };
}

export function content(d: ProjectDoc, text: string): ProjectDocContent {
  return { ...d, content: text };
}

export function docList(docs: ProjectDoc[], over: Partial<ProjectDocList> = {}): ProjectDocList {
  return {
    repo_id: "r1",
    globs: ["**/specs/**/*.md", "**/docs/**/*.md"],
    branch: "main",
    budget_tokens: 16000,
    docs,
    folders: [".devdigest/specs", "docs"],
    truncated: false,
    index: { state: "idle", indexed_files: 12, chunks: 1240, indexed_at: null, error: null },
    ...over,
  };
}

export const links = (...paths: string[]): ContextDocLink[] =>
  paths.map((path, order) => ({ path, order, type: "specs" }));
