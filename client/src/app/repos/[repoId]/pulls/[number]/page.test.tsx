import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { render, screen, cleanup, fireEvent, act, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import intent from "../../../../../../messages/en/intent.json";
import blast from "../../../../../../messages/en/blast.json";
import brief from "../../../../../../messages/en/brief.json";
import prReview from "../../../../../../messages/en/prReview.json";
import shell from "../../../../../../messages/en/shell.json";
import runs from "../../../../../../messages/en/runs.json";

/** A browser history in memory, driven by the same router the page and its links use. */
const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    entries: [] as string[],
    emit: () => listeners.forEach((l) => l()),
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    current: () => state.entries[state.entries.length - 1] ?? "",
    router: {
      push: (href: string) => {
        state.entries.push(href);
        state.emit();
      },
      replace: (href: string) => {
        state.entries[state.entries.length - 1] = href;
        state.emit();
      },
      back: () => {
        state.entries.pop();
        state.emit();
      },
      forward: () => {},
      refresh: () => {},
      prefetch: () => {},
    },
  };
  return state;
});

vi.mock("next/navigation", async () => {
  const React = await import("react");
  const useUrl = () => new URL(React.useSyncExternalStore(nav.subscribe, nav.current), "http://test");
  return {
    useParams: () => ({ repoId: "r1", number: "5" }),
    useRouter: () => nav.router,
    useSearchParams: () => useUrl().searchParams,
    usePathname: () => useUrl().pathname,
  };
});

// next/link cannot navigate without Next's runtime. This stand-in keeps its contract:
// a click pushes a history entry, or replaces the current one with `replace`.
vi.mock("next/link", () => ({
  default: ({
    href,
    replace,
    scroll: _scroll,
    onClick,
    ...rest
  }: React.ComponentProps<"a"> & { href: string; replace?: boolean; scroll?: boolean }) => (
    <a
      {...rest}
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onClick?.(e);
        nav.router[replace ? "replace" : "push"](href);
      }}
    />
  ),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const patch = (name: string) => `@@ -1,2 +1,3 @@\n ctx ${name}\n+added ${name}\n+second ${name}`;
  const files = ["src/core.ts", "README.md"].map((path) => ({ path, additions: 2, deletions: 0, patch: patch(path) }));
  const get = async (path: string) => {
    if (path === "/repos/r1/pulls") return [{ id: "p1", number: 5, head_sha: "sha-1" }];
    if (path === "/pulls/p1") {
      return {
        id: "p1", number: 5, title: "Limiter", author: "dev", branch: "feat", base: "main",
        additions: 4, deletions: 0, files_count: 2, status: "open", body: null, head_sha: "sha-1",
        files, commits: [],
      };
    }
    if (path === "/pulls/p1/brief") {
      const { briefRecord } = await import("../../../../../test/pr-brief");
      return { brief: briefRecord() };
    }
    if (path === "/pulls/p1/intent") return { intent: null };
    if (path === "/pulls/p1/blast") return { changed_symbols: [], downstream: [], summary: "", degraded: false };
    if (path === "/pulls/p1/history") return { history: [], github_connected: true };
    if (path === "/pulls/p1/smart-diff") return { groups: [], split_suggestion: { too_big: false, total_lines: 4, proposed_splits: [] } };
    return [];
  };
  return { ...actual, api: { ...actual.api, get: vi.fn(get), post: vi.fn() } };
});

vi.mock("../../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("../../../../../lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { full_name: "acme/api" } }),
  useRepoNotFound: () => false,
}));

import PRDetailPage from "./page";

const scroll = vi.fn();
const BASE = "/repos/r1/pulls/5";

beforeEach(() => {
  nav.entries = [BASE];
  scroll.mockReset();
  Element.prototype.scrollIntoView = scroll;
});
afterEach(() => {
  cleanup();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

function renderPage(url = BASE) {
  nav.entries = [url];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={{ intent, blast, brief, prReview, shell, runs }}>
          <PRDetailPage />
        </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
/** The target file's card, once it was revealed (the list remounts while data arrives). */
const revealedCard = (path: string) =>
  waitFor(() => expect(screen.getByRole("group", { name: path })).toHaveFocus());
const currentLine = () => document.querySelector('[aria-current="location"]');
const tabButton = (name: RegExp) => screen.getByRole("button", { name });

describe("PR page and the diff address", () => {
  it("AC-8 NFR-6 EC-11: an address with file and line shows that place after a load", async () => {
    renderPage(`${BASE}?tab=diff&file=README.md&line=2`);
    await revealedCard("README.md");
    expect(currentLine()).toHaveTextContent("added README.md");
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("AC-8 NFR-6 EC-15: a review focus item adds one history entry, and Back returns to the brief", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("link", { name: "src/core.ts:2" }));
    expect(nav.entries).toEqual([BASE, `${BASE}?tab=diff&file=src%2Fcore.ts&line=2`]);
    await revealedCard("src/core.ts");
    expect(currentLine()).toHaveTextContent("added src/core.ts");

    act(() => nav.router.back());
    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "src/core.ts" })).not.toBeInTheDocument();
  });

  it("AC-10 NFR-6: a risk's file opens without a line and adds one history entry", async () => {
    renderPage();
    const intentCard = await screen.findByRole("region", { name: "Intent" });
    fireEvent.click(await within(intentCard).findByRole("link", { name: "src/core.ts" }));
    expect(nav.entries).toEqual([BASE, `${BASE}?tab=diff&file=src%2Fcore.ts`]);
    await revealedCard("src/core.ts");
    expect(currentLine()).toBeNull();
  });

  it("NFR-6: switching tabs by hand replaces the entry and drops file and line", async () => {
    renderPage(`${BASE}?tab=diff&file=src%2Fcore.ts&line=2`);
    await revealedCard("src/core.ts");
    fireEvent.click(tabButton(/Overview/));
    expect(nav.entries).toEqual([`${BASE}?tab=overview`]);
    fireEvent.click(tabButton(/Files changed/));
    expect(nav.entries).toEqual([`${BASE}?tab=diff`]);
    await screen.findByRole("button", { name: /Core logic/ });
    expect(screen.getByText("src/core.ts")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "src/core.ts" })).not.toBeInTheDocument();
    expect(currentLine()).toBeNull();
  });

  it("NFR-6: ?tab=diff without a file shows the diff with no target", async () => {
    renderPage(`${BASE}?tab=diff`);
    await screen.findByRole("button", { name: /Core logic/ });
    expect(screen.getByText("src/core.ts")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "src/core.ts" })).not.toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(currentLine()).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
  });
});
