import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { ContextDocLink, Skill } from "@devdigest/shared";
import { doc, docList, fail, fakeApi, links, ok, renderApp, type Reply } from "../../../../../../test/project-context";
import { SkillDetail } from "../../SkillDetail";

const repo = vi.hoisted(() => ({ current: null as null | { id: string; full_name: string } }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ activeRepo: repo.current }) }));

beforeEach(() => {
  repo.current = { id: "r1", full_name: "acme/api" };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SKILL = { id: "s1", name: "api-rules", type: "rubric", version: 2 } as Skill;

function setup(put?: () => Reply) {
  let saved: ContextDocLink[] = [
    { path: "docs/a.md", order: 1, type: "specs" },
    { path: "docs/b.md", order: 0, type: "specs" },
  ];
  const api = fakeApi({
    "GET /repos/r1/context-docs": () => ok(docList([doc("docs/a.md"), doc("docs/b.md"), doc("docs/c.md")])),
    "GET /skills/s1/context-docs": () => ok(saved),
    "PUT /skills/s1/context-docs": (c) => {
      if (put) return put();
      saved = links(...c.body.paths);
      return ok(saved);
    },
  });
  renderApp(<SkillDetail skill={SKILL} tab="context" onTab={() => {}} />);
  return api;
}

const serialized = () => within(screen.getByText("Serializes as").parentElement!).queryAllByRole("listitem").map((li) => li.textContent);

describe("Skill Context tab (SPEC-02)", () => {
  it("AC-12/AC-19: shows the heading, inheritance note, picker and 'Serializes as' in prompt order", async () => {
    setup();
    expect(await screen.findByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    expect(await screen.findByText("2 of 3 attached")).toBeInTheDocument();
    expect(serialized()).toEqual(["docs/b.md", "docs/a.md"]);
  });

  it("AC-12/AC-19: attaching saves to the skill and updates 'Serializes as'", async () => {
    const api = setup();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Attach docs/c.md" }));
    await waitFor(() => expect(serialized()).toEqual(["docs/b.md", "docs/a.md", "docs/c.md"]));
    expect(api.of("PUT", "/skills/s1/context-docs")[0]?.body).toEqual({ paths: ["docs/b.md", "docs/a.md", "docs/c.md"] });
  });

  it("AC-12/AC-11: a failed save shows an error and keeps the saved list", async () => {
    setup(() => fail(500, "internal"));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Attach docs/c.md" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the attached documents.");
    expect(serialized()).toEqual(["docs/b.md", "docs/a.md"]);
  });

  it("AC-11: with no active repo, a failed detach still shows the save error", async () => {
    repo.current = null;
    const api = setup(() => fail(500, "internal"));
    fireEvent.click(await screen.findByRole("button", { name: "Detach docs/b.md" }));
    await waitFor(() => expect(api.of("GET", "/skills/s1/context-docs").length).toBeGreaterThan(1));
    expect(screen.getByText(/Could not save the attached documents/)).toBeInTheDocument();
  });
});
