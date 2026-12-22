/* Test helper: the page view running against a stubbed API. */
import { screen, type RenderResult } from "@testing-library/react";
import { content, doc, docList, fakeApi, ok, renderApp, type Handler } from "./project-context";
import type { ProjectDoc } from "@devdigest/shared";
import type { QueryClient } from "@tanstack/react-query";
import { ProjectContextView } from "../app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView";

export const DOCS: ProjectDoc[] = [
  doc(".devdigest/specs/api.md", { tokens: 120, used_by_agents: 3, coverage: 78, type: "specs" }),
  doc("docs/guide.md", { type: "docs", origin: "studio" }),
  doc("insights/INSIGHTS.md", { type: "insights", origin: "studio", upstream_changed: true }),
];

export const BASE = "/repos/r1/context-docs";

export function setup({
  list = () => ok(docList(DOCS)),
  text = (path: string) => `# Title of ${path}`,
  routes = {},
  client,
}: {
  list?: Handler;
  text?: (path: string) => string;
  routes?: Record<string, Handler>;
  client?: QueryClient;
} = {}): RenderResult & { api: ReturnType<typeof fakeApi> } {
  const api = fakeApi({
    [`GET ${BASE}`]: list,
    [`GET ${BASE}/content`]: (c) => {
      const path = new URL(c.url, "http://x").searchParams.get("path")!;
      const found = DOCS.find((d) => d.path === path) ?? doc(path);
      return ok(content(found, text(path)));
    },
    ...routes,
  });
  const view = renderApp(<ProjectContextView repoId="r1" repoName="api" />, client);
  return { api, ...view };
}

export const row = (path: string) => screen.findByRole("button", { name: new RegExp(path.replace(/[.]/g, "\\.")) });
export const announced = () => screen.getAllByRole("status").map((el) => el.textContent).join(" ");
