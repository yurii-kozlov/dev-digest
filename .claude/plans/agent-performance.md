# Development Plan: Agent Performance dashboard with shared periods and cost origin
**Packages:** reviewer-core, server, client, e2e · **Requirements:** SPEC-12, SPEC-13, SPEC-10, SPEC-14, SPEC-11 (all approved) · **Mode:** multi-agent, run with `--tests` · **Confidence:** high

## Goal & scope
- Goal: a global `/agent-performance` page compares all agents for 1 day, 30 days or a custom range. Its figures match each agent's Stats tab, and every cost says whether it is estimated, billed, mixed or of unknown origin. The Stats tab gets the same period picker.
- In scope: cost origin from the engine to the DB; one new migration; shared period rules; `GET /agents/performance`; the picker, the page, the sidebar item and one e2e flow.
- Out of scope: every Non-goal of the five specs; other Global sidebar items; accept-rate trend arrows; a "disabled" badge in the table (not in the contract); a change to the OpenRouter `usage` option; `client/src/components/diff-viewer/helpers.ts` and `.history/` (unrelated working-tree changes, do not touch or commit with this work); any file under `specs/`.

## Requirements review
IDs below are written `SPEC-n/AC-m`. The full mapping is in "AC coverage".
- R1 Cost origin from the engine — `reviewer-core/specs/M8-agent-performance.md` (12/AC-1 to AC-5) · clear
- R2 Same period rules for both endpoints — `server/specs/M8-stats-period.md` (13/AC-1 to AC-8) · clear
- R3 Aggregate API and stored origin — `server/specs/M8-agent-performance.md` (10/AC-1, AC-6 to AC-17) · clarified by the user: run counts per origin; `AgentPerfRow.trend` removed (`AgentStats.trend` stays)
- R4 Period picker, address, Stats tab — `client/specs/M8-stats-period.md` (14/AC-1 to AC-12) · clear
- R5 Dashboard page — `client/specs/M8-agent-performance.md` (11/AC-1, AC-4, AC-5, AC-8 to AC-19) · clarified by the user: all six data columns sort, missing values last

Assumptions told to the user, no objection:
- A1 In the address only `days=1`, `days=30` or a valid `from`+`to` pair is valid; anything else present (e.g. `days=7`) → 30 days with the notice. The API still accepts 1–365.
- A3 Rolling periods show local dates; custom ranges show UTC days with "UTC".
- A4 The Stats tab keeps its green/red average-cost delta; the neutral colour is only for Total cost on the page.

Planner's own choices, **not** user decisions:
- A2 The "no run ever" empty state says that none of the **current** agents has run yet. The API does not report deleted agents' runs outside the period, so a broader claim could be false.
- A5 The most-active tile takes "small sample" from that agent's row; the summary has no decision counts for it.
- A6 The sidebar item has no `g` shortcut. It appears in the command palette automatically.
- A7 "Latest run" in the most-active tie (10/AC-10) means the same as in 10/AC-13: the agent's latest run ever, i.e. the visible Last run. If still equal: by name, then id.
- A8 First click on a text column sorts ascending, on any other column descending.
- Conflicts found: none that block.

## Recommendations
Planner's own choices except where marked:
- REC1 Same aggregate queries and rules for both endpoints — `server/src/modules/agent-stats/repository.ts` (`load` is fixed to one agent) — a small refactor of `load` — adopted as D1
- REC2 Two indexes in the same migration — `server/src/db/schema/runs.ts:34`, `reviews.ts:27` — slightly slower writes — adopted as D2 (told to the user, no objection)
- REC3 Exclusive end of the period — `repository.ts` uses `lte` — the client must not print the end instant as a day — adopted as D3
- REC4 Shared formatters, picker and cost label — `StatsTab/helpers.ts` — some files move — adopted as D6
- REC5 `Donut` option without a legend — `client/src/vendor/ui/charts/Donut.tsx` — one optional prop — adopted as D8

