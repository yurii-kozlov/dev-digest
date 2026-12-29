# Spec: Agent Performance (server)
Spec ID: SPEC-10
Status: approved
Milestone: M8
Author: spec-creator
Supersedes: none
Related: SPEC-11 (client/specs/M8-agent-performance.md), SPEC-12 (reviewer-core/specs/M8-agent-performance.md), SPEC-13 (server/specs/M8-stats-period.md)
Depends on: SPEC-12 (origin of a cost), SPEC-13 (periods); M1 run cost (server/specs/M1-cost-badge.md)

## Problem and user
A studio user can see how one agent performs on that agent's Stats tab, but only one agent
at a time. To decide which agents are worth their cost, the user has to open every agent
and compare by hand. The runs and the decisions on findings are already stored; no endpoint
aggregates them across agents. The stored cost also does not say whether it is a DevDigest
estimate or an amount reported by the provider, so a total cannot be explained. This spec
adds the aggregate and the origin of each cost. The screen is SPEC-11; the choice of a
period is SPEC-13.

## Glossary
- **Run**: one agent review run, in any status (done, failed, cancelled, running), exactly
  as `GET /agents/:id/stats` counts it today.
- **Period**: the time span the figures cover, as defined in SPEC-13; a run belongs to it by
  its start time.
- **Previous period**: the same length of time directly before the period (SPEC-13).
- **Decided finding**: a finding that is accepted or dismissed. A pending finding is not decided.
- **Accept rate**: accepted ÷ decided findings, for findings of the runs in the period.
- **Costed run**: a run with a recorded cost, including a recorded cost of 0.
- **Estimated cost**: computed by DevDigest from token counts and a price table.
- **Billed cost**: the amount the LLM provider reported for the run's requests. It is not
  compared with an invoice.
- **Deleted agent**: an agent removed from the workspace whose runs are kept.

## Goals / Non-goals
**Goals**
- G-1 One read returns the performance of every agent in the workspace for a period.
- G-2 The figures of an agent are the same here and in its Stats for the same period.
- G-3 Every cost figure can be split by origin: estimated, billed, unknown.

**Non-goals**
- NG-1 Costs of other model calls (intent, conventions, onboarding tour, PR brief): they are
  not agent runs, and Stats does not count them.
- NG-2 Comparing costs with provider invoices or a provider billing API.
- NG-3 Changing which runs Stats counts, or filling in costs of past, failed or cancelled runs.
- NG-4 Weekly digest and budgets (other M8 or later work).
- NG-5 An MCP tool for these figures.
- NG-6 A comparison of accept rates with the previous period (rejected with the trend arrows, P-2).

## User stories
- US-1 (must) As a studio user, I want one aggregate of all agents for a period, so that I
  can compare them.
- US-2 (must) As a studio user, I want the aggregate and an agent's Stats to agree, so that
  I can trust both.
- US-3 (must) As a studio user, I want to know where each cost comes from, so that I do not
  read an estimate as a bill.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN `GET /agents/performance` is requested, the API shall
  return `AgentPerf` with one row per agent of the workspace, including disabled agents and
  agents without runs in the period. [verify: it · 3 agents, one disabled, one without runs]
- AC-2 to AC-5 (removed: moved to SPEC-13 AC-1 to AC-4)
- AC-6 (US-2, must, ubiquitous) The API shall return for each agent the same runs, total cost,
  average cost, average duration, accepted, dismissed and accept rate in `AgentPerf` and in
  `AgentStats` for the same period. [verify: it · failed, cancelled, running and uncosted runs]
- AC-7 (US-1, must, ubiquitous) The API shall return as the summary's total cost the sum of
  the recorded costs of all runs in the period. [verify: it]
- AC-8 (US-1, must, ubiquitous) The API shall return as the summary's average accept rate all
  accepted findings ÷ all decided findings of the period, together with both counts. [verify: it · 9 of 10 and 0 of 1 give 9/11]
