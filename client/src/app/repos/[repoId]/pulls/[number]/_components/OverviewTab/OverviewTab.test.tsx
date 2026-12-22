import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrIntent } from "@devdigest/shared";
import intent from "../../../../../../../../messages/en/intent.json";
import blast from "../../../../../../../../messages/en/blast.json";
import brief from "../../../../../../../../messages/en/brief.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { briefRecord, deferred, risk } from "../../../../../../../test/pr-brief";

const h = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  intent: null as unknown,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, get: h.get, post: h.post } };
});

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/pulls/5" }));

// The query keys stay real: a successful generation invalidates them.
vi.mock("@/lib/hooks/intent", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/intent")>()),
  usePrIntent: () => ({ data: { intent: h.intent }, isLoading: false, isError: false, refetch: vi.fn() }),
  useClassifyIntent: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/hooks/blast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/blast")>()),
  useBlastRadius: () => ({
    data: { changed_symbols: [], downstream: [], summary: "", degraded: false },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/repo-intel", () => ({
  useResyncRepoIntel: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false }),
}));

vi.mock("@/lib/hooks/pr-history", () => ({
  usePrHistory: () => ({ data: { history: [], github_connected: true }, isLoading: false, isError: false, refetch: vi.fn() }),
}));

import { OverviewTab } from "./OverviewTab";

const INTENT: PrIntent = {
  pr_id: "p1",
  summary: "Add rate limiting",
  in_scope: [],
  out_of_scope: [],
  risk_areas: ["Public API contract"],
  confidence: "high",
  missing_context: [],
  sources: [],
  head_sha: "sha-1",
  provider: "openai",
  model: "gpt-4.1",
  stale: false,
  created_at: "2026-01-01T00:00:00.000Z",
};
const FOCUS = "Review focus — read these first";

let stored: unknown;
let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  stored = { brief: null };
  h.intent = null;
  h.get.mockReset();
  h.post.mockReset();
  h.get.mockImplementation(async (path: string) => (path.endsWith("/reviews") ? [] : stored));
});
afterEach(cleanup);