## Context used
- `server/CLAUDE.md` — new migration only through `pnpm db:generate`; migrations are not applied on boot; `pnpm lint:arch` must pass.
- `server/INSIGHTS.md` — `domain.ts` may not import `ports.ts`: declare raw read models in the domain. A run is `done` before its trace is saved, so use `waitForPrRuns`. `*.it` tests need `TESTCONTAINERS_RYUK_DISABLED=true` on this machine.
- `client/INSIGHTS.md` — TanStack Query keeps `data` after a failed refetch, so check the error first. Import `@devdigest/shared` with `import type` only. Import `@devdigest/ui` from Client Components only. `user-event` is not installed: use `fireEvent`. Mock `next/link` in jsdom.
- `e2e/INSIGHTS.md` — `scripts/e2e.sh` kills whatever listens on its ports: check them first.
- root `INSIGHTS.md` — late tests hid defects on M5, hence `--tests`.

## Code map
**reviewer-core**
- `reviewer-core/src/llm/openrouter.ts:64-145` — `completeStructured`: request loop, `costFromApi`, success and error results
- `reviewer-core/src/review/run.ts:108-128` — `ReviewOutcome`; `:173-205` — per-chunk cost sum; `:244-249` — returned object
- `reviewer-core/src/index.ts:53` — public type exports
- `reviewer-core/test/openrouter-structured.test.ts:1-75` — mocked SDK, `reply()` with `usage.cost`; `reviewer-core/test/run.test.ts:135-172` — cost tests with stub providers

**server**
- `server/src/vendor/shared/adapters.ts:79-87` — `StructuredResult`
- `server/src/vendor/shared/contracts/observability.ts:92-168` — `StatPoint`, `AgentStats`
- `server/src/vendor/shared/contracts/productionize.ts:134-186` — `AgentPerfRow`, `PerfCostSegment`, `AgentPerf`
- `server/src/db/schema/runs.ts:8-34`, `server/src/db/schema/reviews.ts:10-27` — tables and their only extra indexes; `agent_id` becomes null when an agent is deleted (`runs.ts:13`)
- `server/src/modules/reviews/run-executor.ts:291`, `:345-356` — outcome destructured, `completeAgentRun` for a done run
- `server/src/modules/reviews/repository.ts:146-166`, `server/src/modules/reviews/repository/run.repo.ts:142-178` — `completeAgentRun` signature and update
- `server/src/modules/agent-stats/` — `domain.ts` (`StatsRange`, `AgentStatsRaw`, `statsWindow`, `zeroFill`, `ratio`, `buildAgentStats`), `ports.ts`, `repository.ts` (eight parallel queries), `service.ts`, `routes.ts`, `constants.ts`, `index.ts`
- `server/src/modules/agents/repository.ts:67` — `list(workspaceId)`
- `server/src/app.ts:130-189` — error envelope; logs unexpected errors and returns 500 `internal_error`
- `server/src/platform/errors.ts` — `ValidationError` (422 `validation_error`)
- `server/test/agent-stats.it.test.ts:18-150` — seeding helper `run()`; `server/test/agent-stats-domain.test.ts:16-28` — `emptyRaw`; `server/test/reviews.it.test.ts:236-262` — cost persistence test

**client** (`StatsTab/` = `client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/`)
- `StatsTab/StatsTab.tsx`, `helpers.ts`, `constants.ts`, `styles.ts`, `_components/KpiTile/`, `StatsTab.test.tsx:17-60` (typed `AgentStats` fixture)
- `client/src/app/agents/[id]/page.tsx:27-32` — `setTab` keeps other parameters; `:89` — the agent list drops them
- `client/src/lib/hooks/agents.ts:93-101` — `useAgentStats`
- `client/src/lib/format-cost.ts` — `formatCostUsd`; `client/src/lib/relative-time.ts` — `relativeTime`
- `client/src/lib/providers.tsx:26-45` — query defaults: retry 1, stale time 30 s
- `client/src/vendor/ui/nav.ts:24-43` — `NAV`; `client/src/vendor/ui/shell/Sidebar.tsx:46-73` — renders groups
- `client/src/components/app-shell/helpers.ts:42` — active key rule already exists; `client/messages/en/shell.json:27` — label already exists
- `client/src/vendor/ui/charts/Sparkline.tsx:18` — divides by `data.length - 1`, so one point gives `NaN`
- `client/src/vendor/ui/primitives/{EmptyState,ErrorState,Skeleton}.tsx`, `client/src/vendor/ui/kit/TextInput.tsx` — accepts `type` and aria attributes
- `client/src/components/page-shell/PageShell.tsx` — `PageContainer`
- `client/messages/en/agents.json:110-151` — `stats` texts; `client/messages/en/agentPerformance.json` — unused, to be rewritten

