# `repo-intel` — the codebase indexer

`repo-intel` reads a cloned repository **once on clone** (and incrementally on
fetch, keyed by file content hash) and turns it into queryable facts: symbols,
the import graph, a PageRank-based file importance score, and a compact **repo
map** (the project skeleton). On a review it is only **read** — the index is
already computed, so adding context to a prompt costs no analysis at request time.

This is **starter infrastructure**: it works from day 1 (the **Indexed** badge),
but you don't write it. Later milestones build features _on top_ of its facade —
Blast Radius (L04), Conventions samples (L02), Onboarding reading-path (L05),
the Phantom-API gate (L06) — by calling `repoIntel.*`, not by re-indexing.

## Pipeline

```mermaid
flowchart LR
  CLONE["git clone / fetch"] --> WALK["walk.ts<br/>discover source files"]
  WALK --> AST["ast-grep adapter<br/>symbols + references"]
  AST --> EDGES["import graph<br/>(dependency-cruiser)"]
  EDGES --> RANK["rank.ts<br/>PageRank + git hotness → file rank"]
  RANK --> MAP["repo-map.ts<br/>compact repo skeleton (cached)"]
  AST --> DB[("Postgres<br/>symbols · references · file_edges · file_rank · repo_map_cache")]
  EDGES --> DB
  RANK --> DB
  MAP --> DB
```

Full vs incremental indexing lives in `pipeline/{full,incremental}.ts`; an
unindexed or partially-indexed repo degrades gracefully (the facade returns empty
results rather than throwing).

## Facade (`repoIntel.*`)

Everything downstream reads through one facade (`service.ts`) so consumers never
touch the pipeline internals:

- `getRepoMap(repoId)` → the cached repo skeleton (fed into the **review prompt**).
- `getFileRank(repoId, files)` → importance percentile per changed file.
- `getCallerSignatures(repoId, files, limit)` → callers of changed symbols.
- `getBlastRadius(repoId, files)` → impacted symbols / callers (used by L04).
- `getUnresolvedReferences(repoId, …)` → phantom-symbol detection (used by L06).
- `getConventionSamples(repoId)` → top-ranked files for convention extraction (L02).
- `getOnboardingFacts(repoId, { maxWaitMs })` → the facts of the onboarding tour (L05), see
  [Onboarding facts](#onboarding-facts).

In the starter, `getRepoMap` / `getFileRank` / `getCallerSignatures` are
wired into `modules/reviews/run-executor.ts`, which adds the repo map and a
high-blast-radius note to the prompt. Toggled by `REPO_INTEL_ENABLED` (global)
and a per-agent `repo_intel` flag. `getOnboardingFacts` is used by
[`modules/onboarding`](../../../README.md#onboarding-tour-m5).

## Onboarding facts

`getOnboardingFacts` returns `null` when the repo has no working copy. Otherwise it reads the
working copy (`pipeline/onboarding-scan.ts`: stack, structure, packages, scripts, HTTP routes,
TODOs, README excerpt) and, when the index is usable, adds ranked files and critical paths
(rules in `domain/onboarding-facts.ts`).

- **Usable index:** status `full` or `partial`, graph `built`, at least one ranked file.
- It collects inside the repo's turn (below). If the turn is not free within `maxWaitMs`, or
  `REPO_INTEL_ENABLED=false`, the file facts are returned without the index part.
- Caps: source files over 400 KB are counted but not read, manifests over 256 KB are not read,
  and the first 8 KB of the root README are kept. Of env files only `.env.example` is opened,
  for variable names.

## One turn per repo

Index, refresh and resync runs, and onboarding fact collection, take turns per repo
(`index-queue.ts`, shared by all service instances in the process).

- A request joins a run of the same kind that has not started yet.
- A request made **during** a running run queues one follow-up, which later requests join.
- A waiting job holds no `JobRunner` slot (the `turn` gate of `JobRunner.register`).
- The turn ends when the work settles, not when its job times out. A run that never settles
  blocks that repo's index work until the API restarts.

## Rebuilding an unusable index

Each run records whether the import graph was built; `IndexState.graph` is `built`, `failed`,
`unknown` (an older index with no edges) or `empty` (no supported files). A failed graph
leaves the status `partial`.

A user-started resync runs a **full** index, even at the same commit, when `graph` is `failed`
or `unknown`, or the status is `degraded` or `failed`. Automatic refresh never does this. If
the fetch fails, resync stops before any rebuild.

## Routes

- `GET /repos/:id/index-state` — index status (drives the **Indexed** badge).
- `POST /repos/:id/resync` — enqueue a re-index.
