import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";
import { content, deferred, fail, newClient, ok, type Reply } from "../../../../../../test/project-context";
import { BASE, DOCS, announced, row, setup } from "../../../../../../test/project-context-view";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

const PATH = "docs/guide.md";
const GUIDE = DOCS[1]!;
const DRAFT_KEY = "dd-context-draft:r1";
const textbox = () => screen.getByRole("textbox", { name: "Document text" }) as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(textbox(), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name });
const storedDraft = () => sessionStorage.getItem(DRAFT_KEY);

/** A stateful server copy of one doc. */
function server({ put, client }: { put?: () => Reply | Promise<Reply>; client?: QueryClient } = {}) {
  const state = { text: "original", version: "v1" };
  const view = setup({
    client,
    routes: {
      [`GET ${BASE}/content`]: (c) => {
        const path = new URL(c.url, "http://x").searchParams.get("path")!;
        if (path !== PATH) return ok(content(DOCS.find((d) => d.path === path)!, "other"));
        return ok(content({ ...GUIDE, version: state.version }, state.text));
      },
      [`PUT ${BASE}/content`]: (c) => {
        if (put) return put();
        state.text = c.body.content;
        state.version = "v2";
        return ok(content({ ...GUIDE, version: state.version }, state.text));
      },
    },
  });
  return { ...view, state };
}

async function openEditor() {
  fireEvent.click(await row(PATH));
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
}