**e2e**
- `e2e/specs/14-pr-brief.flow.json` — flow format; role clicks use `["find","role","link","click","--name","…"]`
- `server/src/db/seed.ts:240-263` — the one seeded run (General Reviewer, no cost)

## Decisions
- D1 Extend the `agent-stats` module. One store method loads run groups (agent, provider, model, stored origin), previous-period groups, finding groups and daily counts, with an optional agent filter. One pure function computes runs, costs, duration, decisions and rates for both endpoints. This is what guarantees 10/AC-6.
- D2 One migration: nullable `agent_runs.cost_origin` (`billed` | `estimated`) plus indexes `agent_runs (workspace_id, ran_at)` and `reviews (run_id)`. No backfill.
- D3 Every period is half-open: `from ≤ ran_at < to`. A custom `to` is the earlier of the next UTC midnight and the time of the request.
- D4 The origin of a costed run without a stored value is derived in the domain: `openai`/`anthropic` → estimated, otherwise unknown.
- D5 Summary, rows, both breakdowns and the split all come from the same run groups of one query, so they cannot disagree. A run group whose agent is not in the agent list counts as deleted.
- D6 Shared client code: formatters and period rules in `src/lib/`, components in `src/components/`; shared texts in a new `agentFigures` namespace.
- D7 Figure hooks use `staleTime: 0`, and screens show placeholders while `isFetching`. Cached figures are never shown as current, also during Retry.
- D8 `Donut` gets `legend?: boolean` (default `true`); the page draws its own list.

## Constraints (must not violate)
- C1 Dependencies point inward; Drizzle only in repositories; use cases get ports through the constructor; never grow the `lint:arch` baseline — `server/CLAUDE.md`, skill `onion-architecture`
- C2 Never edit existing migrations or `meta/` by hand; `db:generate` creates the new one — root `CLAUDE.md`
- C3 Edit shared contracts only in `server/src/vendor/shared`, then run `./scripts/sync-shared.sh` in the same step — root `CLAUDE.md`
- C4 reviewer-core stays pure and makes no extra requests — `reviewer-core/CLAUDE.md`, 12/NFR-1
- C5 Period parameters are validated by the zod `querystring` schema; every query is scoped by `workspaceId` — skill `security`, 10/NFR-3
- C6 Components never call `fetch`; each feature component has its own folder and test; UI text in `messages/` — `client/CLAUDE.md`
- C7 Both read endpoints make no model, GitHub or write calls — 10/NFR-2, 13/NFR-3
- C8 Agent and model names are rendered as plain React text — 11/NFR-4

## Steps

### S1 — Engine reports the cost origin · package: reviewer-core, shared contract · depends on: — · owner: implementer · parallel with: —
- Covers: R1 (12/AC-1 to AC-5, NFR-1, NFR-2)
- Files: `server/src/vendor/shared/adapters.ts` (edit) + sync; `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/src/review/run.ts` (edit)
- Skills: onion-architecture → pure core, no I/O; zod/typescript-expert → derive the union type once
- Do:
  - Add `CostOrigin`; add optional `costOrigin?: CostOrigin | null` to `StructuredResult`.
  - In the provider, accept a reported cost only if it is a finite number ≥ 0. Count the requests that reported one: all → `billed`; otherwise a known cost → `estimated`; unknown cost → `null`. Amount logic stays as it is for valid costs.
  - Add `costOrigin: CostOrigin | null` to `ReviewOutcome`: `null` if the cost is unknown, `billed` if every call is billed, else `estimated`. A result with a cost but no origin counts as `estimated`.
  - Leave the OpenAI and Anthropic adapters unchanged.
- Tests: `reviewer-core/test/openrouter-structured.test.ts` — billed; $0 billed; price table only; cost on 1 of 2 requests; -1, NaN, text. `reviewer-core/test/run.test.ts` — 2 billed calls; mixed calls; no origin; unknown cost → `null`; request count unchanged.
- Done when: the tests cover each AC, existing cost tests pass unchanged, and `./scripts/sync-shared.sh --check` passes.

