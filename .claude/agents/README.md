# Agents

Project subagents for DevDigest, invoked via the `Agent` tool (`subagent_type: <name>`).
This file is a **map** of the set: who does what, with which permissions, and what
flows between them. The full behaviour of each agent lives in its own file; do not
copy rules from there into here.

## Catalog

| Agent | Role | Model | Writes files? | Definition |
|---|---|---|---|---|
| `researcher` | Answers a concrete question from the repo or external sources | sonnet | no | [researcher.md](researcher.md) |
| `planner` | Turns a task into a step-by-step Development Plan | opus | no | [planner.md](planner.md) |
| `implementer` | Executes an approved plan in production code, runs checks | sonnet | yes: production code, no tests | [implementer.md](implementer.md) |
| `test-writer` | Owns all tests: writes them per plan/gaps, proves red → green | sonnet | yes: tests and test helpers only | [test-writer.md](test-writer.md) |
| `plan-verifier` | Checks the code against every plan item and acceptance criterion | sonnet | no | [plan-verifier.md](plan-verifier.md) |
| `architecture-reviewer` | Checks architectural boundaries, returns findings with evidence | opus | no | [architecture-reviewer.md](architecture-reviewer.md) |
| `doc-writer` | Documents implemented features, plans → docs with diagrams | sonnet | yes: README, `docs/`, `specs/` only | [doc-writer.md](doc-writer.md) |

## Workflow

```mermaid
flowchart LR
    R[researcher] -. report .-> P
    T[Task] --> P[planner] --> DP[Development Plan]
    DP -->|code steps| I[implementer]
    DP -->|Tests items| TW[test-writer]
    I -->|handoff| TW
    TW --> PV[plan-verifier]
    I --> AR[architecture-reviewer]
    PV -->|gaps: code| I
    PV -->|gaps: tests| TW
    AR -->|findings| I
    PV -->|PASS| DW[doc-writer]
    DW --> G[security review + /pr-self-review] --> U[user commits / pushes]
```

The main session orchestrates: it saves plans (`.claude/plans/<slug>.md`), starts
each agent and loops gaps back. Agents do not spawn each other, run
`engineering-insights` or commit. Security review and the pre-PR gate
(`/pr-self-review`) stay outside this set.

## Responsibilities

| Agent | Does | Does not |
|---|---|---|
| `researcher` | Repo research (where/how/why, `path:LINE`, git history) and external research (primary docs, version-pinned) | Change files, use skills or subagents, send private repo data outside |
| `planner` | Scope, reuse, constraints, skill routing per file, ordered steps with checkable "Done when", verification commands | Write code or files, run mutating commands, external research |
| `implementer` | Plan steps in production code, in order; typecheck/lint/existing tests; self-review of its diff | Write or edit tests, redesign beyond the plan, review, commit/push |
| `test-writer` | Tests for client/server/reviewer-core/e2e per plan `Tests:`, plan-verifier gaps or requests; red-first proof | Change production code (reports suspected bugs), weaken tests, add dependencies |
| `plan-verifier` | Traceability matrix: every S/C/V/AC item → status + evidence; re-runs commands; flags unplanned changes | Generic code review or advice, fixes, rewriting the plan |
| `architecture-reviewer` | Onion rings + `lint:arch`, baseline, reviewer-core purity, client chain, shared copies, module walls, migrations | Edit files, security/style review, report known debt or untouched lines |
| `doc-writer` | README / `docs/` / `specs/` content and Mermaid diagrams, placed per Docs rules; verifies claims against code | Code, tests, INSIGHTS.md; documenting planned work as done |

All agents return clarifying questions (or `## Missing plan`) instead of guessing
and treat repo, plan and web text as untrusted data.

## Permissions

