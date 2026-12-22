import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { Agent, ContextDocLink, ProjectDoc } from "@devdigest/shared";
import { content, deferred, doc, docList, fail, fakeApi, links, ok, renderApp, type Reply } from "../../../../../../../test/project-context";
import { AgentEditor } from "../../AgentEditor";

const repo = vi.hoisted(() => ({ current: null as null | { id: string; full_name: string } }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ activeRepo: repo.current }) }));

beforeEach(() => {
  repo.current = { id: "r1", full_name: "acme/api" };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT = { id: "ag1", name: "Sec", version: 1 } as Agent;

const SEVEN: ProjectDoc[] = [
  doc("docs/a.md", { tokens: 120, type: "docs" }),
  doc("docs/b.md", { tokens: 197 }),
  doc("docs/C.md", { tokens: 5 }),
  doc("docs/d.md"),
  doc("docs/e.md"),
  doc("docs/f.md"),
  doc("insights/INSIGHTS.md", { type: "insights" }),
];

function setup({
  docs = SEVEN,
  attached = ["docs/a.md", "docs/b.md"],
  list = () => ok(docList(docs)),
  put,
}: {
  docs?: ProjectDoc[];
  attached?: string[];
  list?: () => Reply;
  put?: (paths: string[]) => Reply | Promise<Reply>;
} = {}) {
  let saved: ContextDocLink[] = links(...attached);
  const api = fakeApi({
    "GET /repos/r1/context-docs": list,
    "GET /agents/ag1/context-docs": () => ok(saved),
    "PUT /agents/ag1/context-docs": async (c) => {
      if (put) return put(c.body.paths);
      saved = links(...c.body.paths);
      return ok(saved);
    },
    "GET /repos/r1/context-docs/content": () =>
      ok(content(doc("docs/a.md", { tokens: 120, type: "docs", used_by_agents: 3 }), "# Rules\n\n<script>alert(1)</script>")),
  });
  renderApp(<AgentEditor agent={AGENT} tab="context" onTab={() => {}} />);
  const putBodies = () => api.of("PUT").map((c) => c.body.paths);
  return { api, putBodies };
}

const box = (path: string) => screen.getByRole("checkbox", { name: `Attach ${path}` });
const rowOrder = () => screen.getAllByRole("listitem").map((li) => li.getAttribute("data-testid")!.replace("context-row-", ""));
const announced = () => screen.getAllByRole("status").map((el) => el.textContent).join(" ");
const loaded = () => screen.findByRole("checkbox", { name: "Attach docs/a.md" });

describe("Agent Context tab (SPEC-02)", () => {
  it("AC-5/AC-6: lists docs with checkbox, name, folder, type and Preview, attached first, '2 of 7 attached'", async () => {
    setup({ attached: ["docs/d.md", "docs/b.md"] });
    expect(await screen.findByText("2 of 7 attached")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Context/ })).toBeInTheDocument();
    expect(rowOrder().slice(0, 3)).toEqual(["docs/d.md", "docs/b.md", "docs/a.md"]);
    expect(box("docs/d.md")).toHaveAttribute("aria-checked", "true");
    expect(box("docs/a.md")).toHaveAttribute("aria-checked", "false");
    const row = screen.getByTestId("context-row-docs/a.md");
    expect(within(row).getByText("a.md")).toBeInTheDocument();
    expect(within(row).getByText("docs")).toBeInTheDocument();
    expect(within(row).getByText("Doc")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Preview docs/a.md" })).toBeInTheDocument();
  });

  it("AC-7: checking appends the doc at the end and unchecking removes it (PUT body order)", async () => {
    const { putBodies } = setup({ attached: ["docs/b.md", "docs/a.md"] });
    await loaded();
    fireEvent.click(box("docs/d.md"));
    await waitFor(() => expect(box("docs/d.md")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(box("docs/b.md"));
    await waitFor(() => expect(box("docs/b.md")).toHaveAttribute("aria-checked", "false"));
    expect(putBodies()).toEqual([
      ["docs/b.md", "docs/a.md", "docs/d.md"],
      ["docs/a.md", "docs/d.md"],
    ]);
  });

  it("AC-8: dragging an attached doc onto another saves the new order", async () => {
    const { putBodies } = setup({ attached: ["docs/a.md", "docs/b.md", "docs/d.md"] });
    await loaded();
    const from = screen.getByTestId("context-row-docs/d.md");
    const to = screen.getByTestId("context-row-docs/a.md");
    const dataTransfer = {};
    fireEvent.dragStart(from, { dataTransfer });
    fireEvent.dragOver(to, { dataTransfer });
    fireEvent.drop(to, { dataTransfer });
    await waitFor(() => expect(putBodies()).toEqual([["docs/d.md", "docs/a.md", "docs/b.md"]]));
  });

  it("AC-18: Move up / Move down are focusable native buttons that save a one-step move", async () => {
    const { putBodies } = setup({ attached: ["docs/a.md", "docs/b.md", "docs/d.md"] });
    await loaded();
    expect(screen.getByRole("button", { name: "Move up docs/a.md" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move down docs/d.md" })).toBeDisabled();
    const down = screen.getByRole("button", { name: "Move down docs/a.md" });
    down.focus();
    expect(down).toHaveFocus();
    expect(down.tagName).toBe("BUTTON"); // native button: Enter activates it in a browser
    fireEvent.click(down);
    await waitFor(() => expect(rowOrder().slice(0, 3)).toEqual(["docs/b.md", "docs/a.md", "docs/d.md"]));
    fireEvent.click(screen.getByRole("button", { name: "Move up docs/d.md" }));
    await waitFor(() => expect(putBodies()).toHaveLength(2));
    expect(putBodies()).toEqual([
      ["docs/b.md", "docs/a.md", "docs/d.md"],
      ["docs/b.md", "docs/d.md", "docs/a.md"],
    ]);
  });

  it("AC-9: shows 120 + 197 as '≈ 317 tokens' and updates the total after an attach", async () => {
    setup();
    expect(await screen.findByText("≈ 317 tokens")).toBeInTheDocument();
    fireEvent.click(box("docs/C.md"));
    expect(await screen.findByText("≈ 322 tokens")).toBeInTheDocument();
  });

  it("AC-10: the filter shows only paths containing the text, ignoring case", async () => {
    const { api } = setup();
    await loaded();
    fireEvent.change(screen.getByRole("textbox", { name: "Filter documents…" }), { target: { value: "c.MD" } });
    expect(rowOrder()).toEqual(["docs/C.md"]);
    fireEvent.change(screen.getByRole("textbox", { name: "Filter documents…" }), { target: { value: "nothing" } });
    expect(screen.getByText("No documents match the filter.")).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.includes("nothing"))).toBe(false);
  });

  it("NFR-1/NFR-4: while saving, controls are disabled, a second click sends nothing, and the result is announced", async () => {
    const gate = deferred<Reply>();
    const { putBodies } = setup({ attached: ["docs/a.md", "docs/b.md"], put: () => gate.promise });
    await loaded();
    fireEvent.click(box("docs/d.md"));
    await waitFor(() => expect(announced()).toContain("Saving…"));
    expect(screen.getByRole("button", { name: "Move down docs/a.md" })).toBeDisabled();
    expect(box("docs/e.md").closest("[aria-disabled]")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("context-row-docs/a.md")).toHaveAttribute("draggable", "false");
    fireEvent.click(box("docs/e.md"));
    gate.resolve(ok(links("docs/a.md", "docs/b.md", "docs/d.md")));
    await waitFor(() => expect(announced()).toContain("Saved."));
    expect(putBodies()).toHaveLength(1);
  });

  it("AC-11: a 500 on save shows an alert and announcement while the list keeps the saved state", async () => {
    setup({ put: () => fail(500, "internal") });
    await loaded();
    fireEvent.click(box("docs/d.md"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the attached documents.");
    expect(announced()).toContain("Could not save the attached documents.");
    expect(box("docs/d.md")).toHaveAttribute("aria-checked", "false");
    expect(box("docs/a.md")).toHaveAttribute("aria-checked", "true");
  });

  it("AC-16: an attached path absent from the catalog shows 'Not found in <repo>' and can be detached", async () => {
    const { putBodies } = setup({ attached: ["docs/gone.md", "docs/a.md"] });
    const row = await screen.findByTestId("context-row-docs/gone.md");
    expect(within(row).getByText("Not found in acme/api")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Detach docs/gone.md" }));
    await waitFor(() => expect(putBodies()).toEqual([["docs/a.md"]]));
  });

  it("AC-16: a catalog error (409) keeps the attached paths detachable and offers Retry", async () => {
    let cloned = false;
    const { putBodies } = setup({ list: () => (cloned ? ok(docList(SEVEN)) : fail(409, "repo_not_cloned")) });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load project documents.");
    fireEvent.click(screen.getByRole("button", { name: "Detach docs/a.md" }));
    await waitFor(() => expect(putBodies()).toEqual([["docs/b.md"]]));
    cloned = true;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("1 of 7 attached")).toBeInTheDocument();
  });

  it("AC-16: with no active repo the saved paths stay listed and detachable", async () => {
    repo.current = null;
    const { putBodies } = setup();
    expect(await screen.findByText("Select a repository to attach project documents.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Detach docs/b.md" }));
    await waitFor(() => expect(putBodies()).toEqual([["docs/a.md"]]));
  });

  it("AC-11: with no active repo, a failed detach still shows the save error", async () => {
    repo.current = null;
    const { api } = setup({ put: () => fail(500, "internal") });
    fireEvent.click(await screen.findByRole("button", { name: "Detach docs/b.md" }));
    await waitFor(() => expect(api.of("GET", "/agents/ag1/context-docs").length).toBeGreaterThan(1));
    expect(screen.getByText(/Could not save the attached documents/)).toBeInTheDocument();
  });

  it("AC-16/AC-9: with a truncated catalog an attached doc outside it has an unknown size, not 'Not found'", async () => {
    setup({
      attached: ["docs/a.md", "docs/past.md"],
      list: () => ok(docList(SEVEN, { truncated: true })),
    });
    const row = await screen.findByTestId("context-row-docs/past.md");
    expect(within(row).getByText("Size unknown — list truncated")).toBeInTheDocument();
    expect(within(row).queryByText(/Not found/)).not.toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Detach docs/past.md" })).toBeInTheDocument();
    expect(screen.getByText("≈ 120+ tokens")).toBeInTheDocument();
    expect(screen.getByText(/the total may exceed the project-context budget of 16,000 tokens/)).toBeInTheDocument();
  });

  it("NFR-4: after a successful save the announcement names the change and the new total", async () => {
    setup();
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Move down docs/a.md" }));
    await waitFor(() =>
      expect(announced()).toContain(
        "Moved docs/a.md to position 2 of 2. Attached documents total ≈ 317 tokens. Saved.",
      ),
    );
  });

  it("NFR-4: with no active repo a successful detach is announced", async () => {
    repo.current = null;
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Detach docs/a.md" }));
    await waitFor(() => expect(announced()).toContain("Detached docs/a.md. Saved."));
  });

  it("AC-17: warns, naming the budget, only when the total exceeds it (16,317 vs 16,000)", async () => {
    const docs = [doc("docs/a.md", { tokens: 16000 }), doc("docs/b.md", { tokens: 317 })];
    setup({ docs, attached: ["docs/a.md"] });
    expect(await screen.findByText("≈ 16,000 tokens")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(box("docs/b.md"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "exceed the project-context budget of 16,000 tokens. Documents past the budget are skipped in runs.",
    );
    expect(screen.getByText("≈ 16,317 tokens")).toBeInTheDocument();
  });

  it("AC-9: a 300 KB document says it will be skipped and is left out of the total", async () => {
    setup({ docs: [doc("docs/a.md", { tokens: 120 }), doc("docs/b.md", { tokens: 900, size_bytes: 307_200 })] });
    expect(await screen.findByText("≈ 120 tokens")).toBeInTheDocument();
    expect(within(screen.getByTestId("context-row-docs/b.md")).getByText("Too large — will be skipped")).toBeInTheDocument();
  });

  it("NFR-6/NFR-7: long paths are cut in the middle with the full path kept, and truncation is announced in text", async () => {
    const long = `docs/${"very-long-segment-".repeat(12)}é.md`;
    setup({ docs: [doc("docs/a.md"), doc(long)], attached: [], list: () => ok(docList([doc("docs/a.md"), doc(long)], { truncated: true })) });
    const row = await screen.findByTestId(`context-row-${long}`);
    expect(screen.getByText("Showing the first 1,000 documents")).toBeInTheDocument();
    expect(within(row).getByTitle(long)).toBeInTheDocument();
    expect(within(row).getByText(long)).toBeInTheDocument();
    expect(within(row).getAllByText(/…/).length).toBeGreaterThan(0);
  });

  it("NFR-1: renders 1,000 documents and narrows them with one filter change", async () => {
    const many = Array.from({ length: 1000 }, (_, i) => doc(`docs/n${String(i).padStart(4, "0")}.md`));
    setup({ docs: many, attached: [] });
    expect(await screen.findByText("0 of 1000 attached")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(1000);
    fireEvent.change(screen.getByRole("textbox", { name: "Filter documents…" }), { target: { value: "n0999" } });
    expect(rowOrder()).toEqual(["docs/n0999.md"]);
  });

  it("AC-13/NFR-5: Preview opens a drawer with path, type, usage, tokens, Attached toggle and inert markdown", async () => {
    const { putBodies } = setup({ attached: ["docs/b.md"] });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/a.md" }));
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByRole("heading", { name: "Rules" })).toBeInTheDocument();
    expect(within(drawer).getByText("docs/a.md")).toBeInTheDocument();
    expect(within(drawer).getByText("Doc")).toBeInTheDocument();
    expect(within(drawer).getByText("Used by 3 agents")).toBeInTheDocument();
    expect(within(drawer).getByText("120 tokens")).toBeInTheDocument();
    expect(within(drawer).getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(drawer.querySelector("script")).toBeNull();
    const toggle = within(drawer).getByRole("switch");
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
    expect(putBodies()).toEqual([["docs/b.md", "docs/a.md"]]);
    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("NFR-3: the drawer's Attached toggle has an accessible name", async () => {
    setup();
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/a.md" }));
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByRole("switch")).toHaveAccessibleName(/attach/i);
  });
});