- AC-9 (US-1, must, ubiquitous) The API shall return a cost breakdown by agent and one by
  model, each of which adds up to the summary's total cost. [verify: it · one agent that changed its model; a run without a model]
- AC-10 (US-1, must, ubiquitous) The API shall return as the most active agent the existing
  agent with the most runs in the period; on a tie, the one with the latest run. [verify: it · tie; deleted agent with the most runs]
- AC-11 (US-1, must, state-driven) WHILE runs of deleted agents exist in the period, the API
  shall return them as one additional row with `agent_id: null` that counts in the summary
  and both breakdowns. [verify: it · delete an agent with costed runs]
- AC-12 (US-1, must, unwanted) IF a figure has no data (no costed run, no duration, no decided
  finding, no run), THEN the API shall return `null` for it instead of 0. [verify: it]
- AC-13 (US-1, must, ubiquitous) The API shall return for each agent the start time of its
  latest run regardless of the period, or `null` if it never ran. [verify: it · last run 45 days ago]
- AC-14 (US-3, must, ubiquitous) The API shall return for the summary, each performance row
  and `AgentStats` the cost split into estimated, billed and unknown origin, with the number
  of costed runs per origin and of uncosted runs. [verify: it · one run per origin; a billed run with cost 0]
- AC-15 (US-3, must, event-driven) WHEN an agent run finishes with a cost, the server shall
  store the origin that the review engine reports for it (SPEC-12). [verify: it · provider with and without a reported cost]
