# Spec: Agent Performance page (client)
Spec ID: SPEC-11
Status: approved
Milestone: M8
Author: spec-creator
Supersedes: none
Related: SPEC-10 (server/specs/M8-agent-performance.md), SPEC-12 (reviewer-core/specs/M8-agent-performance.md), SPEC-14 (client/specs/M8-stats-period.md)
Depends on: SPEC-10 (endpoint and contract), SPEC-14 (period choice)

## Problem and user
A studio user with several agents wants to know which ones earn their cost. The Stats tab
answers this for one agent at a time, so comparing agents means opening each of them. This
spec adds a global "Agent Performance" page that compares all agents for a chosen period,
shows how much data stands behind each rate, and says where each cost comes from. The
figures are computed by SPEC-10; the choice of the period, on this page and on the Stats
tab, is SPEC-14.

## Glossary
- **Run**, **period**, **previous period**, **decided finding**, **accept rate**, **costed
  run**, **estimated cost**, **billed cost**, **deleted agent**: as defined in SPEC-10.
- **Small sample**: fewer than 10 decided findings in the period.
- **Figure**: any count, amount, duration, rate or chart computed from runs.
- **Cost label**: derived from the number of costed runs per origin, not from the amounts:
  "estimated" (all costed runs are estimated), "billed" (all are billed), "origin unknown"
  (all are of unknown origin) or "mixed" (more than one origin).

## Goals / Non-goals
**Goals**
- G-1 Compare all agents of the workspace on one page for a chosen period.
- G-2 Make weak evidence visible: denominators, small samples, runs without a cost.
- G-3 Reach the matching Stats of an agent in one step (SPEC-14 AC-12).

**Non-goals**
- NG-1 Filtering by repo: the page covers all repos of the workspace, as Stats does.
- NG-2 Starting, repeating or cancelling reviews from this page.
- NG-3 The other Global items of the design (Memory, Multi-Agent Review, CI Runs) and
  "Sync CI" (other milestones).
- NG-4 Costs of model calls that are not agent runs (SPEC-10 NG-1).
- NG-5 Export of the figures.
- NG-6 The accept-rate trend arrows of the design (P-2: misleading on small samples).

## User stories
- US-1 (must) As a studio user, I want to compare all agents on one page, so that I can
  decide which ones to keep, change or switch off.
- US-2 (removed: moved to SPEC-14)
- US-3 (must) As a studio user, I want to see what stands behind a rate or a cost, so that I
  do not trust it more than it deserves.
- US-4 (must) As a studio user, I want loading, failed and empty data to look different, so
  that I never read a missing figure as zero.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN the user selects "Agent Performance" in the Global
  group of the sidebar, the studio shall open the page at `/agent-performance` with that item
  marked as active. [verify: e2e · 15-agent-performance]
- AC-2, AC-3 (removed: moved to SPEC-14 AC-1, AC-4)
- AC-4 (US-1, must, ubiquitous) The Agent Performance page shall show Total runs, Total cost,
  Avg accept rate with "<accepted> of <decided> decided findings", and the Most-active agent
  with its runs and accept rate. [verify: rtl]
- AC-5 (US-1, must, ubiquitous) The Agent Performance page shall list the agents in a table
  with Agent, Runs, Avg cost, Avg duration, Accept rate with "<accepted> of <decided>", Last
  run and View. [verify: rtl]
- AC-6, AC-7 (removed: moved to SPEC-14 AC-12, AC-2)
- AC-8 (US-3, must, state-driven) WHILE an accept rate on the page is based on a small sample,
  the studio shall mark the rate with the text "small sample". [verify: rtl · 9 and 10 decided findings]
- AC-9 (US-3, must, event-driven) WHEN the table is sorted by Agent, Runs, Avg cost, Avg
  duration, Accept rate (the initial order, highest first) or Last run, the studio shall order
  the rows by that column, ascending or descending as chosen, always with missing values last
  and, for Accept rate, with small samples after all other rates. [verify: rtl · every column both ways; 100 % from 1 decision stays below 41 % from 20]
