# Spec: Period of agent figures (server)
Spec ID: SPEC-13
Status: approved
Milestone: M8
Author: spec-creator
Supersedes: none
Related: SPEC-14 (client/specs/M8-stats-period.md), SPEC-10 (server/specs/M8-agent-performance.md)
Depends on: the existing `GET /agents/:id/stats`

## Problem and user
An agent's Stats can be requested only for a number of days that ends now. A studio user who
wants to look at a specific week, or to check the figures of the Agent Performance page
against an agent's Stats, has no way to ask both for the same custom range. This spec
defines one set of period rules for both endpoints. The picker is SPEC-14.

## Glossary
- **Agent figures endpoints**: `GET /agents/:id/stats` and `GET /agents/performance` (SPEC-10).
- **Rolling period**: the last N × 24 hours up to the time of the request.
- **Custom range**: whole UTC days from a first to a last day, both included.
- **Previous period**: the same length of time directly before the period.

## Goals / Non-goals
**Goals**
- G-1 Both agent figures endpoints accept the same periods and apply the same rules.

**Non-goals**
- NG-1 Time zones other than UTC (Q-6).
- NG-2 Changing which runs Stats counts.
- NG-3 Periods longer than 365 days.

## User stories
- US-1 (must) As a studio user, I want any figures for a rolling period or a custom range, so
  that I can look at the time I care about.
- US-2 (must) As a studio user, I want both screens to use the same period rules, so that
  their figures can be compared.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN `days` is given, or no period is given (30 days), the
  API shall aggregate the runs of the last `days` × 24 hours up to the time of the request. [verify: it · days=1 leaves out a run 25 h old]
- AC-2 (US-1, must, event-driven) WHEN `from` and `to` are given, the API shall aggregate the
  runs from 00:00 UTC of `from` to the end of `to` in UTC, or to the time of the request if
  that is earlier. [verify: it · runs at both day boundaries]
- AC-3 (US-1, must, unwanted) IF the period is invalid (`days` outside 1–365, only one of
  `from` and `to`, `days` together with `from` or `to`, a malformed date, `from` after `to`,
  `from` in the future, or more than 365 days), THEN the API shall respond 422
  `validation_error`. [verify: route-inject · one case per rule]
- AC-4 (US-2, must, ubiquitous) The API shall apply AC-1, AC-2 and AC-3 to both agent figures
  endpoints. [verify: it · the same requests to both]
- AC-5 (US-2, must, ubiquitous) The API shall return the exact start and end of the period it
  used. [verify: it · rolling and custom]
- AC-6 (US-1, must, state-driven) WHILE a custom range is requested, the API shall compute the
  previous-period figures over the same length of time directly before it. [verify: it · 7-day range]
- AC-7 (US-1, must, state-driven) WHILE a custom range is requested, the API shall return one
  daily run count for each UTC day of the range up to today. [verify: it · 7-day range, a day without runs]
- AC-8 (US-1, must, state-driven) WHILE a custom range is requested, the API shall return the
  six weekly severity counts ending with the week of the range's end. [verify: it · range two months ago]

## Edge cases
- EC-1 `to` is today or later → AC-2 (ends at the time of the request), AC-7.
- EC-2 `from` and `to` are the same day → AC-2 (one UTC day).
- EC-3 A date that does not exist (2026-02-30) → AC-3.
- EC-4 A range without runs → NFR-1 (counts 0, averages and rates `null`, as today).
- EC-5 The latest runs of an agent → NFR-1 (`recent_runs` stays independent of the period).

## Non-functional requirements
- NFR-1 (compatibility) `GET /agents/:id/stats` with `days` or without parameters returns the
  same values as before in 100 % of its existing fields; the rules for `null`, for counted
  runs and for `recent_runs` also hold for a custom range. [verify: it · existing stats tests]
- NFR-2 (performance) `GET /agents/:id/stats` responds with p95 ≤ 300 ms for a 365-day custom
  range with 10,000 runs in the workspace. [verify: it · generated data set, 20 requests]
- NFR-3 (LLM cost) Requests with any period start 0 model calls and change 0 stored records. [verify: it · provider doubles]
- NFR-4 (security) An agent of another workspace returns 404 `not_found` for 100 % of valid
  periods. [verify: route-inject]

## Dependencies and rollout
No feature flag and no data change. `GET /agents/performance` comes with SPEC-10; the rules
for `GET /agents/:id/stats` can be delivered first.

### Shared contract (identical in SPEC-13, SPEC-14)
Additive changes to `@devdigest/shared` (both copies):
- Period parameters of `GET /agents/:id/stats` and `GET /agents/performance`: either `days` (integer 1–365, default 30) or both `from` and `to` (`YYYY-MM-DD`, UTC, both days included, at most 365 days).
- `StatsPeriod` = `{ from: string (ISO 8601), to: string (ISO 8601) }`: the exact bounds used.
- `AgentStats` gains `period: StatsPeriod`. For a custom range `window_days` is the number of UTC days up to today, `runs_per_day` has one point per such day, the `*_prev` fields cover the previous period, and `findings_by_severity_weekly` covers the six weeks ending with the week of the range's end; `recent_runs` does not depend on the period.
- Errors (`{ error: { code, message, details } }`): 422 `validation_error`, 404 `not_found` (unknown agent).

## Affected e2e flows
none on the server side; see SPEC-14.

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Period parameters | query string | no |
| Runs, findings, decisions | stored by earlier agent runs and user decisions | yes |
| Existing rules | `GET /agents/:id/stats`, `AgentStats`, code reading 2026-12-26 | — |
| Requirements | user request 2026-12-26; Q-2, Q-6 (user, 2026-12-26) | — |

## Untrusted inputs
- Period parameters → AC-3.
- No secrets are read or returned.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | it | — | NFR-1 | request: 1 day, 30 days; existing Stats rule |
| US-1 | AC-2 | must | it | EC-1, EC-2 | NFR-2 | request: custom range; Q-6 (user, 2026-12-26) |
| US-1 | AC-3 | must | route-inject | EC-3 | NFR-4 | existing limit of 365 days; untrusted inputs |
| US-2 | AC-4 | must | it | EC-4 | NFR-1 | request: same API and rules as Stats; Q-2 (user, 2026-12-26) |
| US-2 | AC-5 | must | it | — | — | request: figures of the chosen period |
| US-1 | AC-6 | must | it | — | — | Q-2, P-2 (user, 2026-12-26); existing previous-period rule |
| US-1 | AC-7 | must | it | EC-1 | — | Q-2, P-2 (user, 2026-12-26); existing daily counts |
| US-1 | AC-8 | must | it | — | — | Q-2 (user, 2026-12-26); existing six-week series |
| US-1 | — | — | it | EC-5 | NFR-1 | code reading: latest runs are not limited by the period |
| (all) | — | — | it | — | NFR-3 | request: no model calls |

## Open questions
none.