- AC-16 (US-1, should, ubiquitous) The API shall return the number of runs of all agents per
  UTC day, counted by the same rule as `runs_per_day` of `AgentStats`. [verify: it · equals the per-day sum over the agents' Stats]
- AC-17 (US-1, should, ubiquitous) The API shall return the total cost of the previous period,
  or `null` if it has no costed run. [verify: it · with and without earlier costed runs]

## Edge cases
- EC-1 No agents, or no runs at all → AC-1, AC-12 (empty rows or `null` figures, status 200).
- EC-2 A failed, cancelled or running run → AC-6 (counted as a run, as in Stats; no cost recorded).
- EC-3 A recorded cost of 0 (free model) → AC-12, AC-14 (costed and counted under its origin; a real 0, not `null`).
- EC-4 An agent changed its model within the period → AC-9 (split by the model of each run).
- EC-5 A run has no recorded model → AC-9 (one segment with `label: null`).
- EC-6 Several agents were deleted → AC-11 (one common row; their names are not kept on the runs).
- EC-7 The user deletes a run → AC-7 (its cost and findings leave all figures, as in Stats).
- EC-8 A finding is decided after the period ended → AC-6 (it counts by its run's start time, as in Stats).
- EC-9 (removed: moved to SPEC-13 EC-1)
- EC-10 Runs stored before this change → NFR-4.
- EC-11 Agents from other workspaces → NFR-3.
- EC-12 A period of N × 24 hours touches N + 1 UTC days → AC-16 (as in Stats, the daily counts
  cover the last N days, so their sum can be lower than the total runs).

## Non-functional requirements
- NFR-1 (performance) `GET /agents/performance` responds with p95 ≤ 300 ms for 365 days with
  50 agents, 10,000 runs and 50,000 findings. [verify: it · generated data set, 20 requests]
- NFR-2 (LLM cost) `GET /agents/performance` and `GET /agents/:id/stats` start 0 model calls,
  0 GitHub calls and 0 reviews, and change 0 stored records. [verify: it · provider doubles, row counts before and after]
- NFR-3 (security) 0 runs, findings or agents of another workspace influence any figure. [verify: it · two workspaces]
- NFR-4 (compatibility) Runs stored before this change stay readable with 0 manual changes to
  them; their cost counts as estimated for `openai` and `anthropic` and as unknown origin
  otherwise. [verify: it · runs without an origin, one per provider]
- NFR-5 (reliability) The sum of each breakdown, of the rows and of the cost split differs
  from the summary's total cost by at most $0.000001 within 1 response. The runs per origin
  add up to the costed runs with a difference of 0. [verify: it]
- NFR-6 (observability) A failed read returns 500 `internal_error` with 0 partial figures and
  writes 1 error log entry with its cause. [verify: route-inject · failing store]

## Dependencies and rollout
No feature flag. `AgentPerf` already exists in `@devdigest/shared` but no endpoint or screen
uses it, so its shape can change. The origin of a cost is a new stored value that needs a
database migration; past runs keep working without it (NFR-4). SPEC-12 comes before AC-15,
and SPEC-13 before or together with AC-1.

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
none on the server side; the browser flow is listed in SPEC-11.

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Runs, costs, durations, models, findings and decisions | stored by earlier agent runs and by the user's accept / dismiss | yes for numbers; model and agent names are text |
| Cost and origin of a new run | review engine (SPEC-12) | yes: checked there |
| Period parameters | query string (SPEC-13) | no |
| Aggregation rules | existing `GET /agents/:id/stats` and `AgentStats`, code reading 2026-12-26 | — |
| Requirements | user request 2026-12-26 | — |
| Decisions | user answers to Q-1 to Q-9 and P-1 to P-4, 2026-12-26 | — |
| Design | "Agent Performance" screenshot, 2026-12-26 (its figures do not add up and are not reference data); two frames of a Stats tab from another build | — |

## Untrusted inputs
- Period parameters → SPEC-13 AC-3.
- Cost reported by the provider → SPEC-12 AC-3.
- Agent and model names → returned as data; SPEC-11 NFR-4 renders them as text.
- No secrets are read or returned.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | it | EC-1, EC-11 | NFR-1, NFR-3 | request: aggregate over all agents, agents without runs |
| US-2 | AC-6 | must | it | EC-2, EC-8 | — | request: figures match Stats |
| US-1 | AC-7 | must | it | EC-7 | NFR-5 | request: total = sum of counted runs |
| US-1 | AC-8 | must | it | — | — | request: show the denominator; Q-3 (user, 2026-12-26) |
| US-1 | AC-9 | must | it | EC-4, EC-5 | NFR-5 | request: breakdowns match the total |
| US-1 | AC-10 | must | it | — | — | request: most active by runs; Q-4, Q-7 (user, 2026-12-26) |
| US-1 | AC-11 | must | it | EC-6 | NFR-5 | Q-4 (user, 2026-12-26) |
| US-1 | AC-12 | must | it | EC-1, EC-3 | NFR-6 | request: no invented zeros |
| US-1 | AC-13 | must | it | — | — | request: Last run column; Q-8 (user, 2026-12-26) |
| US-3 | AC-14 | must | it | EC-3, EC-10 | NFR-4, NFR-5 | request: estimate versus billing data; Q-1 (user, 2026-12-26); run counts per origin (user, 2026-12-26) |
| US-3 | AC-15 | must | it | — | — | Q-1 (user, 2026-12-26) |
| US-1 | AC-16 | should | it | EC-12 | — | design sparkline; P-2 (user, 2026-12-26) |
| US-1 | AC-17 | should | it | — | — | design cost delta; P-2 (user, 2026-12-26) |
| (all) | — | — | it | — | NFR-2 | request: no model calls |

## Open questions
none. Resolved by the user on 2026-12-26: Q-1 store the origin of each new cost; Q-2 a period
picker on the Stats tab too; Q-3 one pooled accept rate; Q-4 one "Deleted agents" row; Q-5
small sample below 10 decided findings; Q-6 custom ranges in UTC days; Q-7 a tie goes to the
latest run; Q-8 "Last run" is the latest ever; Q-9 and P-1 expandable rows; P-2 sparkline and
neutral cost delta without trend arrows; P-3 period in the URL; P-4 cost shares, largest first.
