import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";
import brief from "../../../../../../../../messages/en/brief.json";

const h = vi.hoisted(() => ({
  reviews: undefined as unknown,
  reviewsError: false,
  smartDiff: { data: undefined as unknown, isLoading: false, isError: false },
  post: undefined as unknown as ReturnType<typeof vi.fn>,
}));

vi.mock("@/lib/hooks/reviews", async () => {
  const actual = await vi.importActual<typeof import("@/lib/hooks/reviews")>("@/lib/hooks/reviews");
  return {
    ...actual,
    usePrComments: () => ({ data: [] }),
    useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
    usePrReviews: () => ({ data: h.reviews, isSuccess: h.reviews !== undefined, isError: h.reviewsError }),
  };
});
vi.mock("@/lib/hooks/smart-diff", () => ({
  useSmartDiff: () => ({ ...h.smartDiff, isSuccess: h.smartDiff.data !== undefined }),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  h.post = vi.fn().mockResolvedValue({ finding: {} });
  return { ...actual, api: { ...actual.api, post: h.post } };
});

import { DiffTab } from "./DiffTab";

afterEach(cleanup);

const patch = (name: string) => `@@ -1,2 +1,3 @@\n ctx ${name}\n+added ${name}\n+second ${name}`;
const file = (path: string): PrFile => ({ path, additions: 2, deletions: 0, patch: patch(path) });

// GitHub order differs from the smart order on purpose.
const FILES = [
  file("README.md"),
  file("pnpm-lock.yaml"),
  file("src/a.test.ts"),
  file("src/core.ts"),
  file("src/other.ts"),
  file("src/index.ts"),
];

const sf = (path: string, finding_lines: number[] = []) => ({ path, additions: 2, deletions: 0, finding_lines });

function smartDiff(overrides: Partial<Record<string, number[]>> = {}): SmartDiffResponse {
  return {
    groups: [
      { role: "core", files: [sf("src/core.ts", overrides["src/core.ts"]), sf("src/other.ts", overrides["src/other.ts"])] },
      { role: "tests", files: [sf("src/a.test.ts")] },
      { role: "wiring", files: [sf("src/index.ts")] },
      { role: "docs", files: [sf("README.md")] },
      { role: "boilerplate", files: [sf("pnpm-lock.yaml")] },
    ],
    split_suggestion: { too_big: false, total_lines: 12, proposed_splits: [] },
  } as SmartDiffResponse;
}

function finding(id: string, file: string, start_line: number, severity: FindingRecord["severity"] = "WARNING"): FindingRecord {
  return {
    id,
    severity,
    category: "bug",
    title: `Title ${id}`,
    file,
    start_line,
    end_line: start_line,
    rationale: "because",
    suggestion: "do the fix",
    confidence: 0.9,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  };
}

function review(findings: FindingRecord[]): ReviewRecord[] {
  return [
    {
      id: "r1",
      pr_id: "p1",
      agent_id: null,
      run_id: null,
      kind: "review",
      verdict: "comment",
      summary: null,
      score: null,
      model: null,
      created_at: "2024-01-01T00:00:00Z",
      findings,
    },
  ];
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ prReview, shell, brief }}>
        <DiffTab prId="p1" filesCount={FILES.length} files={FILES} repoFullName="acme/api" headSha="sha1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const groupHeaders = () => screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-expanded"));
const PATHS = new Set(FILES.map((f) => f.path));
/** Rendered file-header paths, in document order. */
const paths = () => screen.getAllByText((_, el) => !!el && el.classList.contains("mono") && PATHS.has(el.textContent ?? "")).map((e) => e.textContent);

beforeEach(() => {
  h.reviews = [];
  h.reviewsError = false;
  h.smartDiff = { data: smartDiff(), isLoading: false, isError: false };
  h.post.mockClear();
});

