import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, within } from "@testing-library/react";
import type { RunTrace } from "@devdigest/shared";
import { renderApp } from "../../../../../../../../../../../test/project-context";
import { TraceBody } from "../../TraceBody";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function trace(assembly: Partial<RunTrace["prompt_assembly"]>, specs_read: string[] = []): RunTrace {
  return {
    config: { agent: "Sec", version: "1", provider: "openai", model: "gpt-4.1", pr: 1, source: "local" },
    stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, cost_usd: 0, findings: 0, grounding: "0/0 passed" },
    prompt_assembly: { system: "sys", skills: null, memory: null, specs: null, user: "u", ...assembly },
    tool_calls: [],
    raw_output: "",
    memory_pulled: [],
    specs_read,
    log: [],
  };
}

const specsValue = () => screen.getByText("Specs read").parentElement!;
type Detail = NonNullable<RunTrace["prompt_assembly"]["specs_detail"]>[number];
const detail = (path: string, status: Detail["status"], tokens = 0): Detail => ({
  path,
  type: "specs",
  origin: "agent",
  skill_name: null,
  tokens,
  status,
});

describe("Trace: project context (SPEC-02)", () => {
  it("AC-14: lists every effective doc in prompt order, tokens when included, a status text when skipped", () => {
    const specs_detail = [
      detail("docs/z.md", "included", 120),
      detail("docs/m.md", "missing", 7),
      detail("docs/u.md", "unreadable"),
      detail("docs/l.md", "too_large"),
      detail("docs/i.md", "invalid_path"),
      detail("docs/o.md", "over_budget", 9),
    ];
    renderApp(<TraceBody trace={trace({ specs_detail }, ["docs/z.md"])} findings={[]} />);
    expect(within(specsValue()).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "docs/z.md120 tok",
      "docs/m.mdskipped: not found",
      "docs/u.mdskipped: unreadable",
      "docs/l.mdskipped: too large",
      "docs/i.mdskipped: invalid path",
      "docs/o.mdskipped: over budget",
    ]);
  });

  it("AC-14/NFR-8: a legacy trace without specs_detail lists specs_read paths without tokens", () => {
    renderApp(<TraceBody trace={trace({}, ["specs/old.md", "specs/older.md"])} findings={[]} />);
    expect(within(specsValue()).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "specs/old.md",
      "specs/older.md",
    ]);
  });

  it("AC-14: a run with no documents shows 'none' and no project-context section", () => {
    renderApp(<TraceBody trace={trace({ specs: null, specs_detail: null })} findings={[]} />);
    expect(within(specsValue()).getByText("none")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.getByText("System")).toBeInTheDocument();
    expect(screen.queryByText("Project context — attached specs (untrusted)")).not.toBeInTheDocument();
  });

  it("AC-15: the untrusted project-context block expands to the full text and can be copied", () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const text = "<spec>\n<script>alert(1)</script>\n</spec>";
    renderApp(<TraceBody trace={trace({ specs: text })} findings={[]} />);
    fireEvent.click(screen.getByText("Prompt assembly"));
    const label = screen.getByText("Project context — attached specs (untrusted)");
    fireEvent.click(label);
    expect(screen.getByText((_, el) => el?.tagName === "PRE" && el.textContent === text)).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    fireEvent.click(within(label.parentElement!).getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(text);
  });
});
