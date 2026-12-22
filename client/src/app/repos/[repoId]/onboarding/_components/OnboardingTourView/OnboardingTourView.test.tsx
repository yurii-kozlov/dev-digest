import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { OnboardingSkeletonReason, OnboardingState } from "@devdigest/shared";
import { deferred, fail, fakeApi, newClient, ok, type Reply } from "../../../../../../test/project-context";
import {
  BASE,
  GENERATE,
  Providers,
  TITLES,
  none,
  setup,
  state,
  stubClipboard,
  tour,
} from "../../../../../../test/onboarding";
import OnboardingTourPage from "../../page";

const nav = vi.hoisted(() => ({ repoId: "r1" }));
vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: nav.repoId }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: nav.repoId, name: `repo-${nav.repoId}`, full_name: `acme/repo-${nav.repoId}` } }),
  useRepoNotFound: () => false,
}));

let restoreClipboard: (() => void) | null = null;

beforeEach(() => {
  nav.repoId = "r1";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  restoreClipboard?.();
  restoreClipboard = null;
  window.history.replaceState(null, "", "/");
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const queryButton = (name: string | RegExp) => screen.queryByRole("button", { name });
const sectionTitles = () => screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const notes = () => screen.queryAllByRole("note");
const note = (text: RegExp) => notes().find((n) => text.test(n.textContent ?? ""))!;
const status = () => screen.getByRole("status");

const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
/** Lets the stubbed requests settle and the clock move, under fake timers. */
const tick = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};

describe("Onboarding Tour page: ready tour (SPEC-07)", () => {
  it("SPEC-07 AC-1: shows the five sections and the 'On this page' entries in order", async () => {
    const shuffled = tour();
    shuffled.sections.reverse();
    setup({ get: () => ok(state({ tour: shuffled })) });
    await screen.findByRole("heading", { name: TITLES.architecture });
    expect(sectionTitles()).toEqual(Object.values(TITLES));
    const onThisPage = screen.getByRole("navigation", { name: "On this page" });
    expect(within(onThisPage).getAllByRole("button").map((b) => b.textContent)).toEqual(Object.values(TITLES));
  });

  it("SPEC-07 AC-2: the header names the repo, the age and the number of indexed files", async () => {
    setup();
    expect(await screen.findByText(/Generated from index of 320 files/)).toHaveTextContent("last refreshed 2h ago");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("api");
    expect(screen.queryByText(/source files/)).not.toBeInTheDocument();
  });

  it("SPEC-07 AC-2: a partial tour says on how many of how many source files it is based", async () => {
    setup({
      get: () => ok(state({ tour: tour({ index: { files_indexed: 5000, files_total: 12450, partial: true } }) })),
    });
    expect(await screen.findByText(/Based on 5,000 of 12,450 source files/)).toHaveTextContent("last refreshed 2h ago");
    expect(screen.queryByText(/Generated from index/)).not.toBeInTheDocument();
  });

  it("SPEC-07 NFR-9: an AI tour shows the model and cost, and opening the page starts no generation", async () => {
    const { api } = setup();
    expect(await screen.findByText(/test-model-1/)).toHaveTextContent("$0.014");
    expect(api.of("POST")).toHaveLength(0);
  });

  it("SPEC-07 NFR-9: an unknown cost is shown as a dash", async () => {
    setup({ get: () => ok(state({ tour: tour({ cost_usd: null }) })) });
    expect(await screen.findByText(/test-model-1/)).toHaveTextContent("cost —");
  });
});

describe("Onboarding Tour page: no tour and generation (SPEC-07)", () => {
  it("SPEC-07 AC-8: the empty state says what a tour contains and offers to generate one", async () => {
    const { api } = setup({ get: () => ok(none()) });
    expect(await screen.findByRole("button", { name: "Generate onboarding tour" })).toBeInTheDocument();
    const page = document.body.textContent!.toLowerCase();
    for (const part of ["architecture", "critical paths", "run", "reading path", "first tasks"]) {
      expect(page).toContain(part);
    }
    expect(sectionTitles()).toEqual([]);
    expect(api.of("POST")).toHaveLength(0);
  });

  it("SPEC-07 NFR-7: 'Share link' is not offered without a tour (empty, generating, failed load)", async () => {
    setup({ get: () => ok(none()) });
    await screen.findByRole("button", { name: "Generate onboarding tour" });
    expect(queryButton("Share link")).not.toBeInTheDocument();
    cleanup();

    setup({ get: () => ok(state({ state: "generating", tour: null })) });
    await screen.findByText(/Generating the onboarding tour…/);
    expect(queryButton("Share link")).not.toBeInTheDocument();
    cleanup();

    setup({ get: () => fail(500, "internal_error", "boom") });
    await screen.findByRole("alert");
    expect(queryButton("Share link")).not.toBeInTheDocument();
  });

  it("SPEC-07 NFR-1: loading and Generate show feedback while the request is still pending", async () => {
    const get = deferred<Reply>();
    const post = deferred<Reply>();
    fakeClock();
    const { api } = setup({ get: () => get.promise, routes: { [GENERATE]: () => post.promise } });
    await tick(0);
    expect(screen.getByLabelText("Loading the onboarding tour")).toHaveAttribute("aria-busy", "true");

    get.resolve(ok(none()));
    await tick(0);
    fireEvent.click(button("Generate onboarding tour"));
    await tick(50);
    expect(button("Generate onboarding tour")).toBeDisabled();
    expect(api.of("POST")).toHaveLength(1);
  });

  it("SPEC-07 AC-9: 202 shows progress, and the result appears within 3 s of being stored, without reload", async () => {
    fakeClock();
    let current: OnboardingState = none();
    setup({
      get: () => ok(current),
      routes: {
        [GENERATE]: () => {
          current = state({ state: "generating", tour: null });
          return ok(current, 202);
        },
      },
    });
    await tick(0);
    fireEvent.click(button("Generate onboarding tour"));
    await tick(0);
    expect(screen.getByText("Generating the onboarding tour…")).toBeInTheDocument();
    expect(status()).toHaveTextContent("Generating the onboarding tour.");

    await tick(5000);
    expect(screen.getByText("Generating the onboarding tour…")).toBeInTheDocument();
    current = state();
    await tick(3000);
    expect(sectionTitles()).toEqual(Object.values(TITLES));
    expect(screen.queryByText("Generating the onboarding tour…")).not.toBeInTheDocument();
    expect(status()).toHaveTextContent("The onboarding tour is ready.");
    expect(screen.queryByText(/did not finish/)).not.toBeInTheDocument();
  });

  it("SPEC-07 AC-9: a generation already running when the page opens is followed to its result", async () => {
    fakeClock();
    let current: OnboardingState = state({ state: "generating", tour: null });
    const { api } = setup({ get: () => ok(current) });
    await tick(0);
    expect(screen.getByText("Generating the onboarding tour…")).toBeInTheDocument();
    current = state();
    await tick(3000);
    expect(sectionTitles()).toEqual(Object.values(TITLES));
    expect(api.of("POST")).toHaveLength(0);
  });

  it("SPEC-07 AC-9: 'Regenerate' keeps the old tour visible while generating, then shows the new one", async () => {
    fakeClock();
    const old = state();
    let current: OnboardingState = old;
    setup({
      get: () => ok(current),
      routes: {
        [GENERATE]: () => {
          current = { ...old, state: "generating" };
          return ok(current, 202);
        },
      },
    });
    await tick(0);
    fireEvent.click(button("Regenerate"));
    await tick(0);
    expect(screen.getByText("Generating the onboarding tour…")).toBeInTheDocument();
    expect(sectionTitles()).toEqual(Object.values(TITLES));

    current = state({ tour: tour({ generated_at: new Date().toISOString(), index: { files_indexed: 321, files_total: 321, partial: false } }) });
    await tick(3000);
    expect(screen.getByText(/index of 321 files/)).toHaveTextContent("just now");
    expect(screen.queryByText("Generating the onboarding tour…")).not.toBeInTheDocument();
  });

  it("SPEC-07 NFR-7: a double click on Generate sends one request", async () => {
    const post = deferred<Reply>();
    const { api } = setup({ get: () => ok(none()), routes: { [GENERATE]: () => post.promise } });
    const generate = await screen.findByRole("button", { name: "Generate onboarding tour" });
    act(() => {
      fireEvent.click(generate);
      fireEvent.click(generate);
    });
    await act(async () => post.resolve(ok(state({ state: "generating", tour: null }), 202)));
    await screen.findByText("Generating the onboarding tour…");
    expect(api.of("POST")).toHaveLength(1);
  });

  it("SPEC-07 NFR-7: Regenerate, in the header or a notice, sends one request while a generation runs", async () => {
    const running = state({ state: "generating", outdated: true });
    const { api } = setup({
      get: () => ok(state({ outdated: true })),
      routes: { [GENERATE]: () => ok(running, 202) },
    });
    await screen.findByText("The repo changed since this tour");
    const [header, inNotice] = screen.getAllByRole("button", { name: "Regenerate" });
    act(() => {
      fireEvent.click(header!);
      fireEvent.click(header!);
      fireEvent.click(inNotice!);
    });
    await screen.findByText("Generating the onboarding tour…");
    for (const b of screen.getAllByRole("button", { name: "Regenerate" })) fireEvent.click(b);
    expect(api.of("POST")).toHaveLength(1);
  });

  it("SPEC-07 AC-9: a read that answers after the 202 does not hide the running generation", async () => {
    const stale = deferred<Reply>();
    let reads = 0;
    const { api, client } = setup({
      get: () => (++reads === 2 ? stale.promise : ok(reads === 1 ? state() : state({ state: "generating" }))),
      routes: { [GENERATE]: () => ok(state({ state: "generating" }), 202) },
    });
    await screen.findByRole("button", { name: "Regenerate" });
    act(() => {
      void client.invalidateQueries();
    });
    expect(api.of("GET", BASE)).toHaveLength(2);
    fireEvent.click(button("Regenerate"));
    await screen.findByText("Generating the onboarding tour…");
    await act(async () => stale.resolve(ok(state())));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByText("Generating the onboarding tour…")).toBeInTheDocument();
    expect(screen.queryByText(/did not finish/)).not.toBeInTheDocument();
  });

  it.each([
    ["no earlier tour", null],
    ["an earlier tour", tour()],
  ])("SPEC-07 AC-9: a generation that ends without a result says it did not finish (%s)", async (_name, kept) => {
    fakeClock();
    let current: OnboardingState = state({ state: "generating", tour: kept });
    const { api } = setup({ get: () => ok(current), routes: { [GENERATE]: () => ok(current, 202) } });
    await tick(0);
    expect(notes()).toHaveLength(0);
    current = state({ state: kept ? "ready" : "none", tour: kept });
    await tick(3000);
    const unfinished = note(/did not finish/);
    expect(status()).toHaveTextContent("did not finish");
    fireEvent.click(within(unfinished).getByRole("button", { name: "Retry" }));
    await tick(0);
    expect(api.of("POST")).toHaveLength(1);
  });
});