describe("DiffTab smart order", () => {
  it("shows role groups in order with labels, descriptions and file counts, lock file under Boilerplate", () => {
    renderTab();
    const headers = groupHeaders();
    expect(headers.map((b) => b.textContent)).toEqual([
      expect.stringContaining("Core logic"),
      expect.stringContaining("Tests"),
      expect.stringContaining("Wiring"),
      expect.stringContaining("Docs"),
      expect.stringContaining("Boilerplate"),
    ]);
    expect(headers[0]).toHaveTextContent("2 files");
    expect(headers[0]).toHaveTextContent("The substance of the change");
    expect(headers[4]).toHaveTextContent("1 files");
    // the lock file sits in the Boilerplate group, which is collapsed
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
  });

  it("collapses docs and boilerplate by default and expands them on click", () => {
    renderTab();
    expect(screen.getByRole("button", { name: /Docs/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: /Boilerplate/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: /Core logic/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByText("README.md")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Docs/ }));
    expect(screen.getByText("README.md")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Boilerplate/ }));
    expect(screen.getByText("pnpm-lock.yaml")).toBeInTheDocument();
  });

  it("shows the totals summary of the PR files", () => {
    renderTab();
    expect(screen.getByText("Reviewer-ordered diff")).toBeInTheDocument();
    expect(screen.getByText(/6 files/)).toHaveTextContent("6 files · +12 −0");
  });

  it("toggles to Original order (GitHub order, no group headers) and back", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /Core logic/ })).not.toBeInTheDocument();
    expect(paths()).toEqual(FILES.map((f) => f.path));

    fireEvent.click(screen.getByRole("button", { name: "Smart order" }));
    expect(screen.getByRole("button", { name: /Core logic/ })).toBeInTheDocument();
  });

  it("falls back to a flat list while smart-diff is loading, with no file dots but inline finding cards", () => {
    h.smartDiff = { data: undefined, isLoading: true, isError: false };
    h.reviews = review([finding("f1", "src/core.ts", 2)]);
    renderTab();
    expect(screen.queryByRole("button", { name: /Core logic/ })).not.toBeInTheDocument();
    expect(paths()).toEqual(FILES.map((f) => f.path));
    expect(screen.queryByTestId("file-finding-dot")).not.toBeInTheDocument();
    expect(screen.getByText("Title f1")).toBeInTheDocument();
  });

  it("puts files the response omits into the core group", () => {
    const sd = smartDiff();
    sd.groups[0]!.files = sd.groups[0]!.files.filter((f) => f.path !== "src/other.ts");
    h.smartDiff = { data: sd, isLoading: false, isError: false };
    renderTab();
    expect(screen.getByText("src/other.ts")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Core logic/ })).toHaveTextContent("2 files");
  });
});

