import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { doc, docList, fail, ok } from "../../../../../../test/project-context";
import type { ProjectContextIndexStatus } from "@devdigest/shared";
import { BASE, DOCS, announced, row, setup } from "../../../../../../test/project-context-view";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const index = (over: Partial<ProjectContextIndexStatus>): ProjectContextIndexStatus => ({
  state: "idle",
  indexed_files: 12,
  chunks: 1240,
  indexed_at: null,
  error: null,
  ...over,
});

describe("Project Context page (SPEC-05)", () => {
  it("AC-1: lists docs with path, type label and the 'studio' / 'studio · changed in repo' markers", async () => {
    setup();
    const repoRow = await row(".devdigest/specs/api.md");
    expect(within(repoRow).getByText("Spec")).toBeInTheDocument();
    expect(within(repoRow).queryByText(/studio/)).not.toBeInTheDocument();
    const studio = await row("docs/guide.md");
    expect(within(studio).getByText("Doc")).toBeInTheDocument();
    expect(within(studio).getByText("studio")).toBeInTheDocument();
    const changed = await row("insights/INSIGHTS.md");
    expect(within(changed).getByText("Insight")).toBeInTheDocument();
    expect(within(changed).getByText("studio · changed in repo")).toBeInTheDocument();
  });

  it("AC-2: selecting a doc (native button) previews its markdown with path, tokens and 'Used by N agents'", async () => {
    setup();
    const button = await row(".devdigest/specs/api.md");
    button.focus();
    expect(button).toHaveFocus();
    expect(button.tagName).toBe("BUTTON");
    fireEvent.click(button);
    expect(await screen.findByRole("heading", { name: "Title of .devdigest/specs/api.md" })).toBeInTheDocument();
    const viewer = screen.getByRole("region", { name: ".devdigest/specs/api.md" });
    expect(within(viewer).getByText("120 tokens")).toBeInTheDocument();
    expect(within(viewer).getByText("Used by 3 agents")).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-current", "true");
  });

  it("NFR-5: script in a document is shown as text and unsafe links are not clickable", async () => {
    setup({ text: () => "<script>alert(1)</script>\n\n[go](javascript:alert(1)) [d](data:text/html,x)" });
    fireEvent.click(await row("docs/guide.md"));
    expect(await screen.findByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    for (const name of ["go", "d"]) {
      expect(screen.getByText(name).closest("a")?.getAttribute("href")).toBeNull();
    }
  });

  it("AC-3: with no documents, names the search globs and offers New file, Upload and Refresh", async () => {
    setup({ list: () => ok(docList([])) });
    expect(await screen.findByText("No project documents yet")).toBeInTheDocument();
    expect(screen.getByText(/Nothing matches \*\*\/specs\/\*\*\/\*\.md, \*\*\/docs\/\*\*\/\*\.md\./)).toBeInTheDocument();
    for (const name of ["New file", "Upload", "Refresh", "New folder"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("AC-4: repo_not_cloned says so and its Refresh repo action re-loads the list", async () => {
    let cloned = false;
    const { api } = setup({
      list: () => (cloned ? ok(docList(DOCS)) : fail(409, "repo_not_cloned")),
      routes: {
        "POST /repos/r1/refresh": () => {
          cloned = true;
          return ok({});
        },
      },
    });
    expect(await screen.findByText("Repo not cloned yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh repo" }));
    expect(await row("docs/guide.md")).toBeInTheDocument();
    expect(api.of("POST", "/repos/r1/refresh")).toHaveLength(1);
  });

  it("AC-4: any other load error shows the API message with Retry", async () => {
    let broken = true;
    setup({ list: () => (broken ? fail(500, "internal", "database is down") : ok(docList(DOCS))) });
    expect(await screen.findByText("database is down")).toBeInTheDocument();
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await row("docs/guide.md")).toBeInTheDocument();
  });

  it.each([
    [78, "78%", null],
    [null, "—", "No code references"],
  ])("AC-13: coverage %s is shown as text with an explaining tooltip", async (coverage, shown, note) => {
    const d = doc("docs/c.md", { coverage });
    setup({
      list: () => ok(docList([d])),
      routes: { [`GET ${BASE}/content`]: () => ok({ ...d, content: "x" }) },
    });
    fireEvent.click(await row("docs/c.md"));
    const value = await screen.findByText(shown);
    expect(value.closest("[title]")?.getAttribute("title")).toMatch(/code references in this document/);
    if (note) expect(screen.getByText(note)).toBeInTheDocument();
    else expect(screen.queryByText("No code references")).not.toBeInTheDocument();
  });

  it.each([
    ["idle", index({ indexed_at: new Date(Date.now() - 5 * 60_000).toISOString() }), /^Indexed: 12 files · 1,?240 chunks · last 5m ago$/],
    ["running", index({ state: "running" }), /^Indexing…$/],
    ["failed", index({ state: "failed", error: "embedding provider 500" }), /^Indexing failed: embedding provider 500$/],
  ])("AC-14: the footer shows the %s index state", async (_name, status, text) => {
    setup({ list: () => ok(docList(DOCS, { index: status })) });
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("AC-15: Refresh shows feedback, polls until the index leaves running, then updates list and footer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let phase: "before" | "running" | "done" = "before";
    const body = () =>
      phase === "before"
        ? docList(DOCS)
        : docList(phase === "done" ? [...DOCS, doc("docs/new.md")] : DOCS, {
            index: index(phase === "done" ? { indexed_files: 13 } : { state: "running" }),
          });
    const { api } = setup({
      list: () => ok(body()),
      routes: {
        [`POST ${BASE}/refresh`]: () => {
          phase = "running";
          return ok(body(), 202);
        },
      },
    });
    await row("docs/guide.md");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Indexing…")).toBeInTheDocument();
    expect(announced()).toContain("Refresh started");
    fireEvent.click(screen.getByRole("button", { name: "Refreshing…" }));
    phase = "done";
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(await screen.findByText(/^Indexed: 13 files/)).toBeInTheDocument();
    expect(await row("docs/new.md")).toBeInTheDocument();
    expect(api.of("POST")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  });

  it.each([
    ["finished", index({ indexed_files: 13 }), "Index updated: 13 docs, 1,240 chunks"],
    ["failed", index({ state: "failed", error: "embedding provider 500" }), "Indexing failed: embedding provider 500"],
  ])("NFR-4: announces that indexing %s", async (_name, after, message) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current = index({ state: "running" });
    setup({ list: () => ok(docList(DOCS, { index: current })) });
    await screen.findByText("Indexing…");
    expect(announced()).not.toContain(message);
    current = after;
    await act(() => vi.advanceTimersByTimeAsync(2100));
    await waitFor(() => expect(announced()).toContain(message));
  });

  it("NFR-6/NFR-7: long unicode paths are cut in the middle but named in full; truncation is stated", async () => {
    const long = `docs/${"ünïcode-segment-".repeat(14)}end.md`;
    setup({ list: () => ok(docList([doc(long)], { truncated: true })) });
    const button = await screen.findByTitle(long);
    expect(button).toHaveAccessibleName(expect.stringContaining(long));
    expect(within(button).getByText(/…/).textContent!.length).toBeLessThan(long.length);
    expect(screen.getByText("Showing the first 1,000 documents")).toBeInTheDocument();
  });

  it("NFR-1: renders a 1,000-document list", async () => {
    const many = Array.from({ length: 1000 }, (_, i) => doc(`docs/n${i}.md`));
    setup({ list: () => ok(docList(many)) });
    await screen.findByTitle("docs/n0.md");
    expect(within(screen.getByRole("navigation", { name: "Project documents" })).getAllByRole("listitem")).toHaveLength(1000);
  });

  it("AC-1: the folder filter narrows the list to that folder", async () => {
    setup();
    await row("docs/guide.md");
    fireEvent.change(screen.getByRole("combobox", { name: "Folder" }), { target: { value: "docs" } });
    expect(screen.getByTitle("docs/guide.md")).toBeInTheDocument();
    expect(screen.queryByTitle(".devdigest/specs/api.md")).not.toBeInTheDocument();
  });

  it("NFR-1: a list load shows a busy placeholder until the response arrives", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    setup({ list: async () => { await gate; return ok(docList(DOCS)); } });
    expect(screen.getByLabelText("Loading documents…")).toHaveAttribute("aria-busy", "true");
    release();
    await waitFor(() => expect(screen.queryByLabelText("Loading documents…")).not.toBeInTheDocument());
  });
});
