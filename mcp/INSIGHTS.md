# Insights — mcp

Verified, non-obvious lessons for agents and humans. Maintained by the `engineering-insights` skill.
Entry: `` - YYYY-MM-DD · trigger · rule — why · `evidence` `` (path + symbol, no line numbers; max 2 lines). Append-only, newest at the bottom of each section.
To correct an entry, append a new one with `(supersedes YYYY-MM-DD)` and prefix the old one with `[SUPERSEDED]`.

## What Works
<!-- Approaches that solved a problem where the default way fails or is worse. -->

## What Doesn't Work
<!-- Dead ends and antipatterns. Always state the alternative. The most valuable section. -->

## Codebase Patterns
<!-- Conventions and architectural decisions with their reason, not documented elsewhere. -->

## Tool & Library Notes
<!-- Quirks of our pinned dependencies, CLIs, and setup. -->
- 2026-12-13 · MCP UI schema check warned "`type` is an array" on summary/cost_usd/suggestion · SDK 1.32.2 Zod v3 path (zod-to-json-schema) turns check-less `.nullable()`/`.nullish()` into `type:[x,"null"]`,
  rejected by single-type clients — add a no-op check (`.min(0)`, `.finite()`) to get `anyOf` · `src/tools/schemas.ts RunResult`, test "uses no array `type`"

## Recurring Errors & Fixes
<!-- Start with the exact error text in backticks, then the cause and the fix. -->
