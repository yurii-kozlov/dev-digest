/* The five sections as the page shows them (navigation lives in the view, so the
   sections are exercised through it, against the fetch stub). */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { OnboardingSectionKind, OnboardingTour } from "@devdigest/shared";
import { ok } from "../../../../../../test/project-context";
import { TITLES, setup, state, stubClipboard, tour } from "../../../../../../test/onboarding";

// Mermaid cannot lay out SVG in jsdom.
vi.mock("mermaid", () => ({
  default: {
    initialize: () => {},
    parse: async (src: string) => src.startsWith("flowchart"),
    render: async () => ({ svg: "<svg><title>drawn</title></svg>" }),
  },
}));

const DIAGRAM = ['flowchart LR', '  n0["server.ts"]', '  n1["db/client.ts"]', '  n2["routes"]', '  n0 -->|"opens"| n1', "  n0 --> n2"].join("\n");
const SHA_URL = "https://github.com/acme/api/blob/abc123def";

const full = (over: Partial<OnboardingTour> = {}) =>
  tour(over, {
    architecture: {
      body: "The `buildApp` function wires the API.",
      diagram: DIAGRAM,
      links: [{ label: "app", path: "src/app.ts" }],
    },
    critical_paths: {
      items: [
        { path: "src/server.ts", command: null, text: "Starts the API." },
        { path: "src/db/client.ts", command: null, text: "Opens the database." },
      ],
    },
    run_locally: {
      items: [
        { path: null, command: "pnpm install", text: "install dependencies" },
        { path: null, command: "pnpm dev", text: "" },
      ],
    },
    reading_path: {
      items: [
        { path: "README.md", command: null, text: "What it is." },
        { path: "src/app.ts", command: null, text: "How it is wired." },
        { path: "src/modules/index.ts", command: null, text: "Which modules exist." },
      ],
    },
    first_tasks: {
      items: [
        { path: "src/util.ts", command: null, text: "Add a test." },
        { path: null, command: null, text: "Update the docs." },
      ],
    },
  });

const scrolled: string[] = [];
let restoreClipboard: (() => void) | null = null;

beforeEach(() => {
  scrolled.length = 0;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this.id);
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  restoreClipboard?.();
  restoreClipboard = null;
  window.history.replaceState(null, "", "/");
});

async function open(t: OnboardingTour = full()) {
  const view = setup({ get: () => ok(state({ tour: t })) });
  await screen.findByRole("heading", { name: TITLES.architecture });
  return view;
}

const onThisPage = () => screen.getByRole("navigation", { name: "On this page" });
const entry = (kind: OnboardingSectionKind) => within(onThisPage()).getByRole("button", { name: TITLES[kind] });
const toggle = (kind: OnboardingSectionKind) =>
  within(screen.getByRole("heading", { name: TITLES[kind] })).getByRole("button");
const card = (kind: OnboardingSectionKind) => within(screen.getByRole("region", { name: TITLES[kind] }));
const currentEntries = () =>
  within(onThisPage())
    .getAllByRole("button")
    .filter((b) => b.hasAttribute("aria-current"))
    .map((b) => b.textContent);

