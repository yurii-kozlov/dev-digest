# Spec writing: examples

The spec below is an **illustration of the format**, not a planned feature. It is
small on purpose: copy its shape, not its content.

## Example spec

```markdown
# Spec: Finding dismissal (client)
Spec ID: SPEC-07
Status: draft
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-06 (server/specs/M5-finding-dismissal.md)
Depends on: M1 severity filter (client/specs/M1-severity-filter.md)

## Problem and user
A studio user reviewing a PR sees every finding the agent produced, including
ones they already judged as noise. There is no way to hide a finding, so the
list grows on every re-run and real issues get lost. Reviewers asked for this
after M4, when blast-radius findings doubled the list length.

## Glossary
- **Dismissed finding**: a finding the user marked as not relevant for this PR;
  it is kept, not deleted, and can be restored.

## Goals / Non-goals
**Goals**
- G-1 A user can hide a finding from the PR findings list and restore it.
**Non-goals**
- NG-1 Teaching the agent from dismissals (owned by M7, feedback loop).
- NG-2 Dismissing across PRs or repos.

## User stories
- US-1 (must) As a studio user, I want to dismiss a finding, so that the list
  shows only findings I still need to act on.
- US-2 (should) As a studio user, I want to see and restore dismissed findings,
  so that a mistaken dismissal is not lost.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN the user dismisses a finding on the PR
  findings list, the studio shall remove it from the list within 300 ms. [verify: rtl · list without the finding]
- AC-2 (US-1, must, event-driven) WHEN a finding is dismissed, the studio shall
  show an "Undo" action for 8 s, paused while it has hover or focus. [verify: rtl]
- AC-3 (US-1, must, unwanted) IF the dismissal request fails, THEN the studio
  shall show the finding again and an error message naming the failure. [verify: rtl · 500 response]
- AC-4 (US-2, should, state-driven) WHILE "Show dismissed" is on, the studio
  shall list dismissed findings marked as dismissed. [verify: rtl]
- AC-5 (US-2, should, event-driven) WHEN the user restores a dismissed finding,
  the studio shall return it to the active list. [verify: e2e · 04-pr-findings]
- AC-6 (US-1, must, event-driven) WHEN the agent re-runs on the PR, the studio
  shall keep previously dismissed findings hidden. [verify: e2e · 04-pr-findings re-run]

## Edge cases
- EC-1 Double click on "Dismiss" → AC-1 (one request; idempotent on the server, SPEC-06 AC-4)
- EC-2 Finding deleted by a re-run while "Undo" is shown → open (Q-1)

## Non-functional requirements
- NFR-1 (accessibility) "Dismiss", "Undo" and "Show dismissed" are reachable and
  operable by keyboard and have accessible names. [verify: rtl]

## Dependencies and rollout
Needs SPEC-06 (dismiss endpoint). No flag: existing findings start as active.

## Affected e2e flows
- `e2e/specs/04-pr-findings.flow.json`: a dismiss → undo step.

## Inputs and provenance
| Input | Comes from | Trusted? |
|---|---|---|
| Findings list | `GET /pulls/:id/findings` (SPEC-06) | server data, rendered text is untrusted |
| Design | `designs/m5-dismiss.png` (frame "Findings / dismissed") | — |

## Untrusted inputs
Finding text comes from LLM output: already escaped per M1 rules; this feature
adds no new input. none (reason: only a finding ID is sent).

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | rtl | EC-1 | NFR-1 | design `m5-dismiss.png` "Findings / dismissed" |
| US-1 | AC-2 | must | rtl | — | NFR-1 | P-1 undo instead of confirm (accepted) |
| US-1 | AC-3 | must | rtl | — | — | ux-design-review error state |
| US-2 | AC-4 | should | rtl | — | NFR-1 | design `m5-dismiss.png` "Show dismissed" |
| US-2 | AC-5 | should | e2e · 04-pr-findings | — | — | design |
| US-1 | AC-6 | must | e2e · 04-pr-findings | — | — | issue: list grows on every re-run |
| — | — | — | — | EC-2 | — | open Q-1 |

## Open questions
- Q-1 (non-blocking) What happens to "Undo" when a re-run deletes the finding?
  (raised 2026-12-18) — options: A) hide Undo, B) show "finding no longer
  exists" — recommended: A
```

## Bad → good acceptance criteria

| Bad | Why | Good |
|---|---|---|
| The system should load findings fast. | vague word, no unit, "the system", no pattern keyword | AC-n (US-1, must, event-driven) WHEN the user opens the PR findings tab, the studio shall show the first 50 findings within 1 s on the seeded dev DB. [verify: e2e] |
| WHEN the user clicks Save, the studio shall save the settings and show a toast. | two `shall`s in one | AC-a … shall store the settings. [verify: route-inject] · AC-b … shall show a confirmation message. [verify: rtl] |
| The API shall insert a row into `finding_dismissals`. | implementation (table name) | WHEN a dismiss request for a finding arrives, the API shall return the finding with `dismissed: true`. [verify: route-inject] |
| The studio shall handle errors properly. | untestable | IF the findings request fails, THEN the studio shall show an error message with a "Retry" action. [verify: rtl] |
| IF the diff is huge, THEN reviewer-core shall truncate it. | no threshold, no observable outcome | IF a diff exceeds 5 000 changed lines, THEN reviewer-core shall review the first 5 000 and report `truncated: true`. [verify: unit] |
| WHEN the user is on the settings page and the key is missing… | WHILE written as WHEN, mixed order | WHILE no LLM API key is configured, WHEN the user starts a review, the studio shall show a link to Settings instead of running. [verify: rtl] |
