# server — specs

Feature specs for milestone work in `server`. One file per feature: `M<N>-<slug>.md`
(e.g. `M1-cost-badge.md`). A feature that touches several packages has one spec per package,
with the same slug and `Related:` links between them.

## Format

New specs are written by the [`spec-creator`](../../.claude/agents/spec-creator.md)
agent. The template, EARS rules and lint checklist live in the
[`spec-writing`](../../.claude/skills/spec-writing/SKILL.md) skill (example spec in its
`examples.md`). Header: `Spec ID: SPEC-NN` (global across `server/`, `client/`,
`reviewer-core/`, `mcp/`) · `Status: draft | approved | implemented` · `Milestone` ·
`Author` · `Supersedes` · `Related` · `Depends on`. Sections: **Problem and user** ·
**Glossary** · **Goals / Non-goals** · **User stories** · **Acceptance criteria (EARS)** ·
**Edge cases** · **Non-functional requirements** · **Dependencies and rollout** ·
**Affected e2e flows** · **Inputs and provenance** · **Untrusted inputs** ·
**Traceability** · **Open questions**. Each AC carries an ID, a priority
(`must | should | could`) and a `[verify: <level> · <hint>]` tag; **Traceability**
maps every story, AC, edge case and NFR to its verify level and source.

Status: `draft` (spec-creator) → `approved` (the user) → `implemented` (the main
session, after plan-verifier PASS; update the index row too). Approved and implemented
specs are not edited: a change is a new spec with `Supersedes:`.

**Legacy specs** (no `Spec ID:`) use the old sections **Goal** · **Scope / Non-goals** ·
**API / contract changes** · **Acceptance criteria**. They stay as they are.

## Index

| Spec ID | File | Status | Title |
|---|---|---|---|
| SPEC-01 | [M5-project-context.md](M5-project-context.md) | approved | Project Context (server) |
| SPEC-04 | [M5-project-context-catalog.md](M5-project-context-catalog.md) | approved | Project Context catalog (server) |
| SPEC-06 | [M5-onboarding-generator.md](M5-onboarding-generator.md) | approved | Onboarding Generator (server) |
| SPEC-08 | [M5-pr-brief.md](M5-pr-brief.md) | approved | PR Brief (server) |
| SPEC-10 | [M8-agent-performance.md](M8-agent-performance.md) | approved | Agent Performance (server) |
| SPEC-13 | [M8-stats-period.md](M8-stats-period.md) | approved | Period of agent figures (server) |
