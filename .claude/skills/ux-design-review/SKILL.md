---
name: ux-design-review
description: "Design review checklist for DevDigest studio screens: the states every screen and async action must have (loading, empty, error, partial, stale, first-run, missing config), corner cases, Nielsen's usability heuristics and WCAG 2.2 AA criteria with measurable thresholds, and how to turn each gap into a P-n proposal and a testable AC or NFR. Use it when reviewing designs (PNG, Figma frames, HTML mockups, the current UI) before writing a spec, when proposing UX improvements, or when checking that a spec covers every UI state. Not for component structure or code (see frontend-ui-architecture, react-best-practices) or for spec format (see spec-writing)."
metadata:
  version: "1.0.0"
  updated: "2026-12-18"
---

# UX design review (DevDigest studio)

Review a design by walking it **screen by screen and action by action**. For each
gap write a proposal (P-n) that names the problem, the proposal and its effect on
the spec (new AC / NFR). Proposals are suggestions: the user decides.

## 1. States: every screen and every async action

| State | Ask | DevDigest examples |
|---|---|---|
| Loading | What shows before data arrives? Skeleton or spinner? After how long? | PR list import, findings of a running review |
| Empty | First-run vs "no results for this filter": different copy and a next action | no repos imported; no findings above the severity filter |
| Error | Message names what failed and offers a next step (Retry, Settings) | GitHub 401/403/404, LLM timeout, API offline |
| Partial | Some data loaded, some failed or truncated: is that visible? | blast radius `degraded`, truncated diff, partial index |
| Long content | Long titles, paths, unicode, markdown, code in user/LLM text | 200-char PR title, RTL text, emoji in branch names |
| Many items | Pagination, virtualisation, sort, filter; what is the max? | 500 findings, 10 000-file repo |
| Stale | Background job changed the data: refresh, badge or banner? | re-run finished while the user reads old findings |
| Missing config | What happens without an API key, GitHub token or index? | no LLM key → review button state |
| Permissions / scope | Data of another workspace, private repo without access | 404 vs 403 copy |
| In progress | Can the user leave, cancel or start a second run? | review running, re-index running |
| Success | Is completion visible without a page reload? | run finished, import done |

## 2. Corner cases for actions

Double submit · retry after failure · cancel mid-run · navigate away mid-action ·
concurrent edit in two tabs · entity deleted or renamed while open · very slow
response (> 10 s) · offline API · undo after a destructive action · keyboard-only
use · browser back/forward and deep links (does the URL carry the state?).

## 3. Heuristics (Nielsen) as questions

1. **Visibility of status**: does every async action show progress and result?
2. **Match with the real world**: GitHub's words (PR, review, commit), not internal names.
3. **User control**: undo instead of confirm dialogs for reversible actions; cancel for long runs.
4. **Consistency**: same verb, icon and position as similar actions elsewhere in the studio.
5. **Error prevention**: disable or explain actions that cannot succeed (missing key).
6. **Recognition over recall**: filters, selections and context stay visible.
7. **Efficiency**: fewer clicks for the frequent path; keyboard shortcuts for power users.
8. **Minimal design**: each element earns its place; secondary data behind disclosure.
9. **Error recovery**: plain-language message, cause, and one next action.
10. **Help**: inline hint or link to docs where a concept is new (blast radius, intent).

## 4. Accessibility: WCAG 2.2 AA thresholds to put into NFRs

| Criterion | Threshold |
|---|---|
| 1.4.3 Contrast (text) | ≥ 4.5:1; large text (≥ 24 px, or ≥ 18.66 px bold) ≥ 3:1 |
| 1.4.11 Non-text contrast | UI controls, focus rings, chart marks ≥ 3:1 |
| 1.4.1 Use of colour | severity not shown by colour alone (label or icon too) |
| 2.1.1 Keyboard | every action operable by keyboard, no trap (2.1.2) |
| 2.4.7 / 2.4.11 Focus visible, not obscured | focus indicator visible and not hidden by sticky headers or toasts |
| 2.5.8 Target size | ≥ 24 × 24 CSS px (or spacing equivalent) |
| 4.1.2 Name, role, value | icon-only buttons have accessible names |
| 4.1.3 Status messages | async results announced (live region) without moving focus |
| 1.4.10 Reflow | usable at 320 CSS px wide without 2-D scrolling (except code/diff views) |
| 2.2.1 Timing adjustable | a time limit (e.g. an Undo toast) can be turned off or extended; project rule: a toast with an action stays until dismissed or pauses on hover/focus |

## 5. From gap to spec

| Gap found | Proposal (P-n) | Spec effect |
|---|---|---|
| No empty state | Empty state with next action | AC (state-driven): WHILE the list is empty, the studio shall show … |
| No error path | Error with Retry | AC (unwanted): IF the request fails, THEN … |
| Destructive confirm dialog | Undo toast | AC (event-driven) + NFR timing |
| Colour-only severity | Label + icon | NFR (accessibility) 1.4.1 |
| Long-run without cancel | Cancel action | AC (state-driven) WHILE running … |

Write every proposal so it stands alone (the user sees it without the spec):
what you saw, why it matters, the proposal, its AC/NFR. Never put a proposal
into the spec as accepted until the user accepts it.

## Sources

- Nielsen Norman Group, 10 usability heuristics: https://www.nngroup.com/articles/ten-usability-heuristics/
- WCAG 2.2: https://www.w3.org/TR/WCAG22/ · Understanding docs: https://www.w3.org/WAI/WCAG22/Understanding/
