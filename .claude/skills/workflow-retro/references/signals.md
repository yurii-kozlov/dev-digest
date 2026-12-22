# Signals: what to look for, and where

Each row: the signal, where it shows in `collect.py` output, and what it usually means.

## Cost

| Signal | Where | Usually means |
|---|---|---|
| One agent type takes most of the tokens | `summary.by_agent_type` | that stage is the lever; check it first |
| Agent > 2× the median tokens of its type | `timeline[].total_tokens` | it explored instead of executing, or got a vague prompt |
| High `peak_context` (> ~120k) | `agents[].tokens.peak_context` | whole files or big command output pulled into context; risk of compaction |
| `compactions > 0` | `main[].compactions`, `agents[].compactions` | context overflowed; details before it may be lost |
| One agent type takes most of the cost | `summary.by_agent_type[].cost_usd` | that stage is the lever, even when another type has more (cached) tokens |
| Main session ≫ agents | `tokens_main` vs `tokens_agents` | the orchestrator did the work itself or relays big agent reports |
| Big `result_chars` | `agents[].result_chars` | the agent returns too much to the orchestrator; ask for a shorter report |
| Big `spawn_prompt_chars` | `agents[].spawn_prompt_chars` | context is pasted into the prompt; a file path may do |

## Duplication

| Signal | Where | Usually means |
|---|---|---|
| Same file read by ≥ 3 agents | `summary.duplicate_reads` | put the shared part in the prompt once, or in a file the prompt names (rubrics, schemas) |
| Same command run by several agents | `summary.duplicate_commands` | checks re-run per agent; run them once and pass the result |
| Same file read twice by one agent | `agents[].files_read` (value > 1) | it lost the content (big context) or re-checked after an edit |
| An agent re-derives what a previous stage already reported | final reports of consecutive agents | the handoff prompt omits the previous report |

## Difficulty

| Signal | Where | Usually means |
|---|---|---|
| Tool errors | `agents[].errors` | split: env/hook/permission (not the agent's fault) vs wrong path/command (prompt or knowledge gap) |
| Same failing command more than once | `agents[].failed_commands` | the agent retried without changing anything: the prompt needs the right command |
| Many requests for a small task | `agents[].tokens.requests` vs scope | it searched for things the prompt could have named |
| `finished: false` | `summary.agents_unfinished` | killed, timed out or still running; its result is missing |
| Edits to the same file many times | `agents[].files_written` | trial and error; look for a failing check behind it |

## Misses (needs workflow artifacts)

| Signal | Where | Usually means |
|---|---|---|
| A finding fixed in round ≥ 2 | `state.json` `findings[].round` | round 1 of that reviewer, or the implementer, missed it |
| A code-review/verifier finding inside the architecture scope | findings by source | arch-review prompt/skill does not cover that rule |
| plan-verifier FAIL/INCOMPLETE | its report | the implementer skipped a "Done when" item; the plan or prompt was unclear |
| The user corrected the workflow | this chat | a rule is missing from an agent or skill: the strongest signal |
| "Insight candidates" never written to INSIGHTS.md | agent final reports | the close stage dropped them |

## Self-retro (the agents' `## Retro`)

| Signal | Where | Usually means |
|---|---|---|
| "Unclear in the prompt" | `agents[].self_retro` | the orchestrator prompt (`implement/references/prompts.md`) or the agent file needs that fact |
| "Found myself" with paths | `self_retro` vs the plan's Code map | the planner's Code map missed them |
| "Duplicated" | `self_retro` + `duplicate_reads` | the handoff re-sends or omits context |
| Same note from ≥ 2 runs of a type | across `self_retro` | a systematic gap, not noise: top proposal |
| "none" everywhere, but errors/retries in the facts | `self_retro` vs `errors`, `failed_commands` | the agent under-reports; trust the facts |
| `self_retros.missing` | summary | the agent skipped the section (old agent file, or a built-in type) |

## Reviewers (needs `--state`)

| Signal | Where | Usually means |
|---|---|---|
| precision < 0.7 | `reviewers.by_source[].precision` | noisy reviewer: tighten its rubric or scope |
| many `downgraded` | `by_source[].downgraded` | it over-grades severity: point it at the rubric |
| `found_in_round_2plus` > 0 | `by_source[]` | its first pass misses a rule, or the fix introduced the issue (check the fix diff) |
| `fixed_share` low with many `deferred` | `by_source[]` | it reports minors nobody wants: raise its threshold |

## Model fit

| Signal | Where | Usually means |
|---|---|---|
| Most runs of a type qualify | `model_candidates.by_type` | try the cheaper model on that type next run |
| A candidate whose findings were dropped or missed | candidates × reviewers / misses | keep the bigger model: cheap noise is not a saving |

## Easy (worth keeping)

Few requests, no errors, a short structured report, nothing re-done by a later stage.
Name what made it easy (precise prompt, named files, a single skill) so other prompts can copy it.
