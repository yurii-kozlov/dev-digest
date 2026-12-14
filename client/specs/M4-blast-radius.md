# M4 — Blast radius block (client)

Server side: [`server/specs/M4-blast-radius.md`](../../server/specs/M4-blast-radius.md).

## Goal
Show what a PR can break: changed symbols, who calls them, and the HTTP endpoints and cron jobs
reached, next to the Intent card on the Overview tab.

## Scope / Non-goals
**In scope**
- `BlastRadius` block in the Overview card grid, after `IntentCard`. Props `{prId, repoId, repoFullName, headSha}`
  (`OverviewTab` forwards them from the page).
- Layout: card with a `BLAST RADIUS` label; stat row (symbols, callers, endpoints, cron/jobs, bold numbers);
  segmented Tree | Graph toggle.
- Tree: one collapsible row per changed symbol with callers (chevron, code icon, `name()`, right-aligned
  "N callers"; first row expanded); callers as `↳ path/file.ts:LINE` links with a vertical guide line;
  endpoint chips (accent tint, globe icon) and cron chips (warn tint, clock icon).
- Graph: the **Graph** toggle opens a near-fullscreen modal (`BlastGraphModal`; Escape, × or backdrop
  closes it; focus moves to × and returns on close; page scroll is locked). Inside, a plain-SVG map with
  four columns — changed symbols → callers → endpoints → crons — one node per unique item, with
  "N SYMBOLS / N CALLERS / …" headers and a legend. Empty columns take no space. Callers show
  `name` + `file:line` and link to GitHub; each caller links only to the endpoints/crons of its own file
  (`BlastCaller.endpoints/crons`), falling back to the symbol's union for older payloads. Hovering or
  focusing a node highlights every path through it and dims the rest. The tree stays in the card.
- Tree caller rows show `file:line` as the link, followed by the muted caller function name.
- States: loading skeleton, error + retry, empty, degraded badge with reason and a Resync button
  (reuses `useResyncRepoIntel`; "resync started" note after success).
- Hook `src/lib/hooks/blast.ts` (`useBlastRadius`); strings in `messages/en/blast.json`.

**Non-goals**
- Auto refetch after a resync, Prior PRs, new dependencies (no graph library).

## API / contract changes
Uses `GET /pulls/:id/blast` (`BlastRadiusResponse`) and `POST /repos/:id/resync`.

## i18n keys (`blast.json`)
`title, loading, error, retry, empty, degraded.badge, degraded.{flag_off,index_failed,index_partial,repo_too_large,no_data},
resync, resyncStarted, endpointsLabel, cronsLabel, toggle, graph.legend.{symbol,caller,endpoint,cron}, noLink`
plus the existing `stat.*`, `view.*`, `callerCount`, `noDownstream`, `graph.*`.

## Acceptance criteria
- AC7 Stat row shows symbols, callers, endpoints, cron/jobs counts.
- AC8 Callers link to GitHub at the PR head sha via `githubBlobUrl` (`target=_blank rel="noopener noreferrer"`); plain text when the repo name is unknown.
- AC9 Empty state, degraded badge with reason, Resync button (disabled while pending).
- AC10 Tree rows collapse/expand; the Graph view renders from the same data.
- AC11 The block sits next to Intent on the Overview tab.
- Component → hook → `api.ts`; no hardcoded text; paths and symbols rendered as text only.

## Prior PRs touching these files
`PriorPrs` (inside the Blast radius card, below the tree): collapsed row with a History icon, title and
count badge; expanded, each merged PR shows `#N` (GitHub link), title, "author · merged Xd ago · N files
in common" and the overlapping files. States: loading, error + Retry, "no merged PRs", and "add a GitHub
token" when `github_connected` is false. Data: `usePrHistory` (`lib/hooks/pr-history.ts`, staleTime 10 min).
Strings: `blast.prior.*`.