describe("Onboarding Tour page: notices (SPEC-07)", () => {
  const skeleton = (reason: OnboardingSkeletonReason) =>
    state({ tour: tour({ source: "skeleton", skeleton_reason: reason, model: null, cost_usd: null }) });
  const indexState = (sha: string) => ({
    status: "failed",
    filesIndexed: 0,
    filesSkipped: 0,
    lastIndexedSha: sha,
    updatedAt: `2026-12-22T10:00:00Z-${sha}`,
  });

  it.each([
    ["llm_failed", /model request failed/i],
    ["llm_timeout", /did not answer in time/i],
    ["llm_invalid_output", /could not be used/i],
  ] as const)("SPEC-07 AC-10: %s says why in plain words and offers Regenerate", async (reason, words) => {
    const { api } = setup({
      get: () => ok(skeleton(reason)),
      routes: { [GENERATE]: () => ok(state({ state: "generating" }), 202) },
    });
    await screen.findByText(/built without AI/);
    const n = note(/built without AI/);
    expect(n).toHaveTextContent(words);
    expect(n).not.toHaveTextContent(reason);
    fireEvent.click(within(n).getByRole("button", { name: "Regenerate" }));
    await screen.findByText("Generating the onboarding tour…");
    expect(api.of("POST", `${BASE}/generate`)).toHaveLength(1);
  });

  it("SPEC-07 AC-10: llm_not_configured points to Settings", async () => {
    setup({ get: () => ok(skeleton("llm_not_configured")) });
    await screen.findByText(/built without AI/);
    const n = note(/built without AI/);
    expect(n).toHaveTextContent(/API key/);
    expect(within(n).getByRole("link", { name: /Settings/ }).getAttribute("href")).toMatch(/^\/settings/);
    expect(within(n).queryByRole("button")).not.toBeInTheDocument();
  });

  it("SPEC-07 AC-10: no_supported_files offers no action", async () => {
    setup({ get: () => ok(skeleton("no_supported_files")) });
    await screen.findByText(/built without AI/);
    const n = note(/built without AI/);
    expect(n).toHaveTextContent(/TypeScript and JavaScript/);
    expect(within(n).queryByRole("button")).not.toBeInTheDocument();
    expect(within(n).queryByRole("link")).not.toBeInTheDocument();
  });

  it("SPEC-07 AC-10: index_unavailable offers Re-index, follows it and asks for Regenerate without doing it", async () => {
    fakeClock();
    let sha = "old";
    const { api } = setup({
      get: () => ok(skeleton("index_unavailable")),
      routes: {
        "GET /repos/r1/index-state": () => ok(indexState(sha)),
        "POST /repos/r1/resync": () => ok({ status: "queued" }, 202),
      },
    });
    await tick(0);
    expect(api.of("POST")).toHaveLength(0);
    fireEvent.click(within(note(/built without AI/)).getByRole("button", { name: "Re-index" }));
    await tick(0);
    expect(api.of("POST", "/repos/r1/resync")).toHaveLength(1);
    expect(note(/built without AI/)).toHaveTextContent("Re-indexing");

    sha = "new";
    await tick(3000);
    expect(note(/built without AI/)).toHaveTextContent(/press Regenerate/i);
    expect(api.of("POST", `${BASE}/generate`)).toHaveLength(0);
  });

  it("SPEC-07 AC-10: a re-index that does not show up within 130 s is reported as unconfirmed", async () => {
    fakeClock();
    setup({
      get: () => ok(skeleton("index_unavailable")),
      routes: {
        "GET /repos/r1/index-state": () => ok(indexState("old")),
        "POST /repos/r1/resync": () => ok({ status: "queued" }, 202),
      },
    });
    await tick(0);
    fireEvent.click(button("Re-index"));
    await tick(0);
    await tick(128_000);
    expect(note(/built without AI/)).toHaveTextContent("Re-indexing");
    await tick(3000);
    expect(note(/built without AI/)).toHaveTextContent("could not be confirmed");
  });

  it("SPEC-07 AC-10: 'Re-index' can be used again after the request failed", async () => {
    fakeClock();
    const { api } = setup({
      get: () => ok(skeleton("index_unavailable")),
      routes: {
        "GET /repos/r1/index-state": () => ok(indexState("old")),
        "POST /repos/r1/resync": () => fail(500, "internal_error"),
      },
    });
    await tick(0);
    fireEvent.click(button("Re-index"));
    await tick(0);
    expect(note(/built without AI/)).toHaveTextContent("could not be confirmed");
    expect(button("Re-index")).toBeEnabled();
    fireEvent.click(button("Re-index"));
    await tick(0);
    expect(api.of("POST", "/repos/r1/resync")).toHaveLength(2);
  });

  it("SPEC-07 AC-14: a failed regeneration keeps the tour, names its date and reason, and offers Retry", async () => {
    const kept = state({
      tour: tour({ generated_at: "2026-12-20T12:00:00Z" }),
      last_failure: { reason: "llm_timeout", failed_at: "2026-12-22T12:00:00Z" },
    });
    const { api } = setup({
      get: () => ok(kept),
      routes: { [GENERATE]: () => ok({ ...kept, state: "generating" }, 202) },
    });
    await screen.findByText(/Regeneration failed/);
    const n = note(/Regeneration failed/);
    expect(n).toHaveTextContent(/Regeneration failed, showing the tour from .*Dec 20, 2026/);
    expect(n).toHaveTextContent(/did not answer in time/);
    expect(sectionTitles()).toEqual(Object.values(TITLES));
    expect(screen.queryByText(/built without AI/)).not.toBeInTheDocument();
    fireEvent.click(within(n).getByRole("button", { name: "Retry" }));
    await screen.findByText("Generating the onboarding tour…");
    expect(api.of("POST")).toHaveLength(1);
  });

  it("SPEC-07 AC-16: an outdated tour says the repo changed and offers Regenerate", async () => {
    const { api } = setup({
      get: () => ok(state({ outdated: true })),
      routes: { [GENERATE]: () => ok(state({ state: "generating" }), 202) },
    });
    await screen.findByText("The repo changed since this tour");
    fireEvent.click(within(note(/repo changed/)).getByRole("button", { name: "Regenerate" }));
    await screen.findByText("Generating the onboarding tour…");
    expect(api.of("POST")).toHaveLength(1);
  });

  it("SPEC-07 AC-16: an outdated tour whose regeneration failed shows both notices", async () => {
    setup({
      get: () => ok(state({ outdated: true, last_failure: { reason: "llm_failed", failed_at: "2026-12-22T12:00:00Z" } })),
    });
    await screen.findByText("The repo changed since this tour");
    expect(note(/Regeneration failed/)).toBeDefined();
    expect(notes()).toHaveLength(2);
  });
});

