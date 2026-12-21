import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Sidebar } from "../../../vendor/ui/shell/Sidebar";
import shell from "../../../../messages/en/shell.json";
import { useShellContext } from "./useShellContext";

const nav = vi.hoisted(() => ({ pathname: "/", push: vi.fn(), setRepoId: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push }),
}));
vi.mock("@/lib/repo-context", () => {
  const repos = ["r1", "r2"].map((id) => ({ id, full_name: `acme/${id}`, default_branch: "main" }));
  return {
    useActiveRepo: () => ({ repoId: "r1", repos, activeRepo: repos[0], setRepoId: nav.setRepoId }),
  };
});
vi.mock("@/lib/hooks", () => ({
  usePulls: () => ({ data: [] }),
  useDeleteRepo: () => ({ mutate: vi.fn() }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={{ shell }}>
    {children}
  </NextIntlClientProvider>
);
const shellContext = () => renderHook(() => useShellContext({ onOpenCommandPalette: () => {} }), { wrapper });

beforeEach(() => {
  nav.push.mockReset();
  nav.setRepoId.mockReset();
});

afterEach(cleanup);

describe("useShellContext: the onboarding screens (SPEC-07)", () => {
  it("SPEC-07 AC-1: the Workspace group of the sidebar links to the active repo's tour", () => {
    nav.pathname = "/repos/r1/pulls";
    render(<Sidebar ctx={shellContext().result.current} />);
    const link = screen.getByRole("link", { name: /Onboarding Tour/ });
    expect(link).toHaveAttribute("href", "/repos/r1/onboarding");
    expect(screen.getByText("WORKSPACE").parentElement).toContainElement(link);
  });

  it("SPEC-07 AC-1: switching the active repo on the tour page opens the new repo's tour", () => {
    nav.pathname = "/repos/r1/onboarding";
    const { result } = shellContext();
    act(() => result.current.onSelectRepo!("r2"));
    expect(nav.setRepoId).toHaveBeenCalledWith("r2");
    expect(nav.push).toHaveBeenCalledWith("/repos/r2/onboarding");
  });

  it.each(["/repos/r1/pulls/7", "/repos/r1/context", "/onboarding", "/agents"])(
    "SPEC-07 NFR-8: switching the repo from %s still goes to the pull request list",
    (pathname) => {
      nav.pathname = pathname;
      const { result } = shellContext();
      act(() => result.current.onSelectRepo!("r2"));
      expect(nav.push).toHaveBeenCalledWith("/repos/r2/pulls");
    },
  );

  it("SPEC-07 NFR-8: no sidebar item is active on the Add repository screen", () => {
    nav.pathname = "/onboarding";
    expect(shellContext().result.current.activeKey).toBe("");
  });
});
