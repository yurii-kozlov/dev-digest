/* Test helpers for the Onboarding Tour (SPEC-07): tour fixtures and the view running
   its real hooks and QueryClient against the fetch stub of ./project-context. */
import React from "react";
import { render, type RenderResult } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type {
  OnboardingSection,
  OnboardingSectionKind,
  OnboardingState,
  OnboardingTour,
} from "@devdigest/shared";
import onboarding from "../../messages/en/onboarding.json";
import { OnboardingTourView } from "../app/repos/[repoId]/onboarding/_components/OnboardingTourView/OnboardingTourView";
import { fakeApi, newClient, ok, type Handler } from "./project-context";

export const BASE = "/repos/r1/onboarding";
export const GENERATE = `POST ${BASE}/generate`;

export const TITLES: Record<OnboardingSectionKind, string> = {
  architecture: "Architecture overview",
  critical_paths: "Critical paths",
  run_locally: "How to run locally",
  reading_path: "Guided reading path",
  first_tasks: "First tasks",
};
const KINDS = Object.keys(TITLES) as OnboardingSectionKind[];

export function section(kind: OnboardingSectionKind, over: Partial<OnboardingSection> = {}): OnboardingSection {
  return {
    kind,
    title: TITLES[kind],
    body: `Body of ${kind}.`,
    diagram: null,
    links: [],
    items: [],
    unavailable_reason: null,
    omitted_count: 0,
    ...over,
  };
}

export function tour(
  over: Partial<OnboardingTour> = {},
  sections: Partial<Record<OnboardingSectionKind, Partial<OnboardingSection>>> = {},
): OnboardingTour {
  return {
    source: "ai",
    skeleton_reason: null,
    generated_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    commit_sha: "abc123def",
    index: { files_indexed: 320, files_total: 320, partial: false },
    model: "test-model-1",
    cost_usd: 0.014,
    sections: KINDS.map((k) => section(k, sections[k])),
    ...over,
  };
}

export function state(over: Partial<OnboardingState> = {}): OnboardingState {
  return { repo_id: "r1", state: "ready", tour: tour(), outdated: false, last_failure: null, ...over };
}

export const none = () => state({ state: "none", tour: null });

export function Providers({ client, children }: { client: QueryClient; children: React.ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ onboarding }} timeZone="UTC">
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

export function renderWithProviders(ui: React.ReactElement, client: QueryClient = newClient()): RenderResult {
  return render(ui, { wrapper: ({ children }) => <Providers client={client}>{children}</Providers> });
}

export function setup({
  get = () => ok(state()),
  routes = {},
  client = newClient(),
}: { get?: Handler; routes?: Record<string, Handler>; client?: QueryClient } = {}): RenderResult & { api: ReturnType<typeof fakeApi>; client: QueryClient } {
  const api = fakeApi({ [`GET ${BASE}`]: get, ...routes });
  const view = renderWithProviders(
    <OnboardingTourView repoId="r1" repoName="api" repoFullName="acme/api" />,
    client,
  );
  return { api, client, ...view };
}

/** Replaces `navigator.clipboard`; returns a function that restores it. */
export function stubClipboard(writeText: (text: string) => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  return () => {
    if (original) Object.defineProperty(navigator, "clipboard", original);
    else delete (navigator as { clipboard?: unknown }).clipboard;
  };
}