### S2 — Store the origin · package: server · depends on: S1 · owner: implementer · parallel with: —
- Covers: R3 (10/AC-15)
- Files: `server/src/db/schema/runs.ts`, `server/src/db/schema/reviews.ts` (edit); `server/src/db/migrations/0015_*.sql` + `meta/` (generated); `server/src/modules/reviews/repository.ts`, `server/src/modules/reviews/repository/run.repo.ts`, `server/src/modules/reviews/run-executor.ts` (edit)
- Skills: drizzle-orm-patterns, postgresql-table-design → nullable text enum, indexes per D2; onion-architecture → only the repository writes
- Do: add the column and indexes; `pnpm db:generate`; pass `costOrigin` from the outcome through `completeAgentRun`. Store it only together with a cost; failed and cancelled runs keep `null`.
- Tests: `server/test/reviews.it.test.ts` — a provider with `billed` stores `billed`; the default mock without an origin stores `estimated`; a run without a cost stores `null`.
- Done when: exactly one new migration exists with one column and two indexes, no existing migration changed, and a finished run has the reported origin.

### S3 — Shared period rules, applied to Stats · package: server, shared contract · depends on: S2 · owner: implementer · parallel with: —
- Covers: R2 (13/AC-1 to AC-3, AC-5 to AC-8, NFR-1, NFR-4)
- Files: `server/src/vendor/shared/contracts/observability.ts` (edit) + sync; `server/src/modules/agent-stats/{domain,service,routes,repository,constants}.ts` (edit); `StatsTab/StatsTab.test.tsx` (fixture only, so it compiles)
- Skills: zod → structural rules at the edge; fastify-best-practices → `querystring` schema; security → no unvalidated dates reach SQL; onion-architecture → pass `now` in, no clock in the domain
- Do:
  - Contract: `StatsPeriod`; `AgentStats.period`.
  - Route: export one `StatsPeriodQuery` schema that becomes `{ kind: 'rolling', days }` or `{ kind: 'custom', from, to }`. It rejects days outside 1–365, a lone `from`/`to`, `days` with a range, malformed or non-existent dates, `from` after `to`, and more than 365 days. No parameters → 30 days.
  - Domain: `resolvePeriod(now, request)` returns the window for both kinds (D3). `from` after today (UTC) → `ValidationError`. The previous period has the same length directly before. Day and week labels end at the last instant inside the period; guard the case `to` = `from` at exactly midnight. `window_days` = number of day labels for a custom range.
  - Keep `statsWindow(now, days)` working for rolling windows. Resolve the period before the agent lookup. `recent_runs` stays independent of the period.
- Tests: `server/test/agent-stats-domain.test.ts` — window math, ranges ending today, one-day range, midnight. `server/test/agent-stats.it.test.ts` — days=1 leaves out a 25-hour-old run; both day boundaries; exact bounds; previous figures; a day without runs; six weeks for an old range; one 422 case per rule; 404 for another workspace's agent; existing tests unchanged.
- Done when: `GET /agents/:id/stats` accepts every valid period, returns 422 `validation_error` for every invalid one, and its old requests give the same values.

### S4 — Shared aggregates and cost split on Stats · package: server, shared contract · depends on: S3 · owner: implementer · parallel with: —
- Covers: R3 (10/AC-6, AC-12, AC-14, NFR-4, NFR-5)
- Files: `server/src/vendor/shared/contracts/observability.ts` (edit) + sync; `server/src/modules/agent-stats/{domain,ports,repository}.ts` (edit); `server/test/agent-stats-domain.test.ts` and `StatsTab/StatsTab.test.tsx` (fixture shape only)
- Skills: onion-architecture → raw read models in `domain.ts`; drizzle-orm-patterns → a fixed number of aggregate queries, never one per agent
- Do:
  - Contract: `CostSplit` with the eight fields of SPEC-10; `AgentStats.cost_split`.
  - Store: add `loadAggregates(workspaceId, range, agentId?)` as in D1. Durations are loaded as sum and count so groups can be combined. `load` keeps only the queries that are specific to the Stats tab.
  - Domain: `costOriginOf(stored, provider)` (D4), `costSplit(groups)`, `agentFigures(...)`. `buildAgentStats` uses them. No data → `null`, never 0.
- Tests: `agent-stats-domain.test.ts` — origin table, a billed $0 run, counts add up. `agent-stats.it.test.ts` — one run per origin; old runs without an origin, one per provider.
- Done when: the split's runs and amounts add up as in 10/NFR-5, and all earlier Stats assertions still pass.

