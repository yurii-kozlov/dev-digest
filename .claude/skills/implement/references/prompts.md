# /implement agent prompts

Fill the `<…>` slots and send the prompt as it is. Each agent's own file holds its rules;
these prompts only pass inputs, scope and stage. Pass file paths, not file contents,
except reports and fix lists, which exist only in this chat.

## S1 — implementer (one per group)

```
Plan: .claude/plans/<slug>.md
steps: <S1–S3> (group <G1>)
Done before you: <G… done, their changed files | nothing>
Deviations so far: <list | none>
Notes from the user (how-only): <text | none>
Designs (visual reference for client steps): <paths/URLs | none>
Tests: <deferred — do not write tests; list Tests: items in the handoff | test-writer runs after you>
```

## S2 — architecture-reviewer, round 1

```
Scope: git diff $(git merge-base HEAD origin/main) + untracked files
Plan: .claude/plans/<slug>.md (use its Code map and "Handoff to reviewers")
Implementer handoff (areas worth a look): <bullets from the reports>
Known/accepted debt, do not report: <AR-ids + keys | none>
Evidence: ./scripts/verify-all.sh --status-quick first.
```

## S2 / S5 — architecture-reviewer, re-check round

```
Re-check round <r>. Do not re-review the whole feature.
1. For each finding below: resolved | still open, with evidence.
2. New findings: only in the fix diff `git diff <tree before> <tree after>` (files: <list>).
Open findings:
| ID | Severity | Key (rule@file) | File:line (old) | Fix asked |
|---|---|---|---|---|
<rows>
Known/accepted debt, do not report: <…>
```

## S2 / S5 — implementer, fix list

```
Fix list F<r> (<architecture review | verification> round <r>). Implement ONLY these items;
the plan is context (constraints C…, Code map), not work.
Plan: .claude/plans/<slug>.md
| ID | Severity | File:line | Rule / requirement | Evidence | Fix | Done when |
|---|---|---|---|---|---|---|
<rows>
For each fix, list what relied on the old behaviour (callers, UI states, other jobs) and check
it still works: stale cached data with an error, a second run at the same time, a missing or
half-written file, a killed process, a narrow window. Report this list per fix; a side effect
you cannot fix within the item is a finding to report, not to hide.
If a fix would change behaviour, an API or a plan Decision, or needs a dependency: do not do
it, report it as blocked with the reason.
```

## S3 — test-writer (only with --tests)

```
Plan: .claude/plans/<slug>.md — cover every step's Tests: item (AC-n in the test titles,
at its [verify: …] level).
Spec: <path(s)>
Implementer test handoffs: <bullets: S-n → behaviour; existing tests broken by intended changes>
Package scope of this run: <server | client | … | all>
```

Regression tests (S5, with --tests):

```
Bug list (one regression test per bug; it must FAIL now — expected, report it as
red (expected, B-n); the implementer fixes the code next):
| ID | File:line | Observed | Expected | Source |
|---|---|---|---|---|
```

## S5 — plan-verifier, round 1

```
Plan: .claude/plans/<slug>.md · Spec: <path(s)>
Tests: <deferred (no test-writer in this run) | written: <test report summary>>
Implementation reports: <per group: status, deviations, changed files>
Accepted by the user (count as deviation (reported)): <items | none>
Evidence: ./scripts/verify-all.sh --status (the full run was just done on this tree).
```

## S5 — plan-verifier, re-check round

```
Re-check round <r>. Tests: <deferred | written>.
Items met in round <r-1> stay met unless a file in their evidence changed:
`git diff --name-only <tree before> <tree after>` = <list>.
Re-verify: every not met / partially met / not verifiable item below, plus every met item
whose evidence file is in that list. Copy the rest as "met (round <r-1>)".
<previous matrix rows that are not met / partially met / not verifiable>
Rows that were `deviation` in an earlier round (keep the label): <IDs from state.deviation_rows | none>
```

## S6 — doc-writer

```
Feature implemented: spec <path(s)>, plan .claude/plans/<slug>.md
Changed files: <list from the reports>
Docs to update (from the plan): <list>
Report spec divergences; do not edit specs.
```