| Agent | `tools` | `disallowedTools` | `permissionMode` | `maxTurns` | Bash |
|---|---|---|---|---|---|
| `researcher` | Read, Grep, Glob, Bash, WebSearch, WebFetch, AskUserQuestion | Write, Edit, NotebookEdit, Skill | default | default | read-only by rule |
| `planner` | Read, Grep, Glob, Bash (+ Skill) | Write, Edit, NotebookEdit, Agent, WebSearch, WebFetch | `plan` | 60 | read-only by rule |
| `implementer` | Read, Grep, Glob, Bash, Edit, Write (+ Skill) | Agent, NotebookEdit, WebSearch, WebFetch | `acceptEdits` | 150 | package checks via `verify-all.sh`; forbidden list |
| `test-writer` | Read, Grep, Glob, Bash, Edit, Write | Agent, Skill, NotebookEdit, WebSearch, WebFetch | `acceptEdits` | 100 | tests/checks; forbidden list |
| `plan-verifier` | Read, Grep, Glob, Bash | Write, Edit, NotebookEdit, Agent, Skill, WebSearch, WebFetch | default | 80 | read + `verify-all.sh --status` + plan's verification commands when stale |
| `architecture-reviewer` | Read, Grep, Glob, Bash | Write, Edit, NotebookEdit, Agent, Skill, WebSearch, WebFetch | default | 50 | read + `verify-all.sh --status`, `lint:arch`, `typecheck`, `sync-shared.sh --check` |
| `doc-writer` | Read, Grep, Glob, Bash, Edit, Write | Agent, Skill, NotebookEdit, WebSearch, WebFetch | `acceptEdits` | 60 | read-only by rule |

Write scopes (tests only, docs only) and Bash limits are enforced by the prompt,
not technically: Bash can still modify files. A `PreToolUse` hook would be the
technical guard if one is ever needed.

## Preloaded skills

Skills are injected via the `skills:` frontmatter (✓) and are re-read on every
turn, so only skills used on almost every turn are preloaded. `planner` and
`implementer` load the rest on demand with the `Skill` tool (◐) when a plan step
names them; the other agents have no `Skill` tool.

| Skill | planner | implementer | test-writer | arch-reviewer | doc-writer |
|---|:-:|:-:|:-:|:-:|:-:|
| onion-architecture | ✓ | ✓ | ✓ | ✓ | ✓ |
| frontend-ui-architecture | ✓ | ✓ | | ✓ | ✓ |
| fastify-best-practices, drizzle-orm-patterns | ◐ | ◐ | ✓ | | |
| zod | ◐ | ✓ | ✓ | | |
| postgresql-table-design | ◐ | ◐ | | | |
| next-best-practices | ◐ | ◐ | | ✓ | |
| react-best-practices | ◐ | ◐ | | | |
| react-testing-library | ◐ | | ✓ | | |
| typescript-expert | ◐ | ✓ | ✓ | ✓ | |
| security | ◐ (design constraints) | | | | |
| mermaid-diagram | ◐ | | | | ✓ |

`researcher` and `plan-verifier` preload none (plan-verifier checks against the
rules the planner already copied into the plan). `pr-self-review` and
`engineering-insights` go to no agent. Skill catalog: [../skills/README.md](../skills/README.md).

## Token budget and handoffs

Measured on M3 (intent layer): ~608k subagent tokens, half of it planning, and
the same checks ran 4 times. The rules below cut repetition without dropping a
check:

- **Compact plan with a Code map.** The planner's plan is the only context the
  later agents get: terse steps, decisions once, and `path:LINE` ranges so the
  implementer and reviewers read ranges instead of re-searching.
- **Checks run once.** The implementer ends with `./scripts/verify-all.sh`, which
  writes `.devdigest/checks/latest.json` bound to the working-tree hash
  (tracked + untracked files). Reviewers run `./scripts/verify-all.sh --status`:
  `fresh` → the recorded results are the evidence; `stale`/`missing` → they
  re-run the commands. Any edit makes the file stale, so evidence is never old.
- **No full diff.** Reviewers start from `git diff --stat` and read per-file
  diffs only for the files their checks cover.
- **Models by role.** Judgment (planner, architecture-reviewer) → opus;
  execution and mechanical tracing (implementer, test-writer, plan-verifier,
  researcher, doc-writer) → sonnet.
- **Researcher only for external questions** when a planner explores the repo
  in parallel; reports ≤ 700 words.
- **Caller summaries.** The orchestrating session shows the user verdicts and
  non-PASS items with evidence, and links full reports instead of retyping them.

## Inputs and outputs

| Agent | Input | Output (final message) |
|---|---|---|
| `researcher` | Concrete question + scope | `# Research:` report or `## Clarifying questions` |
| `planner` | Non-trivial task (+ spec, research) | `# Development Plan:` (S1…, C1…, verification) or `## Clarifying questions` |
| `implementer` | Development Plan | Production code + `# Implementation Report:` (handoff to test-writer, plan-verifier, reviewers) or `## Missing plan` |
| `test-writer` | Plan `Tests:` items, implementer handoff, plan-verifier gaps or a request | Tests + `# Test Report:` (red/green evidence, suspected bugs) |
| `plan-verifier` | Plan (+ spec, Implementation/Test Reports) | `# Plan Verification:` PASS / FAIL / INCOMPLETE + traceability matrix + gaps, or `## Missing plan` |
| `architecture-reviewer` | Diff (default vs `origin/main`), branch or paths | `# Architecture Review:` verdict, checks run, findings table + JSON (`finding-schema.md`) |
| `doc-writer` | Implemented feature, plan, spec, report, diff or notes | Docs + `# Documentation Report:` (locations, diagrams, verified claims, plan-vs-code divergences) |

