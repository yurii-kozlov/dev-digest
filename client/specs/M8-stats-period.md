# Spec: Period choice for agent figures (client)
Spec ID: SPEC-14
Status: approved
Milestone: M8
Author: spec-creator
Supersedes: none
Related: SPEC-13 (server/specs/M8-stats-period.md), SPEC-11 (client/specs/M8-agent-performance.md)
Depends on: SPEC-13 (period parameters), SPEC-10 (`cost_split`)

## Problem and user
The Stats tab of an agent always shows the last 30 days. A studio user cannot look at today
or at a specific week there, and could not check the figures of the Agent Performance page
against it for any other period. This spec adds one period picker to both screens, keeps the
choice in the page address, and makes the Stats tab say where its costs come from and which
of its parts do not follow the period.

## Glossary
- **Period**, **rolling period**, **custom range**: as defined in SPEC-13.
- **Cost label**, **figure**: as defined in SPEC-11.
- **Figure screens**: the Agent Performance page and the Stats tab of an agent.

## Goals / Non-goals
**Goals**
- G-1 Choose the same periods in the same way on both figure screens.
- G-2 Keep the choice on reload, in shared links and when moving between agents.

**Non-goals**
- NG-1 A time zone choice: custom ranges use UTC days (Q-6).
- NG-2 Saving a personal default period.
- NG-3 Limiting Run history to the period: it stays the list of the latest runs.
- NG-4 "Sync CI" and the memory card of the reference frames (other milestones).

## User stories
- US-1 (must) As a studio user, I want to choose the period, so that I can look at today, the
  last month or a specific time.
- US-2 (should) As a studio user, I want the period to stay in the address, so that a reload
  or a shared link shows the same period.
- US-3 (must) As a studio user, I want the Stats tab to explain its costs and its period, so
  that I read it the same way as the Agent Performance page.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN the user chooses "1 day", "30 days" (the default) or a
  custom range with a start and an end date on the Agent Performance page, the studio shall
  show all figures of the page for that period. [verify: e2e · 15-agent-performance; rtl · request parameters per choice]
- AC-2 (US-1, must, event-driven) WHEN the user chooses one of the same periods on an agent's
  Stats tab, the studio shall show the tab's period-based figures for it. [verify: rtl · request parameters per choice]
- AC-3 (US-1, must, ubiquitous) The figure screens shall show the chosen period with its start
  and end date, and "UTC" for a custom range. [verify: rtl]
- AC-4 (US-1, must, unwanted) IF the custom range is incomplete, ends before it starts, starts
  in the future or is longer than 365 days, THEN the studio shall name the problem next to the
  dates without requesting figures. [verify: rtl · one case per rule]
- AC-5 (US-2, should, event-driven) WHEN the user chooses a period, the studio shall put it
  into the page address. [verify: rtl]
- AC-6 (US-2, should, event-driven) WHEN a figure screen is opened or reloaded with a valid
  period in its address, the studio shall show the figures for that period. [verify: rtl · rolling and custom]
- AC-7 (US-2, should, unwanted) IF the address contains an invalid period, THEN the studio
  shall show 30 days with a notice that the period in the link was not valid. [verify: rtl]
- AC-8 (US-2, should, event-driven) WHEN the user selects another agent on the Stats tab, the
  studio shall keep the chosen period. [verify: rtl]
- AC-9 (US-3, must, ubiquitous) The Stats tab shall show its cost label next to the average
  cost, with the same explanation as on the Agent Performance page. [verify: rtl · one case per label]
- AC-10 (US-3, must, ubiquitous) The Stats tab shall state that Run history lists the latest
  runs of any period and that findings by severity cover six weeks. [verify: rtl]
- AC-11 (US-3, must, state-driven) WHILE the figures for a newly chosen period are loading, the
  Stats tab shall show placeholders without any figure. [verify: rtl · pending response]
- AC-12 (US-1, must, event-driven) WHEN the user activates "View" on an agent of the Agent
  Performance page, the studio shall open that agent's Stats tab for the same period. [verify: e2e · 15-agent-performance; rtl · custom range]