### S5 — `GET /agents/performance` · package: server, shared contract · depends on: S4 · owner: implementer · parallel with: —
- Covers: R3 (10/AC-1, AC-6 to AC-14, AC-16, AC-17, NFR-1 to NFR-6), R2 (13/AC-4)
- Files: `server/src/vendor/shared/contracts/productionize.ts` (edit) + sync; `server/src/modules/agent-stats/{domain,ports,repository,service,routes}.ts` (edit)
- Skills: as S3 and S4
- Do:
  - Contract: change `AgentPerfRow`, `PerfCostSegment` and `AgentPerf` exactly as in SPEC-10; remove `AgentPerfRow.trend`. Update the stale comments.
  - Ports: `AgentLookup` gains `list(workspaceId)` (already satisfied by `agentsRepo`). The store gains the latest run start per agent, regardless of the period.
  - Domain `buildAgentPerf`: one row per agent; one row for deleted agents only if they have runs in the period; pooled accept rate; previous total cost; daily counts; most active among existing agents (A7).
  - Breakdowns: only groups with a costed run, largest first. Agent key = id. Model key and label = `provider/model`, or only the model if the provider is missing; no model → `null` for both.
  - Route: static `/agents/performance` with the S3 schema.
- Tests: `server/test/agent-performance-domain.test.ts` (new) — tie, deleted agents, null figures, breakdown sums. `server/test/agent-performance.it.test.ts` (new) — row equality with `/agents/:id/stats` for rolling and custom periods with failed, cancelled, running and uncosted runs; 9/10 + 0/1 = 9/11; changed model; no model; deleted agent; deleted run; last run 45 days ago; daily sums; previous cost; two workspaces; the 422 cases; no provider calls and unchanged row counts; failing store → 500 and one log entry (spy on the repository method); p95 ≤ 300 ms with the data sets of 10/NFR-1 and 13/NFR-2.
- Done when: the endpoint returns the contract for every case above, and `pnpm lint:arch` passes without a baseline change.

### S6 — Shared client logic · package: client · depends on: S5 · owner: implementer · parallel with: —
- Covers: R4 (14/AC-3 to AC-7), R5 (11/AC-11, NFR-5)
- Files: `client/src/lib/stats-period.ts`, `client/src/lib/cost-origin.ts`, `client/src/lib/format-stats.ts` (new); `StatsTab/helpers.ts`, `StatsTab/StatsTab.tsx` (imports); `client/src/lib/hooks/agents.ts` (edit)
- Skills: frontend-ui-architecture → pure rules without React, move instead of copy; react-best-practices → named query hooks only
- Do:
  - `stats-period.ts`: `StatsPeriodChoice`; parse from the address (A1, reports "invalid"); build the query string; `validateCustomRange(from, to, today)` returns a problem code and the date it belongs to; format the dates (A3). For a custom range use the chosen days, not `period.to` (D3).
  - `cost-origin.ts`: `costLabel(split)` from run counts → estimated, billed, unknown, mixed, or `null` without costed runs.
  - Move `formatDurationSeconds` and `toPercent` to `format-stats.ts`; update every importer.
  - `useAgentStats(id, period)` with 30 days as default; new `useAgentPerformance(period)`; keys contain the period; D7.
- Tests: `client/src/lib/stats-period.test.ts`, `cost-origin.test.ts`, `format-stats.test.ts` (new) — every validation rule, address round trip, `days=7`, UTC versus local day, every label including billed $0.
- Done when: the rules above are pure, tested functions, and existing Stats tab tests pass.

### S7 — Shared picker, cost label and tile · package: client · depends on: S6 · owner: implementer · parallel with: —
- Covers: R4 (14/AC-1 to AC-7, NFR-1, NFR-4, NFR-5), R5 (11/AC-11, NFR-3)
- Files: `client/src/components/stats-period-picker/{StatsPeriodPicker.tsx,useStatsPeriod.ts,styles.ts,index.ts}`, `client/src/components/cost-origin-label/{CostOriginLabel.tsx,index.ts}` (new); `client/src/components/kpi-tile/` (moved from `StatsTab/_components/KpiTile/`); `client/messages/en/agentFigures.json` (new); `client/src/vendor/ui/charts/{Donut,Sparkline}.tsx` (edit)
- Skills: frontend-ui-architecture → promote on the second consumer, folder with a single-entry index; react-best-practices → no derived state in effects
- Do:
  - Picker: "1 day", "30 days", "Custom" with an exposed selected state. Custom shows labelled start and end dates (UTC) and Apply; nothing is requested before a valid Apply. A problem is tied to its date (`aria-describedby`, `aria-invalid`) and announced.
  - `useStatsPeriod`: reads the address, writes with `router.replace`, keeps other parameters, exposes the "invalid link" flag.
  - Label: text plus an explanation reachable by keyboard, with the wording of 11/AC-11; nothing for `null`.
  - `Donut`: D8. `Sparkline`: render nothing for fewer than two points.
  - Use `--text-secondary` for small text: `--text-muted` is too weak for 4.5:1 (check in both themes). Targets ≥ 24 px; the picker wraps at 320 px.