- AC-10 (US-1, must, ubiquitous) The Agent Performance page shall show the cost breakdown by
  agent and by model, each as a chart with a list of names, amounts and percentages of Total
  cost, largest amount first. [verify: rtl]
- AC-11 (US-3, must, ubiquitous) The Agent Performance page shall show its cost label next to
  each total and average cost, with an explanation that "estimated" is computed by DevDigest
  from tokens and prices and that "billed" is the amount the provider reported, not checked
  against an invoice. [verify: rtl · one case per label; billed $0.00]
- AC-12 (US-4, must, state-driven) WHILE the figures for the chosen period are loading, the
  Agent Performance page shall show placeholders without any figure. [verify: rtl · pending response after a period change]
- AC-13 (US-4, must, unwanted) IF the latest request for the figures fails, THEN the Agent
  Performance page shall show an error message with "Retry" instead of any figure. [verify: rtl · 500; API offline; failed refresh after a success]
- AC-14 (US-4, must, state-driven) WHILE an agent has no runs in the period and other agents
  do, the studio shall show its row with 0 runs, "No runs in this period", "—" for averages and
  rate, and its last run or "Never". [verify: rtl]
- AC-15 (US-4, must, state-driven) WHILE no run exists in the period, the Agent Performance
  page shall show, instead of figures, an empty state for its case: no agents (create an
  agent), no run ever (review a pull request), or no run in this period (choose another
  period). [verify: rtl · three cases]
- AC-16 (US-3, should, event-driven) WHEN the user expands a table row, the studio shall show
  that agent's accepted, dismissed and pending findings, its findings by severity, and its
  cost by origin. [verify: rtl · `aria-expanded`, no new request]
- AC-17 (US-3, must, ubiquitous) The Agent Performance page shall show with Total cost the
  amount per origin and the number of runs without a recorded cost. [verify: rtl · 2 of 5 runs without a cost]
- AC-18 (US-1, should, ubiquitous) The Agent Performance page shall show with Total runs a
  sparkline of the runs per day. [verify: rtl · 30 days]
- AC-19 (US-1, should, ubiquitous) The Agent Performance page shall show with Total cost its
  signed difference from the previous period in the same neutral colour for a rise and a fall. [verify: rtl · rise, fall]

## Edge cases
- EC-1 The user changes the period twice quickly → AC-12 (only the last choice is shown).
- EC-2 A refresh fails after figures were shown → AC-13 (old figures are not kept as current).
- EC-3 Runs exist, but none has a recorded cost → AC-10, AC-17 (Total cost "—" without a cost
  label, "No cost recorded" instead of charts).
- EC-4 All recorded costs are 0 → AC-10, AC-11 (Total cost $0.00 with its cost label, and the
  list with "—" as percentages, without an empty chart).
