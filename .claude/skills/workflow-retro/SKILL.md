---
name: workflow-retro
description: "Retrospective of a multi-agent workflow run (/implement, /pr-self-review, spec-creator → planner chains, any session that spawned subagents): hard metrics from the session transcripts (tokens and API-equivalent cost per agent and in total, agents launched, launch order, parallelism, duration, tool errors, files and commands duplicated across agents, reviewer precision, cheaper-model candidates, agent/skill versions) plus a qualitative review of each agent from its own Retro section (what was hard, easy, duplicated, missed) and concrete proposals for the agents, skills and prompts. Use when the user types /workflow-retro, or asks how a workflow/agents run went, what it cost, or what to improve in the agents."
disable-model-invocation: true
argument-hint: "[latest | <session-id> ...] [--since <ISO>] [--until <ISO>] [--slug <name>]"
metadata:
  version: "0.2.0"
  updated: "2026-12-18"
---

# /workflow-retro — how did the workflow run go?

Two layers, never mixed up:
- **Facts** come only from `scripts/collect.py` (transcripts on disk). Never estimate a
  number yourself; if the script cannot give it, write "n/a".
- **Judgements** (difficulties, misses, proposals) come from you and must cite evidence:
  agent `#N`, a tool error, a finding id, a file path. Mark guesses as *inferred*.

## Arguments (`$ARGUMENTS`)

| Token | Meaning |
|---|---|
| none / `latest` | the current session (the newest transcript of this project) |
| `<session-id> …` | one or more sessions (a workflow resumed in a new chat = several ids) |
| `--since` / `--until <ISO>` | limit to the workflow's time window (a long chat holds more than one run) |
| `--slug <name>` | an `/implement` slug: sessions, `--since` and `--state` come from `.devdigest/implement/<slug>/state.json`. Otherwise the report name; default `session-<id8>` |

Run right after the workflow, in the same chat, so the session is still `latest` and you
remember what the user corrected.

## Steps

### 1. Collect

```bash
OUT=.devdigest/retros/$(date +%F)-<slug>
python3 .claude/skills/workflow-retro/scripts/collect.py <sessions> [--since …] [--until …] \
  [--state .devdigest/implement/<slug>/state.json] --out $OUT/metrics.json \
  [--history .devdigest/retros/history.jsonl --slug <slug>]
```

- Pass `--history` only if `history.jsonl` has no line with this slug and these sessions
  yet (`/implement` S7 already writes one).
- stdout = `summary` + `timeline`; the full file has per-agent blocks. Read one agent with
  `… --agent N` (same session args). **Do not** read `metrics.json` or raw transcripts
  whole: they are large. To look at one moment, `grep` the agent's transcript (`file` in its block).
- `summary.tokens_*.unpriced_requests > 0`, or `summary.pricing.guessed_models` not empty
  (priced as an older version, so the cost is wrong) → a model is missing from
  `references/pricing.json`. Say so; update the file only from the source page it names.

### 2. Workflow artifacts (if present)

- `/implement`: `.devdigest/implement/<slug>/state.json`: rounds, findings with
  source/status/round, deferred, deviations, log (escalations G).
- `/pr-self-review`: `.devdigest/self-review/run/` findings and verdict.
- The plan (`.claude/plans/<slug>.md`) and the spec, to judge misses against "Done when"/AC.

### 3. Analyse

Go through [references/signals.md](references/signals.md). Minimum per run:
1. **Cost**: tokens and `cost_usd` (total / main / agents / per agent type); the top 3
   agents by cost; cache-read share; `token_outliers`.
2. **Flow**: launch order, what ran in parallel, what was serial but could be parallel
   (or the other way), idle gaps, fix rounds per loop.
3. **Per agent** (every agent with errors, outliers, and one representative per type):
   `--agent N` → `self_retro` first (the agent's own account), then final report, errors,
   repeated/failed commands, files read. Check the self-retro against the facts: an agent
   that says "none" but has repeated failed commands is itself a finding.
   Write down: hard, easy, duplicated, missed (a finding a *later* stage caught that this
   agent's scope covered, a plan item plan-verifier marked FAIL/INCOMPLETE, an
   "Insight candidate" never acted on). `self_retros.missing` = agents that skipped it.
4. **Reviewers** (with `--state`): `summary.reviewers.by_source`: precision (share not
   `dropped`), downgrades, items found only in round ≥ 2. Low precision = noise to cut in
   that reviewer's prompt; items found late = a rule its first pass misses.
5. **Models**: `model_candidates`: list them with the repriced cost. Recommend a cheaper
   model only for a type where most runs qualify **and** the reports were good
   (precision ≥ 0.8, no misses traced to it). Otherwise say why not.
6. **Trend**: earlier lines of the same workflow in `history.jsonl`. When
   `versions.agents` / `versions.skills` hashes differ between two runs, attribute the change
   in cost, rounds or precision to that prompt edit (*inferred* if other things changed too).
7. **The user's corrections** in this chat: each is a gap in an agent or skill prompt.

### 4. Report

Write `$OUT/report.md` from [references/report-template.md](references/report-template.md).
Show the user the TL;DR, the agent table and the proposals; link the file.

### 5. Route the lessons

- **Agent/skill/prompt changes** (`.claude/agents/*.md`, `.claude/skills/*/`,
  `references/prompts.md`, a model in an agent's frontmatter): list them as proposals with
  the exact file and the text to add/change. **Apply none without the user's OK.** Ask
  once, as a list.
- **Project learnings** (a quirk in the code or tooling, not in an agent) → the
  `engineering-insights` skill, wrap-up mode.

## Rules

- Read-only for everything but `.devdigest/retros/`, plus the edits the user approves.
- Transcripts can hold secrets (env values, tokens in command output). Never copy raw
  tool output into the report; quote at most one line and redact anything secret-like.
- `tokens.total` includes `cache_read`, which costs far less than fresh input. Lead with
  `cost_usd` and `output`, so a big cached total does not read as waste.
- `cost_usd` is the API-equivalent price from `references/pricing.json` (date and source
  in `summary.pricing`). On a subscription it is not the bill: say so once in the report.
- A hook or permission error (for example "auto mode classifier gave no verdict") is an
  environment problem, not an agent mistake. Report it separately.
