import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { content, deferred, doc, fail, ok, type Reply } from "../../../../../../test/project-context";
import { BASE, row, setup } from "../../../../../../test/project-context-view";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

/** jsdom's File has no arrayBuffer(); give each file its bytes. */
function file(name: string, body: string | number[]) {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body);
  const f = new File([bytes], name);
  Object.defineProperty(f, "arrayBuffer", { value: async () => bytes.buffer });
  return f;
}

const dialog = () => within(screen.getByRole("dialog"));

async function pick(files: File[]) {
  await row("docs/guide.md");
  fireEvent.click(screen.getByRole("button", { name: "Upload" }));
  fireEvent.change(dialog().getByLabelText("Markdown files"), { target: { files } });
}
const start = () => fireEvent.click(dialog().getByRole("button", { name: "Upload" }));
const results = () => within(dialog().getByRole("status")).queryAllByRole("listitem").map((li) => li.textContent);

describe("Upload (SPEC-05)", () => {
  it("AC-11/AC-12: reports each file; server rejections do not stop the others", async () => {
    const { api } = setup({
      routes: {
        [`POST ${BASE}`]: (c) =>
          c.body.path.endsWith("big.md")
            ? fail(422, "doc_too_large")
            : c.body.path.endsWith("dup.md")
              ? fail(409, "doc_exists")
              : ok(content(doc(c.body.path), c.body.content), 201),
      },
    });
    await pick([file("big.md", "b"), file("dup.md", "d"), file("new.md", "# new")]);
    start();
    await waitFor(() => expect(results()).toHaveLength(3));
    expect(results()).toEqual([
      "big.md: larger than 256 KB",
      "dup.md: a document with this name already exists",
      "new.md: Uploaded",
    ]);
    expect(api.of("POST")[2]?.body).toEqual({ path: ".devdigest/specs/new.md", content: "# new" });
    await waitFor(() => expect(screen.getAllByRole("status").map((e) => e.textContent).join(" ")).toContain("1 file uploaded"));
  });

  it("AC-12: a non-.md file and invalid UTF-8 are rejected locally, without a request", async () => {
    const { api } = setup();
    await pick([file("pic.png", "x"), file("latin1.md", [0x66, 0xff, 0xfe])]);
    start();
    await waitFor(() => expect(results()).toHaveLength(2));
    expect(results()).toEqual(["pic.png: not a .md file", "latin1.md: not valid UTF-8 text or not a .md file"]);
    expect(api.of("POST")).toHaveLength(0);
  });

  it("NFR-7: takes at most 20 files and says how many were skipped", async () => {
    const { api } = setup({ routes: { [`POST ${BASE}`]: (c) => ok(content(doc(c.body.path), ""), 201) } });
    await pick(Array.from({ length: 23 }, (_, i) => file(`f${i}.md`, "x")));
    expect(dialog().getByText("Only the first 20 files were taken; 3 skipped.")).toBeInTheDocument();
    start();
    await waitFor(() => expect(results()).toHaveLength(20));
    expect(api.of("POST")).toHaveLength(20);
  });

  it("NFR-8: a double click on Upload sends one request", async () => {
    const gate = deferred<Reply>();
    const { api } = setup({ routes: { [`POST ${BASE}`]: () => gate.promise } });
    await pick([file("a.md", "x")]);
    const upload = dialog().getByRole("button", { name: "Upload" });
    fireEvent.click(upload);
    fireEvent.click(upload);
    await waitFor(() => expect(dialog().getByRole("button", { name: "Uploading…" })).toBeDisabled());
    gate.resolve(ok(content(doc("a.md"), "x"), 201));
    await waitFor(() => expect(results()).toEqual(["a.md: Uploaded"]));
    expect(api.of("POST")).toHaveLength(1);
  });
});