- Tests: `StatsPeriodPicker.test.tsx`, `CostOriginLabel.test.tsx`, `client/src/vendor/ui/charts/Sparkline.test.tsx` (new) — choices, each error, keyboard, roles and names, one label case each, no `NaN` path for one point.
- Done when: both components work from props and the address alone and no invalid range leaves the picker.

### S8 — Period and cost label on the Stats tab · package: client · depends on: S7 · owner: implementer · parallel with: —
- Covers: R4 (14/AC-2, AC-3, AC-5 to AC-11, NFR-1 to NFR-3)
- Files: `StatsTab/{StatsTab.tsx,constants.ts,styles.ts}`, `client/src/app/agents/[id]/page.tsx`, `client/messages/en/agents.json` (edit)
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Do:
  - Show the picker and the period dates above the content in every state: loading, error, empty, figures. Show the notice for an invalid link.
  - Show the error first, then placeholders while fetching (D7), then content.
  - Put the cost label beside the average cost. For a custom range, call the comparison "the previous period of the same length".
  - State that Run history lists the latest runs of any period and that findings by severity cover six weeks.
  - The agent list link keeps `days`, `from` and `to`. The tiles wrap on narrow screens. Remove the fixed 30-day constant.
- Tests: `StatsTab.test.tsx` — request parameters per choice, pending response, each label, unknown cost, both statements, no runs in the period. `client/src/app/agents/[id]/page.test.tsx` (new) — the period survives a change of agent; address valid, invalid, missing.
- Done when: a tab without a period in its address shows the same 30-day figures as before, and any choice survives a reload and a change of agent.

### S9 — Page, sidebar and states · package: client · depends on: S8 · owner: implementer · parallel with: —
- Covers: R5 (11/AC-1, AC-12, AC-13, AC-15, NFR-1 to NFR-3), R4 (14/AC-1, AC-3)
- Files: `client/src/app/agent-performance/page.tsx`, `client/src/app/agent-performance/_components/AgentPerformanceView/{AgentPerformanceView.tsx,helpers.ts,styles.ts,index.ts}` (new); `client/src/vendor/ui/nav.ts`, `client/messages/en/agentPerformance.json` (edit)
- Skills: next-best-practices → thin page; wrap the view in `Suspense`, because this static route reads search parameters; frontend-ui-architecture → route-private components
- Do:
  - `NAV`: group "GLOBAL" with one item, key `agent-performance`, icon `BarChart`, no `gKey`.
  - View: `AppShell` + picker + one state at a time in the order error, loading, empty, figures. Announce changes through a live region.
  - Empty state, only if the summary has 0 runs: no agents → create an agent; every `last_run_at` is `null` → review a pull request (A2 wording); otherwise → choose another period.
  - Replace the old texts and delete unused keys.
- Tests: `AgentPerformanceView.test.tsx` (new, `fetch` mocked) — pending response after a change, two quick changes, 500, API offline, failed refresh after success, three empty states, one request with 5 agents, only GET requests, period parameters. `client/src/components/app-shell/helpers.test.ts` — active key.
- Done when: no figure is visible while loading or after a failure, and the page opens without a repo.

### S10 — Summary tiles and cost breakdown · package: client · depends on: S9 · owner: implementer · parallel with: —
- Covers: R5 (11/AC-4, AC-8, AC-10, AC-11, AC-17 to AC-19, NFR-3 to NFR-7)
- Files: under `client/src/app/agent-performance/`: `_components/SummaryTiles/`, `_components/CostBreakdown/`, `_components/AcceptRate/` (new folders), `_lib/constants.ts` (new); `AgentPerformanceView.tsx`, `agentPerformance.json` (edit)
- Skills: frontend-ui-architecture, react-best-practices
- Do:
  - `AcceptRate`: percentage, "<accepted> of <decided>" and "small sample" below `MIN_DECIDED = 10`; "—" without a rate.
  - Tiles: Total runs with a sparkline and its text summary; Total cost with label, amount per origin, runs without a cost, and the signed difference in one neutral colour or "Not enough history to compare"; pooled accept rate; most active (A5), "—" if none.
  - Breakdown: donut without legend (hidden from assistive technology) plus a full list of names, amounts and percentages. More than 6 items → the 5 largest and "Other"; the list still names all.
  - Special cases: total 0 → list with "—" percentages and no chart; no costed run → "No cost recorded". Texts "Deleted agents" and "Unknown model".
  - Choose segment colours with at least 3:1 contrast on the card background in both themes.