- EC-5 Runs of deleted agents → AC-5, AC-10 ("Deleted agents" row and segment, without View).
- EC-6 The model was not recorded → AC-10 ("Unknown model").
- EC-7 (removed: moved to SPEC-14 EC-8)
- EC-8 Rounded amounts or percentages do not add up exactly → NFR-5.
- EC-9 Long, unicode or markup-like agent and model names → NFR-4.
- EC-10 The page is opened without any repo → AC-1 (the page does not depend on a repo).
- EC-11 Two agents have the same name → AC-5 (separate rows; View leads to the right one).
- EC-12 A run finishes while the page is open → AC-4 (included after a reload or a new choice of period).
- EC-13 More agents or models than a chart can show legibly → NFR-6.
- EC-14 A period of one day has a single daily count → AC-18 (no sparkline; the count stays).
- EC-15 The previous or the current period has no costed run → AC-19 ("Not enough history to
  compare" instead of a difference).
- EC-16 Only runs of deleted agents exist in the period → AC-4 (Most-active agent "—").
- EC-17 A value is "—" or "Never" → AC-9 (missing, so last in both directions; 0 runs and
  $0.00 are values and are sorted as such).
- EC-18 The table with a "Deleted agents" row is sorted → AC-9 (the row is sorted by its
  values like any other; by Agent it is last in both directions, because it has no agent name).
- EC-19 Rows are equal in the sorted column, or are all missing it → AC-9 (by agent name, A to
  Z, in both directions).

## Non-functional requirements
- NFR-1 (performance) Sorting and expanding show their result within 100 ms; opening the page
  sends 1 request for figures, not 1 per agent. [verify: rtl · request count with 5 agents]
- NFR-2 (LLM cost) Opening, reloading, sorting and expanding a row send 0 requests other than
  reads and start 0 reviews. [verify: rtl · recorded request methods]
- NFR-3 (accessibility, WCAG 2.1.1 / 1.4.1 / 1.1.1 / 4.1.2 / 4.1.3) 100 % of the actions work by
  keyboard; the sort order and the expanded state are exposed to assistive technology; charts
  have the list of AC-10 and the sparkline a text summary as alternative; small sample and
  cost label are never shown by colour alone and their explanation is reachable by keyboard;
  loading and error changes are announced; each View names its agent. [verify: rtl · roles, `aria-sort`, names]
- NFR-4 (security) Agent and model names are shown as text with 0 executed scripts and 0 raw
  HTML elements; names of 200 characters stay inside their cell with the full name available. [verify: rtl · `<script>` and 200-character names]
- NFR-5 (compatibility) An average cost, duration and accept rate has the same text on this
  page and on the Stats tab for the same period; the breakdown amounts add up to the shown
  Total cost, and the percentages to 100, to within 1 unit of the last shown digit per listed
  item. [verify: rtl · same fixture on both screens]
- NFR-6 (limits) All rows are shown for up to 50 agents; a chart has at most 6 segments, the
  remaining ones are summed as "Other", and the list still names each of them. [verify: rtl · 50 agents, 9 models]
- NFR-7 (accessibility, WCAG 1.4.3 / 1.4.11 / 1.4.10 / 2.5.8) Text contrast is at least 4.5:1 and
  chart segments at least 3:1 in both themes; targets are at least 24 × 24 CSS px; the page is
  usable at 320 CSS px, where only the table may scroll sideways. [verify: manual · contrast and reflow need a browser]

## Dependencies and rollout
Needs SPEC-10 and SPEC-14. No feature flag: the sidebar gets a new Global group with this one
item. The studio already has unused Agent Performance texts with other columns ("Findings",
"Trend"); the names in this spec replace them.

### Shared contract (identical in SPEC-10, SPEC-11)
Changes to `@devdigest/shared` (both copies), on top of the period contract of SPEC-13:
- `CostSplit` = `{ estimated_usd: number, billed_usd: number, unknown_usd: number, estimated_runs: int, billed_runs: int, unknown_runs: int, costed_runs: int, uncosted_runs: int }`. Each costed run, also one with a cost of 0, counts under exactly one origin: `estimated_runs + billed_runs + unknown_runs = costed_runs`, and `costed_runs + uncosted_runs` is the number of runs.
- `AgentStats` gains `cost_split: CostSplit`.
- `AgentPerfRow` gains `cost_split: CostSplit` and loses the unused `trend`; `agent_id` and `agent_name` become nullable, and `null` marks the row of deleted agents. `last_run_at` does not depend on the period.
- `PerfCostSegment` = `{ key: string | null, label: string | null, value: number }`: `key` is the agent id or `provider/model`; `label: null` means deleted agents or a model that was not recorded. Segments without a costed run are left out.
- `AgentPerf` gains `period: StatsPeriod` and `runs_per_day: StatPoint[]` (as in `AgentStats`); its `summary` is `{ runs: int, total_cost_usd: number | null, total_cost_usd_prev: number | null, cost_split: CostSplit, accepted: int, dismissed: int, avg_accept_rate: number | null, most_active_agent: { agent_id: string, agent_name: string, runs: int, accept_rate: number | null } | null }`.
- Endpoint: `GET /agents/performance` with the period parameters of SPEC-13 → 200 `AgentPerf`.
- Errors (`{ error: { code, message, details } }`): 422 `validation_error`, 500 `internal_error`.

## Affected e2e flows
- `e2e/specs/15-agent-performance.flow.json` (new): open "Agent Performance" from the sidebar
  on the seeded stack and see the General Reviewer with its 1 seeded run and no recorded cost
  (AC-1). Read-only, no model call. SPEC-14 adds a change of period and "View" to the same flow.

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Figures | SPEC-10 `GET /agents/performance` | numbers yes; agent and model names are text from users and providers |
| Period | SPEC-14 | no |
| Requirements | user request 2026-12-26 | — |
| Decisions | user answers to Q-1 to Q-9 and P-1 to P-4, 2026-12-26 (listed in SPEC-10) | — |
| Design | "Agent Performance" screenshot, 2026-12-26: header, period button, four tiles, table, two donuts. Its figures do not add up ($10.75 by agent, $8.74 in total) and are not reference data. Loading, error, empty, small-sample, expanded-row and cost-label states are not designed | — |
| Reference | two frames of a Stats tab from another build, 2026-12-26: "billed" badge, "Not enough history to compare", "small sample" on 6 findings and not on 24 | — |

## Untrusted inputs
- Agent and model names → NFR-4.
- Period from the user or the page URL → SPEC-14 AC-4, AC-7.
- No secrets are handled by this page.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | e2e · 15-agent-performance | EC-10 | NFR-1 | request: Global sidebar; design sidebar |
| US-1 | AC-4 | must | rtl | EC-12, EC-16 | — | request: four totals, denominator; design tiles; Q-3, Q-4 (user, 2026-12-26) |
| US-1 | AC-5 | must | rtl | EC-5, EC-11 | NFR-4, NFR-5, NFR-6 | request: table columns, figures match Stats; design table; Q-4 (user, 2026-12-26) |
| US-3 | AC-8 | must | rtl | — | NFR-3 | request: mark small samples; Q-5 (user, 2026-12-26) |
| US-3 | AC-9 | must | rtl | EC-17, EC-18, EC-19 | NFR-1, NFR-2, NFR-3 | request: sorting by accept rate; design sort arrow; Q-5 (user, 2026-12-26); all data columns sortable (user, 2026-12-26) |
| US-1 | AC-10 | must | rtl | EC-3, EC-4, EC-5, EC-6, EC-8, EC-13 | NFR-3, NFR-5, NFR-6 | request: breakdown by agent and model; design donuts; P-4 (user, 2026-12-26) |
| US-3 | AC-11 | must | rtl | EC-4 | NFR-3 | request: estimate versus billing data; Q-1 (user, 2026-12-26); run counts per origin (user, 2026-12-26) |
| US-4 | AC-12 | must | rtl | EC-1 | NFR-3 | request: loading without invented zeros |
| US-4 | AC-13 | must | rtl | EC-2 | NFR-3 | request: error state; insight `client/INSIGHTS.md` 2026-12-22 (data kept after a failed refetch) |
| US-4 | AC-14 | must | rtl | — | — | request: agent without runs; Q-8 (user, 2026-12-26) |
| US-4 | AC-15 | must | rtl | — | — | request: empty dashboard; ux-design-review empty state |
| US-3 | AC-16 | should | rtl | — | NFR-1, NFR-2, NFR-3 | request: row expansion; P-1 (user, 2026-12-26) |
| US-3 | AC-17 | must | rtl | EC-3 | — | request: estimate versus billing data; Q-1 (user, 2026-12-26) |
| US-1 | AC-18 | should | rtl | EC-14 | NFR-3 | design sparkline; P-2 (user, 2026-12-26) |
| US-1 | AC-19 | should | rtl | EC-15 | — | design cost delta; P-2 (user, 2026-12-26) |
| US-3 | — | — | rtl | EC-9 | NFR-4 | untrusted inputs checklist |
| (all) | — | — | rtl | — | NFR-2 | request: no review or model call on reload, sort, row expansion |
| (all) | — | — | manual | — | NFR-7 | ux-design-review WCAG 2.2 AA |

## Open questions
none. Q-1 to Q-9 and P-1 to P-4 were resolved by the user on 2026-12-26; the answers are
listed in SPEC-10.
