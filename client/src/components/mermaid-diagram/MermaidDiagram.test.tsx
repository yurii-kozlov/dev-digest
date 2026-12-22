import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider, useTheme } from "../../lib/theme";
import { MermaidDiagram } from "./MermaidDiagram";

/* Mermaid cannot lay out SVG in jsdom. The fake draws an SVG that records the
   configuration it was drawn with, and rejects what is not a flowchart. */
const mermaid = vi.hoisted(() => ({
  config: {} as { theme?: string; securityLevel?: string },
  width: { LR: 300, TB: 200 },
}));
vi.mock("mermaid", () => ({
  default: {
    initialize: (config: typeof mermaid.config) => {
      mermaid.config = config;
    },
    parse: async (src: string) => !src.includes("{{{"),
    render: async (_id: string, src: string) => ({
      svg: `<svg viewBox="0 0 ${src.startsWith("flowchart LR") ? mermaid.width.LR : mermaid.width.TB} 100" data-direction="${src.slice(10, 12)}" data-theme="${mermaid.config.theme}" data-security="${mermaid.config.securityLevel}"></svg>`,
    }),
  },
}));

const CHART = 'flowchart LR\n  n0["a"]';

beforeEach(() => {
  mermaid.config = {};
  mermaid.width = { LR: 300, TB: 200 };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-theme");
  localStorage.clear();
});

const svg = () => screen.getByRole("img").querySelector("svg");

function Toggle() {
  const { toggle } = useTheme();
  return <button onClick={toggle}>theme</button>;
}

describe("MermaidDiagram (SPEC-07)", () => {
  it("SPEC-07 NFR-3: exposes the diagram as an image with its text alternative", async () => {
    render(<MermaidDiagram chart={CHART} label="a connects to b" />);
    expect(await screen.findByRole("img", { name: "a connects to b" })).toBeInTheDocument();
    await waitFor(() => expect(svg()).not.toBeNull());
  });

  it("SPEC-07 NFR-5: draws with Mermaid's strict security level, so chart content cannot script", async () => {
    render(<MermaidDiagram chart={CHART} label="d" />);
    await waitFor(() => expect(svg()).toHaveAttribute("data-security", "strict"));
  });

  it.each([
    ["text that is not a diagram", "<script>alert(1)</script>"],
    ["a broken flowchart", "flowchart LR\n {{{"],
  ])("SPEC-07 NFR-7: leaves out %s without an empty box", async (_name, chart) => {
    const { container } = render(<MermaidDiagram chart={chart} label="d" />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("SPEC-07 NFR-4: is drawn for the dark theme and redrawn when the app switches to light", async () => {
    document.documentElement.setAttribute("data-theme", "dark");
    render(
      <ThemeProvider>
        <Toggle />
        <MermaidDiagram chart={CHART} label="d" />
      </ThemeProvider>,
    );
    await waitFor(() => expect(svg()).toHaveAttribute("data-theme", "dark"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "theme" })));
    await waitFor(() => expect(svg()).toHaveAttribute("data-theme", "default"));
  });

  describe("layout", () => {
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    });

    it.each([
      ["keeps a diagram that fits left to right", { LR: 700, TB: 200 }, "LR"],
      ["draws one that is too wide top to bottom", { LR: 2000, TB: 600 }, "TB"],
      ["keeps left to right when top to bottom is wider still", { LR: 2000, TB: 2400 }, "LR"],
    ])("%s", async (_name, width, direction) => {
      mermaid.width = width;
      render(<MermaidDiagram chart={CHART} label="d" />);
      await waitFor(() => expect(svg()).toHaveAttribute("data-direction", direction));
    });

    it("limits how far a wide diagram is shrunk, so its text stays readable", async () => {
      mermaid.width = { LR: 3000, TB: 2000 };
      render(<MermaidDiagram chart={CHART} label="d" />);
      await waitFor(() => expect(svg()).toHaveStyle({ minWidth: "1600px" }));
    });
  });
});
