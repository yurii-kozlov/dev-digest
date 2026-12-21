# Workflow retro: <slug>

Date · sessions `<id8>, …` · window `<since> → <until>` · workflow `<"/implement" | "/pr-self-review" | …>`

## TL;DR
- 3–5 bullets: cost, the main problem, the main win, the top proposal.

## Numbers
| Metric | Value |
|---|---|
| Wall clock | |
| Agents launched (max depth) | |
| API-equivalent cost (main · agents), pricing as of `<checked>` | |
| Tokens total (input · cache write · cache read · output) | |
| Main session vs agents | |
| Tool errors (env / agent) | |
| Fix rounds (arch · verify) | |

## Timeline
Ordered by start. `∥` = ran in parallel with.

| # | Agent | Model | Task | Parent | Duration | Cost | Tokens (out) | Errors | Retro | ∥ |
|---|---|---|---|---|---|---|---|---|---|---|

Optional: a Mermaid `gantt` of the same rows when there are > 6 agents.

## Per agent
One block per agent type (or per agent, if it stood out):

### <agent-type> (#N, …)
- **Hard:** … (evidence)
- **Easy:** …
- **Duplicated:** …
- **Missed:** …
- **Its own retro says:** … (agrees / contradicts the facts)

## Duplication across agents
Files and commands from `duplicate_reads` / `duplicate_commands` that matter, and the fix.

## Reviewers
| Source | Reported | Dropped | Downgraded | Round ≥ 2 | Precision |
|---|---|---|---|---|---|

## Model fit
Candidates for a cheaper model, repriced cost, and the verdict (switch / keep, why).

## Environment issues
Hooks, permissions, missing services: not the agents' fault.

## Proposals
| # | Target file | Change | Expected effect | Evidence |
|---|---|---|---|---|
| P1 | `.claude/agents/<x>.md` | … | −N tokens / fewer rounds / catches X | #N, finding id |

## Trend
Compared with earlier runs of the same workflow (`history.jsonl`): cost, rounds, precision.
Agent/skill hashes that changed between them, and what that change did (*inferred*).
