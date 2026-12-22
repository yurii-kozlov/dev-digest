import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { fakeApi, ok, providers } from "../test/project-context";
import HomePage from "./page";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("Home page without repositories", () => {
  it("SPEC-07 NFR-8: V-4: shows 'No repositories yet' and still offers adding a repository (EC-10)", async () => {
    fakeApi({ "GET /repos": () => ok([]) });
    render(<HomePage />, { wrapper: providers() });

    expect(await screen.findByText("No repositories yet")).toBeInTheDocument();
    expect(
      screen.getByText("Add a repository to start reviewing pull requests. Set your API keys once in Settings → API Keys."),
    ).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));
    expect(router.push).toHaveBeenCalledWith("/onboarding");
  });
});