## Edge cases
- EC-1 The period is changed twice quickly → AC-11, SPEC-11 AC-12 (only the last choice is shown).
- EC-2 A link with "1 day" or "30 days" is opened later → AC-6 (the period ends at the time of opening).
- EC-3 A custom range that ends today → AC-3 (shown up to now).
- EC-4 The Stats request fails after a change of period → NFR-3 (the tab's existing error with Retry).
- EC-5 An agent has runs, but none in the period → AC-2 (0 runs, "—" for averages and rate).
- EC-6 The browser's local day differs from the UTC day → AC-3 (dates are UTC days and say so).
- EC-7 The average cost is unknown → AC-9 ("—" without a cost label).
- EC-8 An agent is deleted before the user activates its View → AC-12 (the existing "Couldn't
  load this agent" screen).

## Non-functional requirements
- NFR-1 (performance) A choice of period shows visible feedback within 100 ms and sends 1
  request for figures. [verify: rtl · request count]
- NFR-2 (LLM cost) Changing the period, reloading and moving between agents send 0 requests
  other than reads and start 0 reviews. [verify: rtl · recorded request methods]
- NFR-3 (compatibility) The Stats tab opened without a period in its address shows 30 days with
  the same figures as before, and its existing empty and error states stay. [verify: rtl · existing stats tab tests]
- NFR-4 (accessibility, WCAG 2.1.1 / 3.3.1 / 4.1.2 / 4.1.3) 100 % of the picker works by keyboard;
  each date has a label; a problem from AC-4 is tied to its date and announced; the chosen
  period is exposed to assistive technology. [verify: rtl · roles and names]
- NFR-5 (accessibility, WCAG 1.4.3 / 1.4.10 / 2.5.8) Text contrast is at least 4.5:1 in both
  themes, targets are at least 24 × 24 CSS px, and the picker is usable at 320 CSS px. [verify: manual · contrast and reflow need a browser]

## Dependencies and rollout
Needs SPEC-13; AC-9 needs SPEC-10. No feature flag. Old links to a Stats tab keep working
(NFR-3).

### Shared contract (identical in SPEC-13, SPEC-14)
Additive changes to `@devdigest/shared` (both copies):
- Period parameters of `GET /agents/:id/stats` and `GET /agents/performance`: either `days` (integer 1–365, default 30) or both `from` and `to` (`YYYY-MM-DD`, UTC, both days included, at most 365 days).
- `StatsPeriod` = `{ from: string (ISO 8601), to: string (ISO 8601) }`: the exact bounds used.
- `AgentStats` gains `period: StatsPeriod`. For a custom range `window_days` is the number of UTC days up to today, `runs_per_day` has one point per such day, the `*_prev` fields cover the previous period, and `findings_by_severity_weekly` covers the six weeks ending with the week of the range's end; `recent_runs` does not depend on the period.
- Errors (`{ error: { code, message, details } }`): 422 `validation_error`, 404 `not_found` (unknown agent).

## Affected e2e flows
- `e2e/specs/15-agent-performance.flow.json` (new, shared with SPEC-11): choose "1 day" and
  still see the seeded run (AC-1), then "View" opens Stats for the same period (AC-12).

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Period | user choice; page address | no |
| Figures | SPEC-13 `GET /agents/:id/stats`, SPEC-10 `GET /agents/performance` | yes for numbers |
| Requirements | user request 2026-12-26; Q-1, Q-2, Q-6, P-3 (user, 2026-12-26) | — |
| Design | "Agent Performance" screenshot, 2026-12-26: period button; the open picker is not designed | — |
| Reference | two frames of a Stats tab from another build, 2026-12-26: "30 days · Sep 11 – now", period button | — |

## Untrusted inputs
- Dates typed by the user → AC-4.
- Period in the page address → AC-7; SPEC-13 AC-3 checks it again on the server.
- No secrets are handled.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | e2e · 15-agent-performance, rtl | EC-1 | NFR-1, NFR-2 | request: 1 day, 30 days, custom range |
| US-1 | AC-2 | must | rtl | EC-5 | NFR-1, NFR-3 | Q-2 (user, 2026-12-26) |
| US-1 | AC-3 | must | rtl | EC-3, EC-6 | — | request: figures of the chosen period; reference frame; Q-6 (user, 2026-12-26) |
| US-1 | AC-4 | must | rtl | — | NFR-4 | SPEC-13 AC-3; ux-design-review error prevention |
| US-2 | AC-5 | should | rtl | — | — | P-3 (user, 2026-12-26) |
| US-2 | AC-6 | should | rtl | EC-2 | — | P-3 (user, 2026-12-26) |
| US-2 | AC-7 | should | rtl | — | — | P-3 (user, 2026-12-26); untrusted inputs |
| US-2 | AC-8 | should | rtl | — | NFR-2 | P-3 (user, 2026-12-26); code reading: the agent list keeps the tab but not other parameters |
| US-3 | AC-9 | must | rtl | EC-7 | — | request: estimate versus billing data; Q-1 (user, 2026-12-26) |
| US-3 | AC-10 | must | rtl | — | — | Q-2 (user, 2026-12-26); code reading: these parts do not follow the period |
| US-3 | AC-11 | must | rtl | EC-1, EC-4 | NFR-3 | request: loading without invented zeros |
| US-1 | AC-12 | must | e2e · 15-agent-performance, rtl | EC-8 | NFR-2 | request: View, figures match Stats; Q-2 (user, 2026-12-26) |
| (all) | — | — | manual | — | NFR-5 | ux-design-review WCAG 2.2 AA |

## Open questions
none.
