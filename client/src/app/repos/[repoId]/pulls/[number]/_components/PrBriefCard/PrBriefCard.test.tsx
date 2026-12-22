import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, act, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BriefInput, ReviewRecord } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { briefRecord, deferred, finding, reviewRecord } from "../../../../../../../test/pr-brief";

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, get: h.get, post: h.post } };
});

import { ApiError } from "@/lib/api";
import { PrBriefCard } from "./PrBriefCard";

let stored: unknown;
let reviews: ReviewRecord[];
let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  stored = { brief: null };
  reviews = [];
  h.get.mockReset();
  h.post.mockReset();
  h.get.mockImplementation(async (path: string) => (path.endsWith("/reviews") ? reviews : stored));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderCard() {
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ brief, prReview }}>
        <PrBriefCard prId="p1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const card = () => screen.getByRole("region", { name: "PR Brief" });
const generateButton = () => screen.findByRole("button", { name: "Generate brief" });
const refreshButton = () => screen.findByRole("button", { name: "Refresh brief" });
const failure = (status: number, code: string, message: string) => new ApiError(message, status, code);

describe("PrBriefCard states", () => {
  it("AC-1: without a brief it says what a brief contains, offers Generate brief and sends no request", async () => {
    renderCard();
    expect(await generateButton()).toBeInTheDocument();
    expect(within(card()).getByText(brief.emptyHint)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh brief" })).not.toBeInTheDocument();
    expect(screen.queryByText("Brief cost · tokens in→out")).not.toBeInTheDocument();
    expect(h.post).not.toHaveBeenCalled();
  });

  it("NFR-2: shows a stored brief with its own model, cost and tokens, without a generation request", async () => {
    stored = { brief: briefRecord() };
    renderCard();
    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(screen.getByText("Brief cost · tokens in→out")).toBeInTheDocument();
    expect(screen.getByText("$0.014 · 8.2K→1.3K")).toBeInTheDocument();
    expect(screen.getByText("openai/gpt-4.1")).toBeInTheDocument();
    expect(await refreshButton()).toBeInTheDocument();
    expect(screen.queryByText(/Outdated/)).not.toBeInTheDocument();
    expect(h.post).not.toHaveBeenCalled();
  });

  it("NFR-2: shows a dash when the cost is unknown", async () => {
    stored = { brief: briefRecord({ cost_usd: null }) };
    renderCard();
    expect(await screen.findByText("— · 8.2K→1.3K")).toBeInTheDocument();
    expect(screen.queryByText(/\$0/)).not.toBeInTheDocument();
  });

  it("AC-3 EC-14: marks an outdated brief and still names its missing inputs", async () => {
    stored = {
      brief: briefRecord({
        stale: true,
        inputs: [{ input: "intent", status: "missing", reason: "not_generated", refs: [], omitted_refs: [] }],
      }),
    };
    renderCard();
    expect(await screen.findByText("Outdated: the pull request has new commits.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Missing from this brief" })).toHaveTextContent("Intent");
  });

  it("AC-2 NFR-1 NFR-3 NFR-8: a first generation shows feedback and placeholders, sends one request and keeps focus on the button", async () => {
    const request = deferred<unknown>();
    h.post.mockReturnValue(request.promise);
    renderCard();
    const button = await generateButton();
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Generating the brief…"));
    fireEvent.click(button);
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    expect(card().querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText(brief.emptyHint)).not.toBeInTheDocument();

    await act(async () => request.resolve(briefRecord()));
    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Brief ready.");
    expect(card().querySelector('[aria-busy="true"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh brief" })).toBe(button);
    expect(button).toHaveFocus();
  });

  it("AC-12: a refresh keeps the current brief visible until the new one arrives", async () => {
    stored = { brief: briefRecord({ summary: "old summary" }) };
    const request = deferred<unknown>();
    h.post.mockReturnValue(request.promise);
    renderCard();
    fireEvent.click(await refreshButton());
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Generating the brief…"));
    expect(screen.getByText("old summary")).toBeInTheDocument();

    await act(async () => request.resolve(briefRecord({ summary: "new summary" })));
    expect(await screen.findByText("new summary")).toBeInTheDocument();
    expect(screen.queryByText("old summary")).not.toBeInTheDocument();
    expect(h.post).toHaveBeenCalledTimes(1);
  });

  it("NFR-2: after 10 seconds of waiting it says generation can take up to 60 seconds", async () => {
    vi.useFakeTimers();
    h.post.mockReturnValue(deferred().promise);
    renderCard();
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.click(screen.getByRole("button", { name: "Generate brief" }));
    await act(() => vi.advanceTimersByTimeAsync(9_900));
    expect(screen.getByRole("status")).not.toHaveTextContent("Generation can take up to 60 seconds.");
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByRole("status")).toHaveTextContent("Generation can take up to 60 seconds.");
  });
});

describe("PrBriefCard failures", () => {
  it.each([
    [500, "internal_error", false],
    [500, "internal_error", true],
    [502, "external_service_error", false],
    [502, "external_service_error", true],
  ])("AC-13: a %i generation failure (%s, stored brief: %s) shows the cause and Retry, which generates again", async (status, code, hasBrief) => {
    stored = { brief: hasBrief ? briefRecord() : null };
    h.post.mockRejectedValueOnce(failure(status, code, "The model did not answer"));
    renderCard();
    fireEvent.click(hasBrief ? await refreshButton() : await generateButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not generate the brief. The model did not answer");
    expect(within(alert).queryByRole("link")).not.toBeInTheDocument();
    if (hasBrief) expect(screen.getByText("Adds a limiter to the public API.")).toBeInTheDocument();

    h.post.mockResolvedValueOnce(briefRecord({ summary: "second try" }));
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("second try")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(h.post).toHaveBeenCalledTimes(2);
  });

  it("NFR-8: retrying from the alert moves focus to the button that stays", async () => {
    h.post.mockRejectedValueOnce(failure(502, "external_service_error", "boom"));
    h.post.mockReturnValue(deferred().promise);
    renderCard();
    const button = await generateButton();
    fireEvent.click(button);
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("button", { name: "Retry" }));
    expect(button).toHaveFocus();
  });

  it.each([false, true])("AC-13: config_error (stored brief: %s) offers Settings and no Retry", async (hasBrief) => {
    stored = { brief: hasBrief ? briefRecord() : null };
    h.post.mockRejectedValue(failure(500, "config_error", "No provider key"));
    renderCard();
    fireEvent.click(hasBrief ? await refreshButton() : await generateButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No provider key");
    expect(within(alert).getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings/api-keys");
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
  });

  it("AC-13: a failed load shows the cause and Retry reads the brief again", async () => {
    let fail = true;
    h.get.mockImplementation(async (path: string) => {
      if (path.endsWith("/reviews")) return [];
      if (fail) throw failure(500, "internal_error", "Database down");
      return { brief: briefRecord() };
    });
    renderCard();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the brief. Database down");
    expect(screen.queryByText(brief.emptyHint)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();

    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(h.post).not.toHaveBeenCalled();
  });

  it("AC-13: a failed re-read is shown even though the older brief is still there", async () => {
    stored = { brief: briefRecord() };
    renderCard();
    await screen.findByText("Adds a limiter to the public API.");
    h.get.mockRejectedValue(failure(500, "internal_error", "Database down"));
    await act(() => client.invalidateQueries({ queryKey: ["pr-brief", "p1"] }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the brief.");
    expect(screen.getByText("Adds a limiter to the public API.")).toBeInTheDocument();
  });
});

describe("PrBriefCard missing inputs", () => {
  const input = (over: Partial<BriefInput>): BriefInput => ({
    input: "specs",
    status: "partial",
    reason: "over_budget",
    refs: [],
    omitted_refs: [],
    ...over,
  });

  it.each([
    ["not_generated", "intent", "missing", "Intent (missing): It has not been generated yet."],
    ["outdated", "diff_stats", "partial", "Diff statistics (partial): It comes from an older commit."],
    ["index_incomplete", "blast_radius", "missing", "Blast radius (missing): The repository index is incomplete."],
    ["none_attached", "specs", "missing", "Attached specs (missing): No documents are attached to the enabled agents."],
    ["over_budget", "description", "partial", "Description (partial): It did not fit within the model input limit."],
    ["empty", "description", "missing", "Description (missing): It is empty."],
    ["unreadable", "linked_issue", "missing", "Linked issue (missing): It could not be read."],
  ] as const)("AC-14: names an input with reason %s in plain words", async (reason, name, status, text) => {
    stored = { brief: briefRecord({ inputs: [input({ input: name, status, reason })] }) };
    renderCard();
    const list = await screen.findByRole("list", { name: "Missing from this brief" });
    expect(within(list).getByRole("listitem")).toHaveTextContent(text);
  });

  it("AC-14: lists the left-out documents and not the included inputs", async () => {
    stored = {
      brief: briefRecord({
        inputs: [
          input({ input: "intent", status: "included", reason: null }),
          input({ omitted_refs: ["docs/one.md", "docs/two.md"] }),
        ],
      }),
    };
    renderCard();
    const list = await screen.findByRole("list", { name: "Missing from this brief" });
    expect(list).toHaveTextContent("Left out:");
    expect(within(list).getByText("docs/one.md")).toBeInTheDocument();
    expect(within(list).getByText("docs/two.md")).toBeInTheDocument();
    expect(list).not.toHaveTextContent("Intent");
  });

  it("AC-14: shows no missing list when every input was included", async () => {
    stored = { brief: briefRecord({ inputs: [input({ status: "included", reason: null })] }) };
    renderCard();
    await screen.findByText("Adds a limiter to the public API.");
    expect(screen.queryByText("Missing from this brief")).not.toBeInTheDocument();
  });
});

describe("PrBriefCard latest review", () => {
  it("AC-15: shows the latest review's verdict, counts, agent and score, labelled and without its text", async () => {
    stored = { brief: briefRecord() };
    reviews = [
      reviewRecord({
        findings: [
          finding("a", { severity: "CRITICAL" }),
          finding("b", { severity: "CRITICAL", dismissed_at: "2026-01-02T00:00:00Z" }),
          finding("c"),
        ],
      }),
    ];
    renderCard();
    expect(await screen.findByText("From the latest review")).toBeInTheDocument();
    expect(card()).toHaveTextContent("Request changes");
    expect(card()).toHaveTextContent("3 findings · 1 blockers");
    expect(card()).toHaveTextContent("Security Agent");
    expect(card()).toHaveTextContent("62");
    expect(card()).toHaveTextContent("PR SCORE");
    expect(screen.queryByText("The review's own text.")).not.toBeInTheDocument();
  });

  it("AC-15 EC-3: without a review there is no verdict or score, and the brief is still shown", async () => {
    stored = { brief: briefRecord() };
    renderCard();
    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(screen.queryByText("From the latest review")).not.toBeInTheDocument();
    expect(card()).not.toHaveTextContent("PR SCORE");
  });

  it("AC-15: hides the row when the latest review has no verdict", async () => {
    reviews = [reviewRecord({ verdict: null })];
    renderCard();
    await generateButton();
    await waitFor(() => expect(client.getQueryData(["reviews", "p1"])).toBeDefined());
    expect(screen.queryByText("From the latest review")).not.toBeInTheDocument();
  });

  it("AC-15 EC-4: a newer review without findings wins over an older one with blockers", async () => {
    reviews = [
      reviewRecord({ id: "new", agent_name: "Style Agent", verdict: "approve", score: 95 }),
      reviewRecord({ id: "old", findings: [finding("a", { severity: "CRITICAL" })] }),
    ];
    renderCard();
    expect(await screen.findByText("Style Agent")).toBeInTheDocument();
    expect(card()).toHaveTextContent("0 findings");
    expect(card()).not.toHaveTextContent("blocker");
    expect(screen.queryByText("Security Agent")).not.toBeInTheDocument();
  });
});

describe("PrBriefCard model text", () => {
  it("NFR-4: shows HTML and markdown in the summary as plain text", async () => {
    const summary = "<script>alert(1)</script> [click](https://evil.example) **bold**";
    stored = { brief: briefRecord({ summary }) };
    renderCard();
    expect(await screen.findByText(summary)).toBeInTheDocument();
    expect(card().querySelector("script, strong")).toBeNull();
    expect(within(card()).queryByRole("link")).not.toBeInTheDocument();
  });
});
