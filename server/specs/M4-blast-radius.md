# M4 — Blast radius (server)

UI side: [`client/specs/M4-blast-radius.md`](../../client/specs/M4-blast-radius.md).
MCP side: [`mcp/specs/M4-mcp.md`](../../mcp/specs/M4-mcp.md) (`get_blast_radius`).

## Goal
`GET /pulls/:id/blast` returns the PR's blast-radius map (changed symbols, their callers with
`file:line`, affected HTTP endpoints and cron jobs) from the existing repo-intel index. No LLM,
no re-indexing: the route is a read over `repoIntel.getBlastRadius` and `repoIntel.getIndexState`.

## Scope / Non-goals
**In scope**
- Module `src/modules/blast/` (domain / application / infrastructure / http / index), onion layout.
- Pure mapper `buildBlastRadius(source, state)` from the repo-intel result to the shared `BlastRadiusResponse`.
- Degraded passthrough: the response says when the index is incomplete and why.

**Non-goals**
- Prior PRs block, `PrBrief.blast`, auto-refetch after a resync.
- repo-intel internals (the global caller cap, partial index reported as not degraded, the ripgrep
  fallback never reporting `flag_off`).

## API / contract changes
`@devdigest/shared` (`contracts/brief.ts`): `BlastDegradedReason` (`flag_off | index_failed |
index_partial | repo_too_large | no_data`) and `BlastRadiusResponse = BlastRadius.extend({ degraded,
reason? })`. `BlastRadius` is unchanged.

| Route | Result |
|---|---|
| `GET /pulls/:id/blast` | `BlastRadiusResponse`; 404 unknown PR or PR of another workspace |

## Decisions
- D1 `reason` uses `.optional()` (not nullish) so the MCP JSON schema stays portable.
- D2 `resolveDegradation(blast, state)`: index status `partial` gives `{degraded: true, reason: 'index_partial'}`;
  else when the result is degraded, `reason = state.degradedReason ?? blast.reason ?? 'no_data'`; else not degraded.
  `getBlastRadius` is called exactly once per request.
- D3 Callers are grouped by `viaSymbol`; a caller located in the declaring file of any changed symbol with that name is dropped.
- D4 Per group, endpoints and crons are the deduplicated union of `factsByFile[callerFile]` over the group's caller files; without `factsByFile` they are empty.
- D5 `downstream` holds the symbols with at least one caller, sorted by max caller rank desc, caller count desc, name asc.
  Callers are sorted by rank desc, file, line. `changed_symbols` keeps every symbol with the same comparator, zero-caller last.
- D6 `summary` is deterministic English from the counts, e.g. `3 changed symbols · 7 callers · 2 endpoints · 1 cron` (singular/plural).
- D7 A PR with no changed files returns an empty, non-degraded response without calling repo-intel.

## Acceptance criteria
- AC1 `GET /pulls/:id/blast` answers 200 and the body parses with `BlastRadiusResponse`.
- AC2 Unknown or foreign-workspace PR answers 404.
- AC3 `getBlastRadius` is called once; no LLM, no `indexRepo`/`refreshIndex`/JobRunner.
- AC4 Mapper: grouping, attribution via `factsByFile`, declaring-file drop, zero-caller symbols kept, rank order.
- AC5 Degraded passthrough; a `partial` index reports `index_partial`.
- AC6 Summary is deterministic.
- Every query is workspace-scoped; `pnpm lint:arch` passes with no baseline growth.

## Per-caller facts
Each `BlastCaller` carries optional `endpoints` / `crons` from `factsByFile[caller.file]` (omitted when
empty or when the fallback path has no facts), so the graph can draw caller → endpoint edges exactly.
`endpoints_affected` / `crons_affected` remain the per-symbol union.

## Caller cap (repo-intel change)
`MAX_CALLERS_PER_SYMBOL` (20, `repo-intel/constants.ts`) is applied **per changed symbol** by
`capCallersPerSymbol` in `repo-intel/service.ts`, on both the persistent and the fallback path.
Before, the persistent path sliced the whole PR's caller list to 20, so one busy symbol hid every
other symbol's callers (PR #275: 20 → 31 callers, 2 → 23 endpoints). This is a deliberate,
user-approved exception to "don't touch repo-intel internals"; covered by
`server/test/repo-intel-caller-cap.test.ts`.

## Prior PRs touching these files (`GET /pulls/:id/history`)
Module `server/src/modules/pr-history/`, response `PrHistoryResponse = PrHistory + github_connected`.
1. Pick the PR's changed files with the most churn (max 10).
2. GitHub: latest commits on the default branch per file (`listCommitShasForPath`, 10 per file).
3. Unique commits taken round-robin across files (max 25) → `listPullsForCommit`.
   For a fork, PRs of the parent repo are dropped (their numbers are meaningless here).
4. Keep merged PRs other than the current one; `files_overlap` = changed files they touched;
   rank by overlap, then most recent; max 10. `notes` = "touched N of the M changed files".
No GitHub token → `{ history: [], github_connected: false }` (not an error). GitHub failures →
502 `external_service_error`. ≈35 GitHub calls per request; the client caches for 10 minutes.
