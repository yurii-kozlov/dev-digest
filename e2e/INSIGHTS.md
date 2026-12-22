# Insights — e2e

Verified, non-obvious lessons for agents and humans. Maintained by the `engineering-insights` skill.
Entry: `` - YYYY-MM-DD · trigger · rule — why · `evidence` `` (path + symbol, no line numbers; max 2 lines). Append-only, newest at the bottom of each section.
To correct an entry, append a new one with `(supersedes YYYY-MM-DD)` and prefix the old one with `[SUPERSEDED]`.

## What Works
<!-- Approaches that solved a problem where the default way fails or is worse. -->
- 2026-12-22 · browser flows were needed while the dev server was using client/.next · run them from a copy of the repo outside the project, with own ports and container —
  set `pnpm_config_verify_deps_before_run=false`, or pnpm tries to reinstall the copied packages · `scripts/e2e.sh`

## What Doesn't Work
<!-- Dead ends and antipatterns. Always state the alternative. The most valuable section. -->
- 2026-12-22 · port 3100 was held by an unrelated program · do not run scripts/e2e.sh before checking its ports, because its cleanup kills whatever listens on them —
  set free E2E_WEB_PORT, E2E_API_PORT and E2E_PG_PORT plus an own E2E_PG_CONTAINER · `scripts/e2e.sh kill_tree`

## Codebase Patterns
<!-- Conventions and architectural decisions with their reason, not documented elsewhere. -->

## Tool & Library Notes
<!-- Quirks of our pinned dependencies, CLIs, and setup. -->

## Recurring Errors & Fixes
<!-- Start with the exact error text in backticks, then the cause and the fix. -->

## Session Notes
<!-- One dated line per substantial session: goal · outcome · open end. Keep the last 10. -->

## Open Questions
<!-- Unverified hypotheses and unexplained behaviour. Move them out once confirmed. -->