describe("Onboarding Tour page: errors (SPEC-07)", () => {
  it("SPEC-07 AC-12: a failed load shows the API error and Retry, which loads the tour", async () => {
    let up = false;
    setup({ get: () => (up ? ok(state()) : fail(500, "internal_error", "database is down")) });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("database is down");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    up = true;
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: TITLES.architecture })).toBeInTheDocument();
  });

  it("SPEC-07 AC-12: repo_not_cloned on load says 'Repo not cloned yet' and Refresh repo re-loads", async () => {
    let cloned = false;
    const { api } = setup({
      get: () => (cloned ? ok(none()) : fail(409, "repo_not_cloned")),
      routes: {
        "POST /repos/r1/refresh": () => {
          cloned = true;
          return ok({});
        },
      },
    });
    expect(await screen.findByText("Repo not cloned yet")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(button("Refresh repo"));
    expect(await screen.findByRole("button", { name: "Generate onboarding tour" })).toBeInTheDocument();
    expect(api.of("POST", "/repos/r1/refresh")).toHaveLength(1);
  });

  it("SPEC-07 AC-12: a failed start shows the API error and Retry, which starts again", async () => {
    let attempts = 0;
    const { api } = setup({
      get: () => ok(none()),
      routes: {
        [GENERATE]: () =>
          ++attempts === 1
            ? fail(500, "internal_error", "queue is full")
            : ok(state({ state: "generating", tour: null }), 202),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Generate onboarding tour" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("queue is full");
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await screen.findByText("Generating the onboarding tour…");
    expect(api.of("POST")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("SPEC-07 AC-12: repo_not_cloned on start says 'Repo not cloned yet' and offers Refresh repo", async () => {
    const { api } = setup({
      get: () => ok(none()),
      routes: {
        [GENERATE]: () => fail(409, "repo_not_cloned"),
        "POST /repos/r1/refresh": () => ok({}),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Generate onboarding tour" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Repo not cloned yet");
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Refresh repo" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(api.of("POST", "/repos/r1/refresh")).toHaveLength(1);
  });
});

describe("Onboarding Tour page: share and announcements (SPEC-07)", () => {
  const URL_PATH = "/repos/r1/onboarding";

  it("SPEC-07 AC-15: 'Share link' copies a link to the current section and says who can open it", async () => {
    window.history.replaceState(null, "", URL_PATH);
    const copied: string[] = [];
    restoreClipboard = stubClipboard(async (text) => void copied.push(text));
    setup();
    const share = await screen.findByRole("button", { name: "Share link" });
    share.focus();
    fireEvent.click(share);
    await screen.findByText(/Only people who can reach this studio can open it/);
    expect(status()).toHaveTextContent("Only people who can reach this studio can open it");
    expect(share).toHaveFocus();
    expect(copied).toEqual([`${window.location.origin}${URL_PATH}#architecture`]);

    fireEvent.click(
      within(screen.getByRole("navigation", { name: "On this page" })).getByRole("button", { name: TITLES.first_tasks }),
    );
    await act(async () => void fireEvent.click(share));
    expect(copied[1]).toBe(`${window.location.origin}${URL_PATH}#first_tasks`);
  });

  it("SPEC-07 NFR-7: a denied clipboard shows an error instead of a confirmation", async () => {
    restoreClipboard = stubClipboard(() => Promise.reject(new Error("denied")));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Share link" }));
    await screen.findByText(/clipboard access was denied/i);
    expect(status()).toHaveTextContent(/clipboard access was denied/i);
    expect(screen.queryByText(/Link copied/)).not.toBeInTheDocument();
  });

  it("SPEC-07 NFR-4: the start and the result of a generation are announced without moving focus", async () => {
    fakeClock();
    let current: OnboardingState = state();
    setup({
      get: () => ok(current),
      routes: {
        [GENERATE]: () => {
          current = { ...current, state: "generating" };
          return ok(current, 202);
        },
      },
    });
    await tick(0);
    const share = button("Share link");
    share.focus();
    fireEvent.click(button("Regenerate"));
    await tick(0);
    expect(status()).toHaveTextContent("Generating the onboarding tour.");
    current = state({ last_failure: { reason: "llm_failed", failed_at: new Date().toISOString() } });
    await tick(3000);
    expect(status()).toHaveTextContent("Regeneration failed.");
    expect(share).toHaveFocus();
  });
});

describe("Onboarding Tour route (SPEC-07)", () => {
  it("SPEC-07 AC-1: changing the active repo shows the new repo's tour with fresh page state", async () => {
    const api = fakeApi({
      [`GET ${BASE}`]: () => ok(state()),
      "GET /repos/r2/onboarding": () =>
        ok(state({ repo_id: "r2", tour: tour({ index: { files_indexed: 7, files_total: 7, partial: false } }) })),
    });
    const client = newClient();
    const ui = () => (
      <Providers client={client}>
        <OnboardingTourPage />
      </Providers>
    );
    const view = render(ui());
    fireEvent.click(await screen.findByRole("button", { name: TITLES.critical_paths, expanded: true }));
    expect(screen.getByRole("button", { name: TITLES.critical_paths, expanded: false })).toBeInTheDocument();

    nav.repoId = "r2";
    view.rerender(ui());
    expect(await screen.findByText(/index of 7 files/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("repo-r2");
    expect(screen.getByRole("button", { name: TITLES.critical_paths, expanded: true })).toBeInTheDocument();
    expect(api.of("GET", "/repos/r2/onboarding")).toHaveLength(1);
    expect(api.of("POST")).toHaveLength(0);
  });
});

describe("Onboarding Tour page: refreshing a repo that is not cloned (SPEC-07)", () => {
  /** POST /refresh only queues the clone: reads keep failing until `finishClone`. */
  const queuedClone = () => {
    let cloned = false;
    const { api } = setup({
      get: () => (cloned ? ok(none()) : fail(409, "repo_not_cloned")),
      routes: { "POST /repos/r1/refresh": () => ok({}) },
    });
    return { api, reads: () => api.of("GET", BASE).length, finishClone: () => void (cloned = true) };
  };
  /** Advances in steps so that React can schedule the next timer between them. */
  const wait = async (seconds: number, step = 1) => {
    for (let passed = 0; passed < seconds; passed += step) await tick(step * 1000);
  };
  /** A live region with text that is also on screen, not only for screen readers. */
  const shownStatuses = () =>
    screen
      .queryAllByRole("status")
      .filter((el) => el.textContent!.trim() !== "" && !(el.style.position === "absolute" && el.style.width === "1px"));

  it("SPEC-07 AC-12: B-1: after 'Refresh repo' the page says it is waiting and shows the tour state once the clone is done", async () => {
    fakeClock();
    const { api, reads, finishClone } = queuedClone();
    await tick(0);
    fireEvent.click(button("Refresh repo"));
    await tick(0);
    const afterRefresh = reads();

    await wait(20);
    expect(reads()).toBeGreaterThan(afterRefresh);
    expect(shownStatuses()).not.toHaveLength(0);

    finishClone();
    await wait(30);
    expect(button("Generate onboarding tour")).toBeInTheDocument();
    expect(screen.queryByText("Repo not cloned yet")).not.toBeInTheDocument();
    expect(api.of("POST", "/repos/r1/refresh")).toHaveLength(1);
  });

  it("SPEC-07 AC-12: B-1: a clone that never finishes is given up on and 'Refresh repo' is offered again", async () => {
    fakeClock();
    const { api, reads } = queuedClone();
    await tick(0);
    fireEvent.click(button("Refresh repo"));
    await tick(0);
    const afterRefresh = reads();
    await wait(20);
    expect(reads()).toBeGreaterThan(afterRefresh);

    await wait(30 * 60, 5);
    const atLimit = reads();
    await wait(120, 5);
    expect(reads()).toBe(atLimit);
    expect(button("Refresh repo")).toBeEnabled();
    fireEvent.click(button("Refresh repo"));
    await tick(0);
    expect(api.of("POST", "/repos/r1/refresh")).toHaveLength(2);
  });
});

describe("Onboarding Tour page: the clone disappears while the page is open (SPEC-07)", () => {
  /** A repo whose working copy can be removed and, by a later clone, brought back. */
  const removableClone = (first: OnboardingState) => {
    let cloned = true;
    const { api } = setup({
      get: () => (cloned ? ok(first) : fail(409, "repo_not_cloned")),
      routes: {
        [GENERATE]: () => fail(409, "repo_not_cloned"),
        // Only queues the clone.
        "POST /repos/r1/refresh": () => ok({}),
      },
    });
    return {
      api,
      reads: () => api.of("GET", BASE).length,
      removeClone: () => void (cloned = false),
      finishClone: () => void (cloned = true),
    };
  };
  const wait = async (seconds: number) => {
    for (let passed = 0; passed < seconds; passed += 1) await tick(1000);
  };
  /** A live region with text that is also on screen, not only for screen readers. */
  const shownStatuses = () =>
    screen
      .queryAllByRole("status")
      .filter((el) => el.textContent!.trim() !== "" && !(el.style.position === "absolute" && el.style.width === "1px"));

  it.each([
    ["a tour is shown", state(), "Regenerate"],
    ["no tour yet", none(), "Generate onboarding tour"],
  ])(
    "SPEC-07 AC-12: B-9: 'Refresh repo' after a refused start waits for the clone although the page has cached data (%s)",
    async (_name, first, start) => {
      fakeClock();
      const { api, reads, removeClone, finishClone } = removableClone(first);
      await tick(0);
      removeClone();
      fireEvent.click(button(start));
      await tick(0);
      fireEvent.click(button("Refresh repo"));
      await tick(0);
      expect(api.of("POST", "/repos/r1/refresh")).toHaveLength(1);
      const afterRefresh = reads();

      await wait(20);
      expect(shownStatuses()).not.toHaveLength(0);
      expect(reads()).toBeGreaterThan(afterRefresh);

      finishClone();
      await wait(10);
      expect(shownStatuses()).toHaveLength(0);
      expect(screen.queryByText("Repo not cloned yet")).not.toBeInTheDocument();
      expect(button(start)).toBeEnabled();
      const afterClone = reads();
      await wait(30);
      expect(reads()).toBe(afterClone);
    },
  );

  it.each([
    ["no earlier tour", null],
    ["an earlier tour", tour()],
  ])(
    "SPEC-07 AC-12: B-9b: a running generation whose reads answer repo_not_cloned stops being followed and offers 'Refresh repo' (%s)",
    async (_name, kept) => {
      fakeClock();
      const { reads, removeClone } = removableClone(state({ state: "generating", tour: kept }));
      await tick(0);
      expect(screen.getByText("Generating the onboarding tour…")).toBeInTheDocument();

      removeClone();
      await wait(10);
      expect(screen.getByText("Repo not cloned yet")).toBeInTheDocument();
      expect(button("Refresh repo")).toBeEnabled();
      expect(screen.queryByText("Generating the onboarding tour…")).not.toBeInTheDocument();
      const stopped = reads();
      await wait(30);
      expect(reads()).toBe(stopped);
    },
  );
});

describe("Onboarding Tour page: keyboard order (SPEC-07)", () => {
  it("SPEC-07 NFR-2: V-3: controls are tabbed in reading order, with no positive tabindex", async () => {
    const file = (path: string) => ({ path, command: null, text: "why" });
    const full = tour(
      {},
      {
        architecture: { links: [{ label: "app", path: "src/app.ts" }] },
        critical_paths: { items: [file("src/core.ts")] },
        run_locally: { items: [{ path: null, command: "pnpm install", text: "" }] },
        reading_path: { items: [file("src/main.ts")] },
        first_tasks: { items: [file("src/todo.ts")] },
      },
    );
    const { container } = setup({ get: () => ok(state({ tour: full })) });
    await screen.findByRole("heading", { name: TITLES.architecture });

    // Without positive tabindex, the tab order is the DOM order of the focusable controls.
    expect(Array.from(container.querySelectorAll<HTMLElement>("[tabindex]")).filter((el) => el.tabIndex > 0)).toEqual([]);
    const tabOrder = Array.from(
      container.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]"),
    )
      .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[hidden]"))
      .map((el) => el.getAttribute("aria-label") ?? el.textContent!.trim());
    expect(tabOrder).toEqual([
      "Regenerate",
      "Share link",
      ...Object.values(TITLES),
      TITLES.architecture,
      "src/app.ts",
      TITLES.critical_paths,
      "Open src/core.ts on GitHub",
      TITLES.run_locally,
      "Copy pnpm install",
      TITLES.reading_path,
      "src/main.ts",
      TITLES.first_tasks,
      "src/todo.ts",
    ]);
  });
});