describe("Project Context editing (SPEC-05)", () => {
  it("AC-5/AC-6: Edit shows the text with Save and Cancel; Save sends base_version and returns to Preview", async () => {
    const { api } = server();
    await openEditor();
    expect(textbox()).toHaveValue("original");
    type("# Changed heading");
    expect(button("Cancel")).toBeInTheDocument();
    fireEvent.click(button("Save"));
    expect(await screen.findByRole("heading", { name: "Changed heading" })).toBeInTheDocument();
    expect(api.of("PUT")[0]?.body).toEqual({ path: PATH, content: "# Changed heading", base_version: "v1" });
    expect(screen.queryByRole("textbox", { name: "Document text" })).not.toBeInTheDocument();
    expect(announced()).toContain(`Saved ${PATH}`);
    expect(storedDraft()).toBeNull();
  });

  it("AC-5: Cancel discards the edit without saving", async () => {
    const { api } = server();
    await openEditor();
    type("throwaway");
    expect(storedDraft()).toContain("throwaway");
    fireEvent.click(button("Cancel"));
    expect(screen.getByText("original")).toBeInTheDocument();
    expect(api.of("PUT")).toHaveLength(0);
    expect(storedDraft()).toBeNull();
  });

  it("NFR-8: a double click on Save sends one request and Save is disabled meanwhile", async () => {
    const gate = deferred<Reply>();
    const { api } = server({ put: () => gate.promise });
    await openEditor();
    type("x");
    const save = button("Save");
    fireEvent.click(save);
    await waitFor(() => expect(button("Saving…")).toBeDisabled());
    fireEvent.click(save);
    gate.resolve(ok(content(GUIDE, "x")));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Document text" })).not.toBeInTheDocument());
    expect(api.of("PUT")).toHaveLength(1);
  });

  it("AC-7: on 409 doc_conflict the text stays; 'Copy my text' copies it and 'Reload latest' replaces it", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    let attempts = 0;
    const { api, state } = server({
      put: () => (attempts++ === 0 ? fail(409, "doc_conflict") : ok(content(GUIDE, "theirs!"))),
    });
    await openEditor();
    type("mine");
    state.text = "theirs";
    state.version = "v9";
    fireEvent.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("This document changed since you opened it");
    expect(textbox()).toHaveValue("mine");
    expect(announced()).toContain("This document changed since you opened it");

    fireEvent.click(button("Copy my text"));
    await waitFor(() => expect(announced()).toContain("Text copied"));
    expect(writeText).toHaveBeenCalledWith("mine");

    fireEvent.click(button("Reload latest"));
    await waitFor(() => expect(textbox()).toHaveValue("theirs"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    type("theirs!");
    fireEvent.click(button("Save"));
    await waitFor(() => expect(api.of("PUT")).toHaveLength(2));
    expect(api.of("PUT")[1]?.body.base_version).toBe("v9");
  });

  it("AC-7: a refetch during editing keeps the base version, so a newer server copy conflicts", async () => {
    const client = newClient();
    const { api, state } = server({ put: () => fail(409, "doc_conflict"), client });
    await openEditor();
    type("mine");
    state.text = "theirs";
    state.version = "v9";
    await act(() => client.refetchQueries());
    type("mine, more");
    expect(JSON.parse(storedDraft()!).version).toBe("v1");
    fireEvent.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("This document changed since you opened it");
    expect(api.of("PUT")[0]?.body.base_version).toBe("v1");
    expect(textbox()).toHaveValue("mine, more");
  });

  it("AC-7: after 'Reload latest' the replaced text is not restored on the next visit", async () => {
    const { state, unmount } = server({ put: () => fail(409, "doc_conflict") });
    await openEditor();
    type("mine");
    state.text = "theirs";
    state.version = "v9";
    fireEvent.click(button("Save"));
    await screen.findByRole("alert");
    fireEvent.click(button("Reload latest"));
    await waitFor(() => expect(textbox()).toHaveValue("theirs"));
    unmount();
    expect(storedDraft()).toBeNull();
  });

  it("AC-7: a failed save that is not a conflict is announced and keeps the text", async () => {
    server({ put: () => fail(500, "internal", "disk full") });
    await openEditor();
    type("mine");
    fireEvent.click(button("Save"));
    await waitFor(() => expect(announced()).toContain("Couldn’t save: disk full"));
    expect(textbox()).toHaveValue("mine");
  });

  it("AC-8: selecting another doc with unsaved edits asks first; Keep stays, Discard leaves", async () => {
    server();
    await openEditor();
    type("unsaved");
    fireEvent.click(await row(".devdigest/specs/api.md"));
    expect(screen.getByRole("dialog")).toHaveTextContent("Discard unsaved changes?");
    fireEvent.click(button("Keep editing"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(textbox()).toHaveValue("unsaved");
    fireEvent.click(await row(".devdigest/specs/api.md"));
    fireEvent.click(button("Discard changes"));
    expect(await screen.findByRole("region", { name: ".devdigest/specs/api.md" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Document text" })).not.toBeInTheDocument();
    expect(storedDraft()).toBeNull();
  });

  it("AC-8: with no edits, selecting another doc does not ask", async () => {
    server();
    await openEditor();
    fireEvent.click(await row(".devdigest/specs/api.md"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("AC-8: leaving through a link or closing the tab is confirmed while there are unsaved edits", async () => {
    server();
    const link = document.body.appendChild(Object.assign(document.createElement("a"), { href: "/agents", textContent: "Agents" }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await openEditor();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    type("unsaved");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    expect(fireEvent.click(link)).toBe(false);
    expect(confirm).toHaveBeenCalledWith("You have unsaved changes. Leave this page?");
    link.remove();
  });

  it("EC-9: a dirty draft survives a remount and is restored with a notice", async () => {
    const first = server();
    await openEditor();
    type("half written");
    first.unmount();
    expect(JSON.parse(storedDraft()!)).toEqual({ path: PATH, version: "v1", text: "half written" });
    server();
    await waitFor(() => expect(textbox()).toHaveValue("half written"));
    expect(await screen.findByRole("note")).toHaveTextContent(`Restored unsaved draft of ${PATH}`);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("EC-9/AC-7: a restored draft based on an older version goes to the conflict flow", async () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ path: PATH, version: "v0", text: "old draft" }));
    server();
    expect(await screen.findByRole("alert")).toHaveTextContent("This document changed since you opened it");
    expect(textbox()).toHaveValue("old draft");
  });
});