- Tests: `SummaryTiles.test.tsx`, `CostBreakdown.test.tsx`, `AcceptRate.test.tsx` (new) — 9 and 10 decisions; labels and billed $0.00; 2 of 5 runs without a cost; rise, fall, no history; one-day period; only deleted agents; 9 models; rounding within 11/NFR-5.
- Done when: every total, rate and cost shows what it is based on, and both lists add up to the shown total.

### S11 — Agent table · package: client · depends on: S10 · owner: implementer · parallel with: —
- Covers: R5 (11/AC-5, AC-8, AC-9, AC-11, AC-14, AC-16, NFR-1 to NFR-6), R4 (14/AC-12)
- Files: `client/src/app/agent-performance/_components/AgentTable/{AgentTable.tsx,helpers.ts,styles.ts,index.ts}`, `…/AgentTable/_components/AgentRowDetails/` (new); `AgentPerformanceView.tsx`, `agentPerformance.json` (edit)
- Skills: frontend-ui-architecture → sort rule is a pure function; react-best-practices → derive the order while rendering
- Do:
  - `sortRows(rows, column, direction)`: missing values last in both directions; for Accept rate the order is normal rates, small samples, no rate; the deleted-agents row is last when sorted by Agent; ties by agent name A to Z in both directions. Initial order: Accept rate, highest first.
  - Headers are buttons with `aria-sort`. Row toggles expose `aria-expanded`; details use loaded data only: accepted, dismissed, pending (total minus decided), severities, cost by origin.
  - Agent without runs: 0, "No runs in this period", "—", and its last run or "Never".
  - View is a link named after its agent to `/agents/<id>?tab=stats&<period>`; none for deleted agents. Row key = agent id, so equal names stay separate.
  - Long names are cut inside the cell with the full name available. Only the table scrolls sideways at 320 px.
- Tests: `AgentTable.test.tsx`, `AgentTable/helpers.test.ts` (new) — every column both ways; 100 % from 1 stays below 41 % from 20; ties; deleted row; expansion without a request; View for rolling and custom; `<script>` and 200-character names; 50 agents; same average cost, duration and rate text as the Stats tab for one fixture.
- Done when: all orders follow 11/AC-9 with EC-17 to EC-19, and sorting or expanding sends no request.

### S12 — Browser flow · package: e2e · depends on: S11 · owner: test-writer · parallel with: —
- Covers: R5 (11/AC-1), R4 (14/AC-1, AC-12)
- Files: `e2e/specs/15-agent-performance.flow.json` (new)
- Skills: none in the skill map; follow the existing flow format
- Do: open the app; click "Agent Performance" in the sidebar; wait for `/agent-performance`, "General Reviewer" and the no-cost text; choose "1 day" and still see the run; click that agent's View by role and name; wait for its Stats tab with `days=1`. No action that starts a review.
- Tests: the flow itself.
- Done when: `npm run e2e:hermetic` passes with flow 15.

## AC coverage
| Spec | AC → steps |
|---|---|
| SPEC-12 | AC-1 to AC-5 → S1 |
| SPEC-13 | AC-1, AC-2, AC-3, AC-5 to AC-8 → S3 · AC-4 → S3, S5 |
| SPEC-10 | AC-1, AC-7 to AC-11, AC-13, AC-16, AC-17 → S5 · AC-6, AC-12, AC-14 → S4, S5 · AC-15 → S2 |
| SPEC-14 | AC-1 → S7, S9, S12 · AC-2 → S7, S8 · AC-3 → S6 to S9 · AC-4 → S6, S7 · AC-5 to AC-7 → S6 to S8 · AC-8 to AC-11 → S8 · AC-12 → S11, S12 |
| SPEC-11 | AC-1 → S9, S12 · AC-4, AC-10, AC-17 to AC-19 → S10 · AC-5, AC-9, AC-14, AC-16 → S11 · AC-8 → S10, S11 · AC-11 → S6, S7, S10, S11 · AC-12, AC-13, AC-15 → S9 |