describe("DiffTab findings", () => {
  it("shows '● 2' on a group with 2 files and 5 findings, a file dot on each, and none without findings", () => {
    h.smartDiff = { data: smartDiff({ "src/core.ts": [2, 3], "src/other.ts": [2, 3] }), isLoading: false, isError: false };
    h.reviews = review([
      finding("f1", "src/core.ts", 2),
      finding("f2", "src/core.ts", 3),
      finding("f3", "src/other.ts", 2),
      finding("f4", "src/other.ts", 3),
      finding("f5", "src/other.ts", 2),
    ]);
    renderTab();
    expect(screen.getByLabelText("2 files with findings")).toHaveTextContent("● 2");
    expect(screen.getAllByTestId("file-finding-dot")).toHaveLength(2);
    // only core has the marker
    expect(screen.getAllByText(/^● /)).toHaveLength(1);
  });

  it("shows no marker and no dot when the review has no findings", () => {
    h.reviews = review([]);
    renderTab();
    expect(screen.queryByText(/^● /)).not.toBeInTheDocument();
    expect(screen.queryByTestId("file-finding-dot")).not.toBeInTheDocument();
  });

  it("renders the FindingCard under its start_line with title, suggested fix and Accept/Dismiss", () => {
    h.smartDiff = { data: smartDiff({ "src/core.ts": [2] }), isLoading: false, isError: false };
    h.reviews = review([finding("f1", "src/core.ts", 2, "CRITICAL")]);
    renderTab();
    const card = screen.getByText("Title f1").closest("[data-finding-id]") as HTMLElement;
    expect(card).toBeInTheDocument();
    expect(within(card).getByText("Suggested fix")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /Accept/ })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /Dismiss/ })).toBeInTheDocument();
    // new-side line 2 is "added src/core.ts"; the card comes right after that row, before line 3
    const row = screen.getAllByText("added src/core.ts")[0]!;
    const next = screen.getAllByText("second src/core.ts")[0]!;
    expect(row.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(next.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.getByText("blocker")).toBeInTheDocument();
  });

  it("Accept posts to /findings/<id>/accept", async () => {
    h.smartDiff = { data: smartDiff({ "src/core.ts": [2] }), isLoading: false, isError: false };
    h.reviews = review([finding("f1", "src/core.ts", 2)]);
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    await waitFor(() => expect(h.post).toHaveBeenCalledWith("/findings/f1/accept", undefined));
  });

  it("hides finding cards with the same toggle as GitHub comments, keeping the line label and file dot", () => {
    h.smartDiff = { data: smartDiff({ "src/core.ts": [2] }), isLoading: false, isError: false };
    h.reviews = review([finding("f1", "src/core.ts", 2, "CRITICAL")]);
    renderTab();
    expect(screen.getByText("Title f1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide comments (1)" }));
    expect(screen.queryByText("Title f1")).not.toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
    expect(screen.getByTestId("file-finding-dot")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show comments (1)" }));
    expect(screen.getByText("Title f1")).toBeInTheDocument();
  });
});

describe("DiffTab empty state", () => {
  it("says no review has run yet instead of showing zero counters", () => {
    h.reviews = [];
    renderTab();
    expect(screen.getByRole("status")).toHaveTextContent(/No review yet/);
    expect(screen.queryByText(/^● /)).not.toBeInTheDocument();
  });

  it("drops the empty state once a review exists, even one without findings", () => {
    h.reviews = review([]);
    renderTab();
    expect(screen.queryByText(/No review yet/)).not.toBeInTheDocument();
  });
});

