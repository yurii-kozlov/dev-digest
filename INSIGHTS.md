# Insights — repo root (cross-package, scripts, infra)

Verified, non-obvious lessons for agents and humans. Maintained by the `engineering-insights` skill.
Entry: `` - YYYY-MM-DD · trigger · rule — why · `evidence` `` (path + symbol, no line numbers; max 2 lines). Append-only, newest at the bottom of each section.
To correct an entry, append a new one with `(supersedes YYYY-MM-DD)` and prefix the old one with `[SUPERSEDED]`.

## What Works
<!-- Approaches that solved a problem where the default way fails or is worse. -->

## What Doesn't Work
<!-- Dead ends and antipatterns. Always state the alternative. The most valuable section. -->
- 2026-12-18 · implementer/planner prompts said "load stack skills with Skill on demand" but `tools:` lacked `Skill` · a subagent `tools:` list is an allowlist, so an unlisted Skill tool is simply absent and only `skills:` preloads arrive — add `Skill` to `tools:` whenever a prompt relies on on-demand skills · `.claude/agents/implementer.md` frontmatter
- 2026-12-21 · /implement M5 without --tests: plan-verifier said PASS (tests deferred) in round 3, then writing the tests surfaced 6 bugs and 10 spec gaps · deferred tests hide real defects —
  pass --tests for features with concurrency, filesystem or a11y ACs, or run test-writer before the last verify round · `.claude/skills/implement/SKILL.md S3`

## Codebase Patterns
<!-- Conventions and architectural decisions with their reason, not documented elsewhere. -->
- 2026-12-02 · M2 skills preview must equal the prompt · the `### Skill:` block format lives twice: `reviewer-core/src/prompt.ts renderSkillBlock` (prompt) and `client/src/lib/skills.ts renderSkillBlock` (Preview tab) — client cannot import reviewer-core, so change both together · `client/src/lib/skills.test.ts`
- 2026-12-12 · adding the mcp/ package · package lists are hard-coded in three places — update scripts/verify-all.sh, pr-self-review PACKAGES/TOOLCHAIN and engineering-insights MODULES together, or checks/insights silently skip the new package
  · `.claude/skills/pr-self-review/scripts/self-review.mjs` `PACKAGES`, `.claude/skills/engineering-insights/scripts/insights.mjs` `MODULES`
- 2026-12-18 · spec-creator write scope · enforced by a subagent-scoped PreToolUse hook in its frontmatter (`hooks:`), not settings.json — it fires only while that subagent runs; project subagent hooks need the workspace trust dialog accepted (not in `-p`) · `.claude/hooks/spec-scope-guard.mjs`

## Tool & Library Notes
<!-- Quirks of our pinned dependencies, CLIs, and setup. -->
- 2026-12-18 · counting tokens from Claude Code transcripts (~/.claude/projects/<key>/<session>.jsonl, <session>/subagents/agent-*.jsonl) · one API response is written as several assistant lines (one per content block), each repeating the same usage — de-duplicate by message.id, or tokens come out >2x (393 lines vs 169 ids) · `.claude/skills/workflow-retro/scripts/collect.py` analyse_transcript

## Recurring Errors & Fixes
<!-- Start with the exact error text in backticks, then the cause and the fix. -->
- [SUPERSEDED] 2026-11-22 · `password authentication failed for user "devdigest"` (28P01) from dev.sh migrate on macOS · a native Postgres (e.g. /Library/PostgreSQL/17, LaunchDaemon postgresL-17) on *:5432 shadows the container — find it with netstat (lsof w/o sudo shows nothing), stop it via launchctl bootout · `netstat -anv -p tcp | grep "\.5432 .*LISTEN"`
- 2026-11-22 · `password authentication failed for user "devdigest"` (28P01) from dev.sh migrate on macOS · a native Postgres (e.g. /Library/PostgreSQL/17, LaunchDaemon postgresql-17) on *:5432 shadows the container — find it with netstat (lsof w/o sudo shows nothing), stop it via launchctl bootout (supersedes 2026-11-22) · `netstat -anv -p tcp | grep "\.5432 .*LISTEN"`
- 2026-11-22 · `ECONNREFUSED 127.0.0.1:5432` right after stopping a conflicting host Postgres · Docker Desktop silently failed to bind the port while it was taken, yet `docker ps` still shows 127.0.0.1:5432->5432 — run `docker compose restart postgres` to re-bind · `docker-compose.yml` postgres.ports

## Session Notes
<!-- One dated line per substantial session: goal · outcome · open end. Keep the last 10. -->
- 2026-11-22 · dev.sh migrate failed (28P01, then ECONNREFUSED) · root cause: native Postgres 17 on :5432; stopped it + restarted container; migrations apply · none
- 2026-12-18 · spec-creator hardening · added spec-writing + ux-design-review skills, scope-guard hook (7 tests), AC priority/[verify] tags · hook not yet exercised in a live subagent run
- 2026-12-18 · SDD agent workflow audit · fixed Skill/mcp/spec-owner inconsistencies, added verify-all.sh --quick (vitest related), reordered arch-review before test-writer, /code-review for bugs · token savings not yet measured on a real milestone
- 2026-12-18 · /workflow-retro skill · transcript collector (tokens, cost, timeline, duplication, reviewer precision, model candidates, version hashes), ## Retro in all agents, /implement S7 writes history.jsonl · LLM analysis half not yet run on a real /implement
- 2026-12-21 · M5 Project Context via /implement (5 specs, 18 steps, 5 verify rounds, tests written late) · all checks green on d309f39; *.it/e2e not run (no Docker) · debt: B-35/36/37, focus trap, timed tests, refresh-vs-resync doc staleness
- 2026-12-22 · M5 Onboarding Generator via /implement --tests --it (SPEC-06, SPEC-07; 3 verify rounds) · all 17 checks and 13/13 browser flows green on 37adce4 · open: one tour with a real model, D-1 to D-4 follow-ups
- 2026-12-22 · M5 PR Brief via /implement --tests --it (SPEC-08, SPEC-09; 3 verify rounds) · all checks and 14/14 browser flows green, B-1 to B-7 fixed · open: a brief from a real model, manual contrast / 320 px / focus checks

## Open Questions
<!-- Unverified hypotheses and unexplained behaviour. Move them out once confirmed. -->