## Contracts & data changes
- Shared: `CostOrigin`, `StructuredResult.costOrigin` (S1); `StatsPeriod`, `AgentStats.period` (S3); `CostSplit`, `AgentStats.cost_split` (S4); `AgentPerf`, `AgentPerfRow`, `PerfCostSegment` (S5). Exact shapes: the contract blocks of SPEC-10 and SPEC-13.
- API: period parameters on `GET /agents/:id/stats`; new `GET /agents/performance`.
- DB: one new migration (D2). Run `pnpm db:migrate` on the dev database afterwards.
- i18n: new `agentFigures`; rewritten `agentPerformance`; additions to `agents.stats`.

```mermaid
flowchart LR
  E[reviewer-core: cost + origin] --> X[run-executor] --> D[(agent_runs.cost_origin)]
  D --> R[AgentStatsRepository.loadAggregates]
  F[(reviews + findings)] --> R
  R --> G[domain: agentFigures]
  G --> S[GET /agents/:id/stats] --> T[Stats tab]
  G --> P[GET /agents/performance] --> V[Agent Performance page]
```

## Verification commands
| Package | Command |
|---|---|
| repo root | `./scripts/sync-shared.sh --check` |
| reviewer-core | `npm run typecheck && npm run lint && npm test` |
| server | `pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server (Docker) | `TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` |
| client | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` (stop `pnpm dev` before the build) |
| e2e | `npm run typecheck && npm run e2e:hermetic` (check its ports first) |

Manual, in a browser: contrast in both themes, 320 px width, and focus order on both screens (14/NFR-5, 11/NFR-7).

## Execution
- Command: `/implement .claude/plans/agent-performance.md --tests --it`. Most server ACs are verified by `it` tests, so Docker is needed.
- Implementer groups, one fresh run each, in sequence: `G1: S1–S2 · G2: S3–S5 · G3: S6–S8 · G4: S9–S11`. No parallel groups: each needs the contracts or components of the one before.
- Then: architecture-reviewer (→ implementer fixes) → test-writer (all `Tests:` items and S12) → `./scripts/verify-all.sh --it` once → plan-verifier ∥ `/code-review` → gaps loop → doc-writer → `/pr-self-review`.
- Implementers change existing test fixtures only as far as a step needs to compile; they do not change assertions.
- Docs: `client/README.md` (route map, new screen), `server/README.md` (both endpoints, period parameters, cost origin).

## Risks & open questions
- Known limitation, not fixed here: if OpenRouter reports a cost for only some requests of a call, the stored amount is only the reported part. It is labelled "estimated" and is too low (12/AC-2 with NFR-1).
- "Billed" is what the provider reported, not an invoice. With the user's own provider key at OpenRouter, a direct charge may be missing (12/EC-3).
- Failed and cancelled runs have no recorded cost, so real spending can be higher than Total cost. The page shows how many runs have no cost.
- For rolling periods the two screens use different request times, so a run at the edge of the window can differ. Exact comparison: a custom range that ends before today.
- For "1 day" the total covers 24 hours but the daily series has one UTC day (10/EC-12); the sparkline is hidden.
- The p95 tests depend on the machine. If they are unstable, report the measured values instead of loosening the limit.
- Open questions: none.

## Handoff to reviewers (not part of implementation)
- Architecture review: `server/src/modules/agent-stats/` (one set of rules, pure domain, no per-agent queries); placement of the shared client code; no import from another route's `_components`.
- Security review: period parameters in the query string and the address; workspace scoping of every new query, including the latest-run query; names shown as text; the provider-reported cost.
- Correctness review: period boundaries, `null` versus 0, deleted agents, and sort order with small samples.

## Retro (read by /workflow-retro; "none" where nothing applies)
- Unclear in the prompt: "latest run" in the most-active tie could mean latest ever or latest in the period (settled as A7)
- Found myself: `Sparkline` produces `NaN` for one point, which the new 1-day period makes reachable; the static route needs `Suspense`
- Duplicated: SPEC-10 and SPEC-11 were read twice, because they changed after the answers
- Friction: long command output was partly filtered