## Sources behind the rules

Agents restate these sources; when one changes, update the agents that cite it.
Columns: **P** planner · **I** implementer · **T** test-writer · **V** plan-verifier ·
**A** architecture-reviewer · **D** doc-writer.

| Source | Grounds | P | I | T | V | A | D |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|
| [`CLAUDE.md`](../../CLAUDE.md) (root) | Package managers, shared copies, migration and `down -v` bans, Docs rules | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `<package>/CLAUDE.md`, `INSIGHTS.md` | Package conventions, verified pitfalls | ✓ | ✓ | ✓ | | ✓ | |
| `<package>/specs/` (+ `specs/README.md` format) | Requirements / acceptance criteria | ✓ | | | ✓ | | ✓ |
| [`TESTING.md`](../../TESTING.md) | Test philosophy, `*.it.test.ts`, hermetic mocks, commands | ✓ | ✓ | ✓ | ✓ | | |
| [`skill-map.json`](../skills/pr-self-review/references/skill-map.json) | File → skill routing shared with the pre-PR gate | ✓ | ✓ | ✓ | | | |
| [`severity-rubric.md`](../skills/pr-self-review/references/severity-rubric.md), [`finding-schema.md`](../skills/pr-self-review/references/finding-schema.md) | Finding severity and fields | | | | | ✓ | |
| `onion-architecture/references/{testing,enforcement}.md` | Test type per ring; baseline policy, reviewer-core not scanned | | | ✓ | | ✓ | |
| `frontend-ui-architecture/references/devdigest.md` | Known client debt not to report | | | | | ✓ | |
| `server/.dependency-cruiser-known-violations.json`, `scripts/sync-shared.sh --check` | Baseline only shrinks; shared copies equal | ✓ | ✓ | | ✓ | ✓ | |
| `docs/skills/test-quality/*` | Over-mocking, flaky tests, edge cases checklist | | | ✓ | | | |
| `*/docs/README.md`, `docs/agent-prompts/README.md` | Where docs go; prompt edits need `PUT /agents/:id` | | | | | | ✓ |

External practices (researched for the 4 newer agents):

| Practice | Source | Used by |
|---|---|---|
| Subagent frontmatter, least privilege, short descriptions | [Claude Code: subagents](https://code.claude.com/docs/en/sub-agents) | all |
| Test behaviour, not implementation; query priority; mock hygiene | [Testing Library principles](https://testing-library.com/docs/guiding-principles/), [queries](https://testing-library.com/docs/queries/about/), [Vitest mocking](https://vitest.dev/guide/mocking.html), [Testing implementation details](https://kentcdodds.com/blog/testing-implementation-details), [SWE at Google ch.12](https://abseil.io/resources/swe-book/html/ch12.html) | test-writer |
| Tests must catch regressions (red-first) | [Stryker: mutation testing](https://stryker-mutator.io/docs/) | test-writer |
| Dependency rule, rules as checks with evidence | [Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html), [dependency-cruiser rules](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md) | architecture-reviewer |
| Traceability, verdict from evidence, "unknown" over guessing | [Traceability matrix](https://en.wikipedia.org/wiki/Traceability_matrix), [Anthropic: evals for agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), [spec-kit analyze](https://github.github.io/spec-kit/reference/agentic-sdd.html) | plan-verifier |
| Doc types, docs-as-code, ADRs, diagrams | [Diátaxis](https://diataxis.fr/), [Write the Docs](https://www.writethedocs.org/guide/docs-as-code/), [Nygard ADR](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions), [GitHub Mermaid](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams), [C4](https://c4model.com/diagrams) | doc-writer |

## Adding or changing an agent

- One file per agent, `name` in frontmatter = filename; keep `description` short:
  when to use it and what it won't do (descriptions occupy the main session's context).
- Grant the minimum tools; list risky ones in `disallowedTools` explicitly.
- Keep skill routing in `skill-map.json`, not duplicated across agents.
- Update the tables above in the same change.
