# Insights — client

Verified, non-obvious lessons for agents and humans. Maintained by the `engineering-insights` skill.
Entry: `` - YYYY-MM-DD · trigger · rule — why · `evidence` `` (path + symbol, no line numbers; max 2 lines). Append-only, newest at the bottom of each section.
To correct an entry, append a new one with `(supersedes YYYY-MM-DD)` and prefix the old one with `[SUPERSEDED]`.

## What Works
<!-- Approaches that solved a problem where the default way fails or is worse. -->

## What Doesn't Work
<!-- Dead ends and antipatterns. Always state the alternative. The most valuable section. -->
- 2026-12-09 · Smart Diff Core-group square rendered grey in the browser · `var(--info)` is grey (#6b7280) and `--sugg` equals `--accent` — use `--accent` for a blue marker and `--accent-text` for a second blue; check styles.css values, names mislead · `client/src/vendor/ui/styles.css`
- 2026-12-21 · attachment list save (queued optimistic TanStack mutation with `scope`) produced races in three review rounds (B-7, B-12, B-14/B-15) · refetches and failed edits poison the queued list —
  for an ordered-list PUT use a non-optimistic save, disable the controls while `isPending`, and set the cache from the response · `client/src/lib/hooks/project-context.ts useSetContextDocs`
- 2026-12-22 · the tour page showed progress forever after GET began to fail · TanStack Query keeps `data` through a failed refetch, so "has data" does not mean the latest read succeeded —
  check `error` first, and use `resetQueries` when the next view must come from a new read · `client/src/lib/hooks/onboarding.ts useResetOnboarding`

## Codebase Patterns
<!-- Conventions and architectural decisions with their reason, not documented elsewhere. -->

## Tool & Library Notes
<!-- Quirks of our pinned dependencies, CLIs, and setup. -->
- 2026-11-21 · RunHistory cost-line test failed on "9 119 tok" · RTL getByText normalizer collapses the thin-space ( ) thousands separator from formatTokenCount to a plain space — assert "9 119 tok", not the raw char · `client/src/lib/format-cost.ts formatTokenCount`
- 2026-12-04 · `Type "Pencil" is not assignable to IconName` · icons.tsx imports more lucide icons than the `Icon` registry exposes; only registry keys are valid IconName — use `Edit` for a pencil, or add the key to the registry · `client/src/vendor/ui/icons.tsx Icon`
- 2026-12-09 · component tests needed click/typing · `@testing-library/user-event` is not installed in client — use `fireEvent` (as FindingCard/SeverityFilter tests do); adding the dep needs approval · `client/package.json`
- 2026-12-22 · a page test clicked a Next Link and the address did not change · next/link cannot navigate in jsdom without the Next runtime —
  mock it with a plain anchor that calls the fake router, as this test does · `client/src/app/repos/[repoId]/pulls/[number]/page.test.tsx`

## Recurring Errors & Fixes
<!-- Start with the exact error text in backticks, then the cause and the fix. -->
- 2026-11-24 · `Module not found: Can't resolve './contracts/findings.js'` → 500 on every page after a runtime import of `Severity` · client must import `@devdigest/shared` types-only (`import type`) — Next webpack can't resolve the barrel's `.js` specifiers, while vitest + tsc stay green, so load a page to check; mirror needed values as a client const · `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/constants.ts SEVERITY_LEVELS`
- 2026-12-02 · `TypeError: Super expression must either be null or a function` on every page after adding a Server Component root not-found · the `@devdigest/ui` barrel pulls recharts class components into the RSC graph; vitest and next build stay green, only a real request fails — import UI primitives from Client Components only · `client/src/vendor/ui/index.ts`
- 2026-12-02 · `Cannot find module './vendor-chunks/recharts@…'` + dev server 404s `_next/static/chunks/main-app.js` after `pnpm build` · `next build` and a running `next dev` share `client/.next` and clobber each other — stop `pnpm dev` before building (or skip the build); restart dev with a fresh `.next` · `client/.next`
- 2026-12-04 · `TypeError: Cannot read properties of undefined (reading onSuccess)` from a mutate mock after the test passed its body · `beforeEach(() => fn.mockReset())` returns the mock, which Vitest runs as a teardown hook with no args —
  give beforeEach a block body · `client/src/app/repos/[repoId]/conventions/_components/ConventionsView/_components/CreateSkillModal/CreateSkillModal.test.tsx`

## Session Notes
<!-- One dated line per substantial session: goal · outcome · open end. Keep the last 10. -->
- 2026-11-21 · M1 cost badge: cost on PR list / timeline / trace stats / verdict banner (specs/M1-cost-badge.md) · done; not yet eyeballed in a browser with real runs
- 2026-11-24 · M1 severity counters + filter (specs/M1-severity-filter.md): SeverityFilter pills in FindingsPanel, counts = run totals, AND with hide-low · done; 71/71 tests, typecheck green, checked in browser (dark + light, PR #482) · demo video + PR by user
- 2026-12-02 · M2 Skills UI (specs/M2-skills.md): /skills master–detail (Config/Preview/Versions), Import drawer, agent Skills tab (DnD + ↑/↓), trace skill tokens · 102/102 tests, build green · not yet clicked through in a browser (dev server needed restart)
- 2026-12-04 · M2 Conventions page (specs/M2-conventions.md): /repos/[repoId]/conventions, cards + Create-skill modal, BodyEditor moved to components/skill-body-editor · 132/132 tests, clicked through in a browser with a real extraction · e2e flow 09 not run locally (agent-browser not installed)
- 2026-12-09 · Smart Diff on Files changed (role groups, Smart/Original toggle, finding dots + inline FindingCard via DiffFindingApi slot) · 172 client tests green, checked in a browser on PR #319 · open: latest-review-only semantics (server Open Questions)

## Open Questions
<!-- Unverified hypotheses and unexplained behaviour. Move them out once confirmed. -->
- 2026-11-24 · React warns `Updating a style property during rerender (borderColor) when a conflicting property is set (borderLeftColor)` whenever a FindingCard's focus changes (j/k, filter change) · noise in FindingsPanel tests, not from new code; fix = replace the `border` shorthand with per-side props · `FindingCard/styles.ts`
