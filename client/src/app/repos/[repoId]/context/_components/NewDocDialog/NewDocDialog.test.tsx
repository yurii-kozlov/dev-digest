import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { content, deferred, doc, docList, fail, ok, type Reply } from "../../../../../../test/project-context";
import { BASE, DOCS, announced, row, setup } from "../../../../../../test/project-context-view";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const dialog = () => within(screen.getByRole("dialog"));
const name = (value: string) => fireEvent.change(dialog().getByRole("textbox"), { target: { value } });

describe("New file / New folder (SPEC-05)", () => {
  it("AC-9: New file posts into the default folder and opens the new doc in Edit", async () => {
    const { api } = setup({
      routes: { [`POST ${BASE}`]: (c) => ok(content(doc(c.body.path), ""), 201) },
    });
    await row("docs/guide.md");
    fireEvent.click(screen.getByRole("button", { name: "New file" }));
    expect(dialog().getByRole("combobox", { name: "Folder" })).toHaveValue(".devdigest/specs");
    name("architecture.md");
    fireEvent.click(dialog().getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("textbox", { name: "Document text" })).toBeInTheDocument();
    expect(api.of("POST")[0]?.body).toEqual({ path: ".devdigest/specs/architecture.md", content: "" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(announced()).toContain("Created .devdigest/specs/architecture.md");
  });

  it("AC-9: the dialog defaults to the folder shown in the list header", async () => {
    const { api } = setup({ routes: { [`POST ${BASE}`]: (c) => ok(content(doc(c.body.path), ""), 201) } });
    await row("docs/guide.md");
    fireEvent.change(screen.getByRole("combobox", { name: "Folder" }), { target: { value: "docs" } });
    fireEvent.click(screen.getByRole("button", { name: "New file" }));
    name("a.md");
    fireEvent.submit(dialog().getByRole("textbox").closest("form")!);
    await waitFor(() => expect(api.of("POST")[0]?.body.path).toBe("docs/a.md"));
  });

  it("NFR-8: a double click on Create sends one request", async () => {
    const gate = deferred<Reply>();
    const { api } = setup({ routes: { [`POST ${BASE}`]: () => gate.promise } });
    await row("docs/guide.md");
    fireEvent.click(screen.getByRole("button", { name: "New file" }));
    name("a.md");
    const create = dialog().getByRole("button", { name: "Create" });
    fireEvent.click(create);
    fireEvent.click(create);
    await waitFor(() => expect(dialog().getByRole("button", { name: "Creating…" })).toBeDisabled());
    gate.resolve(ok(content(doc("docs/a.md"), ""), 201));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.of("POST")).toHaveLength(1);
  });

  it("AC-10: New folder posts the folder and shows it selected in the list", async () => {
    let folders = [".devdigest/specs", "docs"];
    const { api } = setup({
      list: () => ok(docList(DOCS, { folders })),
      routes: {
        "POST /repos/r1/context-folders": (c) => {
          folders = [...folders, c.body.path];
          return ok({ path: c.body.path }, 201);
        },
      },
    });
    await row("docs/guide.md");
    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    name("specs-v2");
    fireEvent.click(dialog().getByRole("button", { name: "Create folder" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Folder" })).toHaveValue(".devdigest/specs/specs-v2"),
    );
    expect(await screen.findByRole("option", { name: ".devdigest/specs/specs-v2" })).toBeInTheDocument();
    expect(api.of("POST")[0]?.body).toEqual({ path: ".devdigest/specs/specs-v2" });
    expect(announced()).toContain("Created folder .devdigest/specs/specs-v2");
  });

  it.each([
    ["doc_exists", 409, "a document with this name already exists"],
    ["invalid_doc_path", 422, "invalid name or folder"],
  ])("AC-12: a rejected name (%s) shows the reason and keeps the dialog open", async (code, status, reason) => {
    setup({ routes: { [`POST ${BASE}`]: () => fail(status, code) } });
    await row("docs/guide.md");
    fireEvent.click(screen.getByRole("button", { name: "New file" }));
    name("x.md");
    fireEvent.click(dialog().getByRole("button", { name: "Create" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent(reason);
  });

  it("AC-9: an empty name is refused without a request", async () => {
    const { api } = setup();
    await row("docs/guide.md");
    fireEvent.click(screen.getByRole("button", { name: "New file" }));
    fireEvent.click(dialog().getByRole("button", { name: "Create" }));
    expect(dialog().getByRole("alert")).toHaveTextContent("Enter a name");
    expect(api.of("POST")).toHaveLength(0);
  });

  it("NFR-2: closing a dialog returns focus to the button that opened it", async () => {
    setup();
    await row("docs/guide.md");
    const trigger = screen.getByRole("button", { name: "New file" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(dialog().getByRole("textbox")).toHaveFocus();
    fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
    expect(trigger).toHaveFocus();
  });
});