describe("DiffTab with a target", () => {
  const scroll = vi.fn();
  beforeEach(() => {
    scroll.mockReset();
    Element.prototype.scrollIntoView = scroll;
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  const tree = (target: { file: string; line: number | null } | null, files: PrFile[]) => (
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ prReview, shell, brief }}>
        <DiffTab prId="p1" filesCount={files.length} files={files} target={target} />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const renderTarget = (file: string, line: number | null, files: PrFile[] = FILES) =>
    render(tree({ file, line }, files));
  const fileCard = (path: string) => screen.getByRole("group", { name: path });
  const currentLine = () => document.querySelector('[aria-current="location"]');
  /** The elements that were scrolled to, with the options used. */
  const scrolls = () => scroll.mock.calls.map((args, i) => ({ el: scroll.mock.instances[i], options: args[0] }));

  it("AC-8 AC-9: opens a file in a collapsed group, highlights the line, scrolls to it and focuses the file", () => {
    renderTarget("README.md", 2);
    expect(screen.getByRole("button", { name: /Docs/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /Boilerplate/ })).toHaveAttribute("aria-expanded", "false");
    const card = fileCard("README.md");
    expect(within(card).getByText("added README.md")).toBeInTheDocument();
    expect(currentLine()).toHaveTextContent("added README.md");
    expect(document.querySelectorAll('[aria-current="location"]')).toHaveLength(1);
    expect(scrolls()).toEqual([{ el: currentLine(), options: { block: "center" } }]);
    expect(card).toHaveFocus();
  });

  it("AC-8: opens a file with more than 200 changed lines", () => {
    const big = { ...file("src/core.ts"), additions: 150, deletions: 60 };
    const files = FILES.map((f) => (f.path === big.path ? big : f));
    renderTarget("src/core.ts", 2, files);
    expect(within(fileCard("src/core.ts")).getByText("added src/core.ts")).toBeInTheDocument();
    expect(currentLine()).toHaveTextContent("added src/core.ts");
  });

  it("AC-8 EC-7: shows the target in the Original order and does not reveal it a second time", () => {
    renderTarget("src/core.ts", 2);
    expect(scroll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(currentLine()).toHaveTextContent("added src/core.ts");
    expect(within(fileCard("src/core.ts")).getByText("added src/core.ts")).toBeInTheDocument();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the line is not in the shown diff", patch("src/core.ts")],
    ["the file has no diff text", null],
  ])("AC-8 EC-8: shows the file without a highlight when %s", (_name, diff) => {
    const files = FILES.map((f) => (f.path === "src/core.ts" ? { ...f, patch: diff } : f));
    renderTarget("src/core.ts", 99, files);
    const card = fileCard("src/core.ts");
    expect(currentLine()).toBeNull();
    expect(scrolls()).toEqual([{ el: card, options: { block: "start" } }]);
    expect(card).toHaveFocus();
  });

  it("AC-10: a target without a line shows and focuses the file", () => {
    renderTarget("pnpm-lock.yaml", null);
    const card = fileCard("pnpm-lock.yaml");
    expect(within(card).getByText("added pnpm-lock.yaml")).toBeInTheDocument();
    expect(currentLine()).toBeNull();
    expect(card).toHaveFocus();
  });

  it("AC-9: highlights the added line when the patch ends in a no-newline marker", () => {
    const diff = "@@ -1,1 +1,2 @@\n ctx\n+the last line\n\\ No newline at end of file";
    renderTarget("src/core.ts", 2, [{ ...file("src/core.ts"), patch: diff }]);
    expect(currentLine()).toHaveTextContent("the last line");
  });

  it("AC-11 NFR-4 NFR-8: a file outside the PR gets the message with its path, focused, above the normal diff", () => {
    const path = "src/caller<b>x</b>.ts";
    renderTarget(path, 4);
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent(`File not in this PR's diff: ${path}`);
    expect(note.querySelector("b")).toBeNull();
    expect(note).toHaveFocus();
    expect(note.compareDocumentPosition(screen.getByText("src/core.ts")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("group", { name: /src|README|lock/ })).not.toBeInTheDocument();
    expect(scroll).not.toHaveBeenCalled();
  });

  it.each(["Smart Diff", "the reviews"])("AC-8: reveals once, only after %s arrived", (late) => {
    if (late === "Smart Diff") h.smartDiff = { data: undefined, isLoading: true, isError: false };
    else h.reviews = undefined;
    const target = { file: "src/core.ts", line: 2 };
    const view = render(tree(target, FILES));
    expect(scroll).not.toHaveBeenCalled();

    h.smartDiff = { data: smartDiff(), isLoading: false, isError: false };
    h.reviews = [];
    view.rerender(tree(target, FILES));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(fileCard("src/core.ts")).toHaveFocus();
    view.rerender(tree(target, FILES));
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("AC-8: still reveals when the reviews and Smart Diff fail", () => {
    h.reviews = undefined;
    h.reviewsError = true;
    h.smartDiff = { data: undefined, isLoading: false, isError: true };
    renderTarget("src/core.ts", 2);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(fileCard("src/core.ts")).toHaveFocus();
  });

  it("NFR-6: without a target nothing is opened, highlighted, scrolled or focused", () => {
    render(tree(null, FILES));
    expect(screen.getByRole("button", { name: /Docs/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: /src|README|lock/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(currentLine()).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
  });
});
