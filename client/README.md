# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add the Skills, Memory, Eval, Blast/Brief, multi-agent, CI, and
dashboard screens.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config)"]
  CONV["/repos/:repoId/conventions<br/>conventions → skill"]
  TOUR["/repos/:repoId/onboarding<br/>Onboarding Tour"]
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /reviews · /pulls/:id/comments<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss)"| API
  AGENTS -->|"/agents · /agents/:id"| API
  CONV -->|"/repos/:id/conventions(/extract) · PATCH·DELETE /conventions/:id · POST /skills"| API
  SETTINGS -->|"/settings · /providers"| API
  TOUR -->|"GET /repos/:id/onboarding · POST .../onboarding/generate<br/>POST /repos/:id/resync · /refresh"| API
```

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, each with its own `*.test.tsx`.

## Onboarding Tour

Sidebar → Workspace → **Onboarding Tour** (`/repos/:repoId/onboarding`): a generated guide to
the active repo in five sections (architecture, critical paths, run locally, reading path,
first tasks). It is not `/onboarding`, the add-repository screen. How a tour is produced:
[server README](../server/README.md#onboarding-tour-m5). Requirements:
[SPEC-07](specs/M5-onboarding-generator.md).

- **Generate / Regenerate** run in the background; the page polls until the result arrives.
  Opening the page never starts a generation.
- **Read and act:** "On this page" jumps between collapsible sections, files open on GitHub at
  the tour's commit, commands have a copy button, and **Share link** copies a `#<section>` URL
  that works for people who can reach this studio.
- **Notices** say when the tour was built without AI (with the reason and next step), a
  regeneration failed or did not finish, or the repo changed since the tour.
- **Repo not cloned yet** offers **Refresh repo** and then waits for the clone.
- Switching repo in the sidebar stays on the tour page.

Code: `src/app/repos/[repoId]/onboarding/`; data hooks: `src/lib/hooks/onboarding.ts`.

At 640 px wide and below, the app sidebar stacks above the page (all pages).

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