describe("Onboarding Tour: navigation and collapse (SPEC-07)", () => {
  it("SPEC-07 AC-3: selecting an entry brings the section into view and marks only it as current", async () => {
    await open();
    expect(currentEntries()).toEqual([TITLES.architecture]);
    fireEvent.click(entry("reading_path"));
    expect(currentEntries()).toEqual([TITLES.reading_path]);
    expect(entry("reading_path")).toHaveAttribute("aria-current");
    expect(scrolled.at(-1)).toBe("reading_path");
    expect(window.location.hash).toBe("#reading_path");
  });

  it("SPEC-07 AC-3: a link to a section opens with that section in view and current", async () => {
    window.history.replaceState(null, "", "/repos/r1/onboarding#run_locally");
    await open();
    expect(currentEntries()).toEqual([TITLES.run_locally]);
    expect(scrolled).toContain("run_locally");

    act(() => {
      window.history.replaceState(null, "", "#first_tasks");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(currentEntries()).toEqual([TITLES.first_tasks]);
    expect(scrolled.at(-1)).toBe("first_tasks");
  });

  it("SPEC-07 AC-3: a link naming an unknown section leaves the page at the top", async () => {
    window.history.replaceState(null, "", "/repos/r1/onboarding#<script>");
    await open();
    expect(currentEntries()).toEqual([TITLES.architecture]);
    expect(scrolled).toEqual([]);
  });

  it("SPEC-07 AC-4: the section header collapses and expands it; selecting it expands it again", async () => {
    await open();
    const header = toggle("critical_paths");
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(card("critical_paths").getByText("Starts the API.")).toBeVisible();

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(card("critical_paths").getByText("Starts the API.")).not.toBeVisible();
    expect(toggle("run_locally")).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(header);
    fireEvent.click(entry("critical_paths"));
    expect(header).toHaveAttribute("aria-expanded", "true");
  });

  it("SPEC-07 NFR-2: every control is a native button or link that takes focus", async () => {
    await open();
    const controls = [...screen.getAllByRole("button"), ...screen.getAllByRole("link")];
    expect(controls.length).toBeGreaterThan(15);
    for (const control of controls) {
      expect(["BUTTON", "A"]).toContain(control.tagName);
      control.focus();
      expect(control).toHaveFocus();
      expect(control).not.toHaveAttribute("tabindex", "-1");
    }
  });
});

describe("Onboarding Tour: section content (SPEC-07)", () => {
  it("SPEC-07 AC-5: the architecture text is markdown with its diagram", async () => {
    await open();
    const code = card("architecture").getByText("buildApp");
    expect(code.tagName).toBe("CODE");
    expect(await card("architecture").findByRole("img")).toBeInTheDocument();
    expect(card("architecture").getByRole("img").querySelector("svg")).not.toBeNull();
  });

  it("SPEC-07 NFR-3: the diagram's text alternative lists its connections", async () => {
    await open();
    const diagram = await card("architecture").findByRole("img");
    const name = diagram.getAttribute("aria-label")!;
    expect(name).toContain("server.ts to db/client.ts (opens)");
    expect(name).toContain("server.ts to routes");
    expect(name).not.toMatch(/n0|flowchart|-->/);
  });

  it("SPEC-07 NFR-7: an invalid diagram is left out without a box while the section text stays", async () => {
    const t = full();
    t.sections[0]!.diagram = "not a diagram {{{";
    await open(t);
    await act(async () => {});
    expect(card("architecture").queryByRole("img")).not.toBeInTheDocument();
    expect(card("architecture").getByText("buildApp")).toBeInTheDocument();
  });

  it("SPEC-07 AC-5: the reading path is a numbered list of paths with their reasons", async () => {
    await open();
    const list = card("reading_path").getByRole("list");
    expect(list.tagName).toBe("OL");
    const steps = within(list).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(steps[0]).toHaveTextContent(/README\.md.*What it is\./);
    expect(steps[1]).toHaveTextContent(/src\/app\.ts.*How it is wired\./);
    expect(steps[2]).toHaveTextContent(/src\/modules\/index\.ts.*Which modules exist\./);
  });

  it("SPEC-07 AC-6: 'Open' on a critical path goes to GitHub at the tour's commit in a new tab", async () => {
    await open();
    const link = card("critical_paths").getByRole("link", { name: /Open src\/db\/client\.ts/ });
    expect(link).toHaveTextContent("Open");
    expect(link).toHaveAttribute("href", `${SHA_URL}/src/db/client.ts`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it.each([
    ["architecture", "src/app.ts"],
    ["reading_path", "README.md"],
    ["first_tasks", "src/util.ts"],
  ] as const)("SPEC-07 AC-6: a file path in %s opens on GitHub at the tour's commit", async (kind, path) => {
    await open();
    const link = card(kind).getByRole("link", { name: path });
    expect(link).toHaveAttribute("href", `${SHA_URL}/${path}`);
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("SPEC-07 AC-7: copying a command takes it without its comment and confirms it", async () => {
    const copied: string[] = [];
    restoreClipboard = stubClipboard(async (text) => void copied.push(text));
    await open();
    expect(card("run_locally").getByText("pnpm install", { exact: false })).toHaveTextContent("install dependencies");
    const copy = card("run_locally").getByRole("button", { name: "Copy pnpm install" });
    copy.focus();
    await act(async () => void fireEvent.click(copy));
    expect(copied).toEqual(["pnpm install"]);
    expect(screen.getByRole("status")).toHaveTextContent("Copied pnpm install");
    expect(copy).toHaveFocus();
    expect(card("run_locally").getByRole("button", { name: "Copy pnpm dev" })).toBeInTheDocument();
  });

  it("SPEC-07 NFR-7: a denied clipboard shows an error instead of confirming the copy", async () => {
    restoreClipboard = stubClipboard(() => Promise.reject(new Error("denied")));
    await open();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy pnpm dev" })));
    expect(screen.getByRole("status")).toHaveTextContent(/clipboard access was denied/i);
    expect(screen.queryByText("Copied pnpm dev")).not.toBeInTheDocument();
  });

  it("SPEC-07 AC-13: a section that is unavailable shows the reason instead of an empty card", async () => {
    await open(
      tour({}, { first_tasks: { body: "", unavailable_reason: "No TypeScript or JavaScript files to suggest tasks from." } }),
    );
    expect(card("first_tasks").getByText("No TypeScript or JavaScript files to suggest tasks from.")).toBeVisible();
  });

  it("SPEC-07 NFR-6: a 512-character path and command are shown in full and keep their names", async () => {
    const path = `src/${"ü".repeat(505)}.ts`;
    const command = `make ${"x".repeat(507)}`;
    expect(path).toHaveLength(512);
    expect(command).toHaveLength(512);
    await open(
      tour({}, {
        critical_paths: { items: [{ path, command: null, text: "" }] },
        reading_path: { items: [{ path, command: null, text: "" }] },
        run_locally: { items: [{ path: null, command, text: "" }] },
      }),
    );
    expect(card("critical_paths").getByText(path)).toBeInTheDocument();
    expect(card("critical_paths").getByRole("link", { name: `Open ${path} on GitHub` })).toBeInTheDocument();
    expect(card("reading_path").getByRole("link", { name: path })).toBeInTheDocument();
    expect(card("run_locally").getByText(command)).toBeInTheDocument();
    expect(card("run_locally").getByRole("button", { name: `Copy ${command}` })).toBeInTheDocument();
  });

  it("SPEC-07 NFR-6: a section with omitted items says how many are not shown", async () => {
    await open(
      tour({}, {
        critical_paths: { omitted_count: 4 },
        run_locally: { omitted_count: 1 },
      }),
    );
    expect(card("critical_paths").getByText("4 more items are not shown")).toBeInTheDocument();
    expect(card("run_locally").getByText("1 more item is not shown")).toBeInTheDocument();
    expect(card("reading_path").queryByText(/not shown/)).not.toBeInTheDocument();
  });

  it("SPEC-07 NFR-5: scripts, raw HTML and non-https links in tour text stay inert", async () => {
    const attack =
      '<script>window.__pwned = 1</script> <img src=x onerror="window.__pwned = 2"> ' +
      "[js](javascript:alert(1)) [plain](http://evil.example) <a href=\"javascript:alert(2)\">raw</a>";
    const { container } = await open(
      tour({}, {
        architecture: { body: attack },
        critical_paths: { items: [{ path: "javascript:alert(3)", command: null, text: "<script>x()</script>" }] },
        first_tasks: { unavailable_reason: "<iframe src=javascript:alert(4)></iframe>" },
      }),
    );
    expect(container.querySelector("script, img, iframe, [onerror]")).toBeNull();
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("href")).toMatch(/^https:\/\/github\.com\//);
    }
    expect(card("architecture").queryByRole("link")).not.toBeInTheDocument();
    expect(card("critical_paths").getByText("<script>x()</script>")).toBeInTheDocument();
  });
});