type Messages = React.ComponentProps<typeof NextIntlClientProvider>["messages"];
function tree(body: string | null, listHeadSha?: string, messages: Messages = { intent, blast, brief, prReview }) {
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={messages}>
        <OverviewTab
          prId="p1"
          prBody={body}
          repoId="r1"
          repoFullName="acme/api"
          headSha="abc123"
          listHeadSha={listHeadSha}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
const renderTab = (body: string | null = null) => render(tree(body));
const follows = (a: HTMLElement, b: HTMLElement) =>
  expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
const region = (name: string) => screen.getByRole("region", { name });
const intentCard = () => region("Intent");

describe("OverviewTab", () => {
  it("shows the Intent card above the PR description", () => {
    renderTab("Adds rate limiting.");
    follows(intentCard(), screen.getByText("Adds rate limiting."));
  });

  it("shows the Blast radius region after the Intent region", () => {
    renderTab("Adds rate limiting.");
    follows(intentCard(), region("Blast radius"));
  });

  it("still shows the Intent card when the PR has no description", () => {
    renderTab(null);
    expect(intentCard()).toBeInTheDocument();
    expect(screen.queryByText("Description")).not.toBeInTheDocument();
  });
});

describe("OverviewTab with the PR Brief", () => {
  it("AC-1 AC-5: without a brief offers Generate brief, keeps the intent's risk phrases and shows no Review focus", async () => {
    h.intent = INTENT;
    renderTab();
    expect(await screen.findByRole("button", { name: "Generate brief" })).toBeInTheDocument();
    expect(within(intentCard()).getByText("Risk areas")).toBeInTheDocument();
    expect(within(intentCard()).getByText("Public API contract")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: FOCUS })).not.toBeInTheDocument();
    expect(h.post).not.toHaveBeenCalled();
  });

  it("AC-2 AC-4 AC-7: a finished generation shows summary, Risk areas and Review focus together with Intent and Blast radius", async () => {
    h.intent = INTENT;
    h.post.mockResolvedValue(briefRecord());
    renderTab("Adds rate limiting.");
    fireEvent.click(await screen.findByRole("button", { name: "Generate brief" }));

    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(within(intentCard()).getByText("Token leak")).toBeInTheDocument();
    expect(within(intentCard()).queryByText("Public API contract")).not.toBeInTheDocument();
    expect(within(intentCard()).getAllByText("Risk areas")).toHaveLength(1);
    expect(within(region(FOCUS)).getByRole("link", { name: "src/core.ts:2" })).toBeInTheDocument();
    follows(region("PR Brief"), intentCard());
    follows(intentCard(), region("Blast radius"));
    follows(region("Blast radius"), region(FOCUS));
    follows(region(FOCUS), screen.getByText("Adds rate limiting."));
  });

  it("AC-8 AC-10: brief links address Files changed of this PR, with the line only for review focus", async () => {
    stored = { brief: briefRecord() };
    renderTab();
    expect(await screen.findByRole("link", { name: "src/core.ts:2" })).toHaveAttribute(
      "href",
      "/repos/r1/pulls/5?tab=diff&file=src%2Fcore.ts&line=2",
    );
    expect(within(intentCard()).getByRole("link", { name: "src/core.ts" })).toHaveAttribute(
      "href",
      "/repos/r1/pulls/5?tab=diff&file=src%2Fcore.ts",
    );
  });

  it("EC-1: a brief with no risks and no review focus says both", async () => {
    stored = { brief: briefRecord({ risks: { risks: [] }, review_focus: [] }) };
    renderTab();
    expect(await screen.findByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.getByText("No specific lines to start with.")).toBeInTheDocument();
  });

  it("AC-4 EC-2: a brief without an intent shows Risk areas below the Intent card's empty state", async () => {
    stored = { brief: briefRecord() };
    renderTab();
    const title = await within(intentCard()).findByText("Token leak");
    follows(within(intentCard()).getByText("No intent derived yet"), title);
  });

  it("NFR-1: a first generation shows placeholders for the summary, Review focus and Risk areas", async () => {
    h.post.mockReturnValue(deferred().promise);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Generate brief" }));
    await waitFor(() => expect(region(FOCUS).querySelector('[aria-busy="true"]')).not.toBeNull());
    expect(region("PR Brief").querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(intentCard().querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("NFR-1: during a first generation the intent's phrases stay instead of a risk placeholder", async () => {
    h.intent = INTENT;
    h.post.mockReturnValue(deferred().promise);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Generate brief" }));
    await waitFor(() => expect(region(FOCUS)).toBeInTheDocument());
    expect(within(intentCard()).getByText("Public API contract")).toBeInTheDocument();
    expect(intentCard().querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("NFR-3 EC-6: leaving Overview keeps the generation running, and coming back sends no second request", async () => {
    const request = deferred<unknown>();
    h.post.mockReturnValue(request.promise);
    const view = renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Generate brief" }));
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    view.unmount();

    renderTab();
    const button = await screen.findByRole("button", { name: "Generate brief" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(h.post).toHaveBeenCalledTimes(1);
    await act(async () => request.resolve(briefRecord()));
    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
  });

  it("AC-3 EC-13: a new head commit in the PR list marks the brief as outdated", async () => {
    stored = { brief: briefRecord() };
    const view = render(tree(null, "sha-1"));
    await screen.findByText("Adds a limiter to the public API.");
    expect(screen.queryByText(/Outdated/)).not.toBeInTheDocument();
    stored = { brief: briefRecord({ stale: true }) };
    view.rerender(tree(null, "sha-2"));
    expect(await screen.findByText("Outdated: the pull request has new commits.")).toBeInTheDocument();
  });

  it("NFR-9: the labels of PR Brief, Risk areas and Review focus come from the brief messages", async () => {
    const mark = (value: unknown): unknown =>
      typeof value === "string"
        ? `~${value}`
        : Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, mark(v)]));
    stored = {
      brief: briefRecord({
        stale: true,
        risks: { risks: [risk("Token leak", { severity: "high" })] },
        inputs: [{ input: "specs", status: "partial", reason: "over_budget", refs: [], omitted_refs: ["d.md"] }],
      }),
    };
    render(tree(null, undefined, { intent, blast, prReview, brief: mark(brief) as typeof brief }));
    await screen.findByText("Adds a limiter to the public API.");
    for (const text of [
      "~PR Brief",
      "~Outdated: the pull request has new commits.",
      "~Brief cost · tokens in→out",
      "~Risk areas",
      "~High severity",
      "~Review focus — read these first",
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "~Refresh brief" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "~Missing from this brief" })).toHaveTextContent(
      "~Attached specs (~partial): ~It did not fit within the model input limit.~Left out:d.md",
    );
    cleanup();

    stored = { brief: null };
    client.clear();
    render(tree(null, undefined, { intent, blast, prReview, brief: mark(brief) as typeof brief }));
    expect(await screen.findByRole("button", { name: "~Generate brief" })).toBeInTheDocument();
    expect(screen.getByText(`~${brief.emptyHint}`)).toBeInTheDocument();
  });
});
