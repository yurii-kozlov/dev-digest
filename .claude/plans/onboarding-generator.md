# Development Plan: Onboarding Generator (repo tour: server facts, one LLM call, studio page)
**Packages:** server, client, reviewer-core (small, see D4), e2e · **Requirements:** SPEC-06 `server/specs/M5-onboarding-generator.md`, SPEC-07 `client/specs/M5-onboarding-generator.md` (both approved, commit 9d75d1b) · **Mode:** multi-agent, run with `--tests` · **Confidence:** high for server and client, medium for real-provider abort behaviour (not run)

AC numbers restart in each spec, so every reference names its spec. SPEC-06 AC-10 and SPEC-07 AC-11 are retired.

## Goal & scope
- **Goal:** each imported repo gets a stored five-section tour. repo-intel computes the facts, one structured LLM call writes the texts, and an unusable index or failed call gives a labelled skeleton. The studio shows it at `/repos/:repoId/onboarding`.
- **In scope:** every active AC and NFR of SPEC-06 and SPEC-07.
- **Out of scope:**
  - Spec non-goals: the Add repository screen, hotness, fetching during a generation, GitHub issues as tasks, writing files into the repo, MCP tools.
  - Tempting extras: scroll-spy navigation, better route detection, raising the 5,000-file limit, fixing the inflated `filesIndexed` counter, correcting the false `syncOn` text (`client/messages/en/settings.json:46`).

## Requirements review
All ACs are clear except the two clarified below.

**User decisions (2026-12-22)**
- **U1:** add `yaml` and `smol-toml` to the server.
- **U2:** re-index rebuilds an unusable index even at the same commit (D3).
- **U3:** run commands go package by package, root first; inside a package: install, environment, services, start (clarifies SPEC-06 AC-4).
- **U4:** multi-agent with tests.

**Assumptions (planner's, not confirmed by the user)**

| ID | Assumption | Trade-off |
|---|---|---|
| A1 | Usable index = status `full`/`partial`, import graph **built** (D3) and ≥ 1 ranked file. A built graph with no edges counts. | A repo of unlinked files gets an AI tour in path order |
| A2 | Critical paths use the reading-path filter. A file with no importers, no routes and no entry-point role is not listed. | The section can be unavailable in an unlinked repo |
| A3 | Commands of nested packages are `cd <folder> && <command>`. | Uniform, but not each tool's own flag |
| A4 | Over-long model texts are trimmed, not rejected. Diagrams over 12 nodes are dropped. | Text may end with "…" |
| A5 | "One model request" excludes automatic HTTP retries on 429/5xx. | More HTTP calls, no extra completed answers |
| A6 | `omitted_count` is set only for commands; other lists are "top N" selections. | A narrower reading of SPEC-06 NFR-8 |
| A7 | "No working copy" means `repos.clone_path` is null, as in project context. | A folder deleted by hand is not detected |
| A8 | Source totals skip the indexer's excluded folders plus Python environment and cache folders. Files over 400 KB count in the total but are never indexed. | One huge file makes a tour partial |
| A9 | A share link ends in `#<section kind>`. "Current" is the last section selected or linked, first section by default. | No scroll tracking |

**Conflicts found:** none that need a new spec. See "Limits within the approved specs".

## Context used
- `server/CLAUDE.md`: onion rings, I/O through the container, background work through `JobRunner`, build on the repo-intel facade.
- `server/INSIGHTS.md`:
  - A DB "running" flag is not a lock when jobs retry; use an in-memory token (2026-12-21).
  - `refresh` only fetches; `resync` moves the working copy (2026-12-21).
  - System features fail without their provider's key (2026-12-04).
  - Run it-tests with `TESTCONTAINERS_RYUK_DISABLED=true` (2026-12-02).
- `client/INSIGHTS.md`:
  - Import `@devdigest/shared` as types only (2026-11-24).
  - Import UI primitives from Client Components only (2026-12-02).
  - `user-event` is not installed; use `fireEvent` (2026-12-09).
- Root `INSIGHTS.md` 2026-12-21: late tests hid 6 bugs, so tests run before verification.

## Code map (downstream reads these instead of searching)
**server** (paths under `server/`)
- `src/vendor/shared/contracts/knowledge.ts:28-47` — `OnboardingLink`, `OnboardingSection`, `Onboarding`.
- `src/vendor/shared/adapters.ts:55-88` — `StructuredRequest`, `StructuredResult`, `LLMProvider`.
- `src/adapters/llm/openai.ts:88-135`, `src/adapters/llm/anthropic.ts:88-150` — `completeStructured`; invalid output throws `ExternalServiceError`.
- `src/platform/resilience.ts:6-28` — `TimeoutError`, `withTimeout` (does not cancel work).
- `src/platform/errors.ts` — error classes. `src/app.ts:128-190` maps them to HTTP.
- `src/platform/jobs.ts:30-60` — `JobRunner` options and `enqueue`; defaults: 3 slots, 120 s, 2 retries.
- `src/platform/prompts.ts:23-42` — `renderPrompt`. `src/prompts/onboarding.system.md` describes other sections (`routes_and_apis`).
- `src/platform/contained-read.ts:18-37` — `readContainedFile` (symlink-safe, size cap).
- `src/platform/container.ts:52-115,177-215` — overrides, lazy getters, `repoIntel`, `depgraph`, `tokenizer`.
- `src/db/schema/context.ts`, table `onboarding` — `repo_id` PK with cascade, `json`, `generated_at`.
- `src/modules/repo-intel/types.ts:42-50,133-172` — `IndexState`, `RepoIntel` facade.
- `src/modules/repo-intel/pipeline/full.ts:205-275` — graph, rank, stats.
- `src/modules/repo-intel/pipeline/incremental.ts:73-107,212-280` — early exits, graph rebuild, stats; `:262` inflates the file counter.
- `src/modules/repo-intel/service.ts:143-183,615-690,713-747` — resync, handlers, ranked reads, shared path filter.
- `src/modules/repo-intel/repository.ts:205-242,432-458,534-549` — index state, edges, ranked paths, file facts.
- `src/modules/repo-intel/pipeline/walk.ts:58-122` — walk pattern (no symlinks).
- `src/adapters/depgraph/index.ts:27-33,55-105` — `buildEdges` returns `[]` on any failure.
- `src/modules/conventions/index.ts` — facade composing an LLM gateway. `src/modules/settings/index.ts` — `resolveFeatureModel`.
- `src/modules/project-context/http/routes.ts:32-57`, `infrastructure/project-context.repository.ts:20-32` — route and workspace-scoped `findRepo` patterns.
- `src/modules/project-context/domain/errors.ts` — `RepoNotClonedError` (module-private).
- `src/modules/index.ts` — plugin registry. `.dependency-cruiser.cjs:36-50` — `SDK_PKGS`.
- Test helpers: `test/helpers/pg.ts`, `test/helpers/log-capture.ts`, `src/adapters/mocks.ts:60-113` (`MockLLMProvider`).

**reviewer-core:** `src/llm/openrouter.ts:59-116` — `completeStructured`; `src/llm/structured.ts`; `src/prompt.ts:30-36` — `wrapUntrusted`; `src/index.ts:31-74` — exports.

**client** (paths under `client/`)
- `src/vendor/ui/nav.ts:20-28` — Workspace group. `src/components/app-shell/helpers.ts:26-38` — `activeKeyFor`; `:29` also matches `/onboarding`.
- `src/app/repos/[repoId]/context/page.tsx` — thin page pattern.
- `src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.tsx:125-132,157-188,217-219` — clipboard, loading and not-cloned states, live region.
- `src/lib/hooks/project-context.ts:18-45` — query keys and polling. `src/lib/hooks/core.ts:82` — `useRefreshRepo`. `src/lib/hooks/repo-intel.ts` — `useRepoIntelStatus`, `useResyncRepoIntel`.
- `src/lib/github-urls.ts:23` — `githubBlobUrl`. `src/lib/format-cost.ts:17` — `formatCostUsd`. `src/lib/theme.tsx` — theme context.
- `src/app/repos/[repoId]/pulls/helpers.ts:11` — `relativeTime`; used by `PRRow.tsx:12` and `PriorPrs.tsx:8`.
- `src/vendor/ui/primitives/Markdown.tsx` — allows `http:`, `mailto:` and relative links. `src/components/mermaid-diagram/MermaidDiagram.tsx` — fixed dark theme, no text alternative, no current callers.
- `messages/en/onboarding.json` — unused, describes the wrong sections. `messages/en/shell.json:19` — nav label exists.

**e2e:** `specs/11-project-context-page.flow.json` — not-cloned flow to copy. The seeded repo has `clonePath: null` (`server/src/db/seed.ts:90`).

## Decisions (planner's; please challenge)
- **D1 Facts in repo-intel, tour in a new `onboarding` module.** One new facade method, `getOnboardingFacts`. Required by SPEC-06 AC-1 to AC-3 and `server/CLAUDE.md`. Trade-off: the facade grows.
- **D2 Count ranked files, not `filesIndexed`.** Incremental runs add to the old total (`incremental.ts:262`), so the header would show a wrong number. The counter itself stays as it is.
- **D3 Rebuild rule for "Re-index" (U2), without endless rebuilds.** Today a failed graph looks the same as an empty one, because `buildEdges` hides errors.
  - `buildEdges` throws on failure. Both pipelines catch it and continue with no edges, as now, and record `graphFailed`. Success records `graphBuilt: true`.
  - `IndexState` gains optional `graph`: `built`, `failed` (graph failed or time budget hit), `unknown` (older index with 0 edges and no flag) or `empty` (no supported files). An older index with edges counts as `built`.
  - A same-commit rebuild happens only for `failed`, `unknown`, or status `degraded`/`failed`, and only in the user-started resync job. Automatic refresh never triggers it.

  | Repo | On "Re-index" | What the user sees |
  |---|---|---|
  | Files genuinely do not import each other | At most one rebuild for an older index, then `built` and never again at that commit | AI tour in path order, no re-index prompt |
  | Graph keeps failing | One rebuild per click, never automatic | Skeleton `index_unavailable` with "Re-index" |

  Trade-off: a failed graph now reports status `partial` instead of `full` in `/index-state`. Review prompts and blast radius keep their data.
- **D4 Typed "invalid output" error and abort signal in all three LLM providers. This touches reviewer-core.**
  - Why: SPEC-06 AC-11 needs `llm_invalid_output` told apart from `llm_failed`, which today is possible only by message text. NFR-2 needs a hard 90 s end, but `withTimeout` leaves the request running, so a paid repair request could still follow. OpenRouter lives in reviewer-core and ignores the per-call timeout.
  - Trade-off: shared provider code changes for one feature. It is additive, and existing HTTP errors stay the same.
  - Alternative: match message text and accept orphan requests. This avoids reviewer-core but is brittle and may cost money after a timeout.
- **D5 "Generating" is held in memory** per repo, with a run token and a 110 s expiry. A restart clears it and a late run cannot write. Trade-off: one API process only, which fits local-first.
- **D6 Separate `JobRunner` for tours** (3 slots, 0 retries, 110 s), so indexing cannot delay a tour and nothing runs twice. Trade-off: a second queue.
- **D7 Reuse the `onboarding` table**, storing `{ version, tour, last_failure }` in `json`. No migration. Trade-off: the failure cannot be queried by column.
- **D8 The model returns texts only,** keyed by fact path, command or task ref. The server owns lists, order and commands. Fenced code and links to unknown paths are stripped from bodies. Trade-off: plain prose naming an invented file cannot be detected.
- **D9 First prompt is capped at 11,000 estimated tokens,** so a repair request, which repeats the 4,000-token answer, stays under 16,000. Trade-off: fewer facts for large repos.
- **D10 New path filter for tours.** The shared one misses a root `test/` folder (`service.ts:713-720`), but changing it would alter convention samples.
- **D11 Unexpected internal errors store nothing** and return the repo to its previous state, because no contract reason fits. The page says the generation did not finish.

## Constraints (must not violate)
- C1 Routes → use cases → ports; Drizzle only in repositories; other modules only through `index.ts`; `pnpm lint:arch` passes and the baseline does not grow — `onion-architecture`.
- C2 Contracts: edit the server copy, then run `./scripts/sync-shared.sh`; changes are additive — root `CLAUDE.md`, SPEC-06 NFR-11.
- C3 No migration, and existing migration files stay untouched — root `CLAUDE.md`.
- C4 Repo files are read only through `readContainedFile`. No command of the analysed repo is run — SPEC-06 NFR-5.
- C5 Repo text reaches the model only through `wrapUntrusted`. Logs carry no repo text, model output or raw provider error — SPEC-06 NFR-6, NFR-7, NFR-10.
- C6 reviewer-core stays pure — `reviewer-core/CLAUDE.md`.
- C7 Components never call `fetch`; UI text lives in `messages/`; shared contracts are type-only imports — `client/CLAUDE.md`, client INSIGHTS.
- C8 The implementer writes no tests. Test-writer derives them from the specs, not from the code.

## Steps
### S1 — Contracts · package: server (+ client mirror) · depends on: — · owner: implementer
- **Covers:** SPEC-06 AC-6, AC-7, AC-8, AC-14, NFR-11; the shared contract of SPEC-07
- **Files:** `server/src/vendor/shared/contracts/knowledge.ts` (edit); client copy through the sync script
- **Skills:** zod → schema and inferred type share a name; onion-architecture
- **Do:**
  - Add `OnboardingSectionKind`, `OnboardingItem`, `OnboardingSkeletonReason`, `OnboardingTour` and `OnboardingState` exactly as in the specs' "Shared contract".
  - Extend `OnboardingSection` with optional `items`, `unavailable_reason` and `omitted_count`. Keep `kind` a string.
- **Tests:** T1
- **Done when:** both packages typecheck, the sync script leaves no diff, and the existing `Onboarding` fixture still parses.

### S2 — LLM providers: typed invalid output and abort · package: server, reviewer-core · depends on: S1 · owner: implementer
- **Covers:** SPEC-06 AC-11, AC-15, NFR-2, NFR-10
- **Files:** `server/src/vendor/shared/adapters.ts`, `server/src/platform/errors.ts`, `server/src/adapters/llm/{openai,anthropic}.ts`, `reviewer-core/src/llm/{structured,openrouter}.ts`, `reviewer-core/src/index.ts` (all edit); client copy through sync
- **Skills:** onion-architecture → no SDK types in ports; security → no raw output in new fields or logs
- **Do:**
  - Add optional `signal?: AbortSignal` to `StructuredRequest`. Pass it to each SDK call and check it before a repair attempt.
  - reviewer-core: `StructuredOutputError` with model, tokens and cost, plus the guard `isStructuredOutputError`.
  - server: a subclass of `ExternalServiceError` that satisfies the guard; code, message and status unchanged.
- **Tests:** T2
- **Done when:** an aborted signal stops further requests, and the guard recognises invalid output from all three providers.

### S3 — Manifest parser · package: server · depends on: — · owner: implementer
- **Covers:** SPEC-06 AC-1, AC-4, NFR-5, NFR-7
- **Files:** `server/package.json`, `server/pnpm-lock.yaml`, `server/src/adapters/manifests/index.ts` (new), `server/src/platform/container.ts`, `server/.dependency-cruiser.cjs` (edit)
- **Skills:** onion-architecture → adapter behind a port, library types stay inside; security → untrusted input, default YAML alias limit
- **Do:**
  - Add `yaml` and `smol-toml`, and list both in `SDK_PKGS`.
  - `ManifestParser` with text → typed results for: `package.json`, `pyproject.toml`, Makefile targets, Compose services with a `build` flag, and env example variable **names only**.
  - Malformed input returns null and never throws.
- **Tests:** T3
- **Done when:** each manifest type parses to typed data, and env values appear in no result.

### S4 — Honest graph state and re-index · package: server · depends on: S2 · owner: implementer
- **Covers:** SPEC-06 AC-11, AC-15, NFR-11; SPEC-07 AC-10
- **Files:** `server/src/adapters/depgraph/index.ts`, `server/src/modules/repo-intel/{types,repository,service}.ts`, `server/src/modules/repo-intel/pipeline/{full,incremental}.ts` (edit), `server/src/modules/repo-intel/domain/graph-state.ts` (new)
- **Skills:** onion-architecture → the state rule is a pure function; drizzle-orm-patterns
- **Do:**
  - Implement D3. `graphState(status, stats)` derives `IndexState.graph`.
  - `runIncremental` gets an option that only `resyncRepo` sets.
  - A state without `graph` never triggers a rebuild, which keeps existing stubs working.
  - Do not change `INDEXER_VERSION`.
- **Tests:** T4
- **Done when:** the D3 table holds, and existing repo-intel tests pass unchanged.

### S5 — Onboarding facts: pure rules · package: server · depends on: S3, S4 · owner: implementer
- **Covers:** SPEC-06 AC-1, AC-2, AC-3, NFR-9
- **Files:** `server/src/modules/repo-intel/domain/onboarding-facts.ts` (new), `server/src/modules/repo-intel/types.ts` (edit)
- **Skills:** onion-architecture → pure, no I/O
- **Do:**
  - Type `OnboardingFacts`: commit, index info (usable, counts, any TS/JS files), stack, structure, routes, scripts, packages, ranked files (rank, importers, imported by a test, routes, entry point, signatures), TODOs, README excerpt.
  - Entry points: `main`, `bin`, and file names in the `start`/`dev` scripts, kept only when indexed.
  - Order: entry points first, then rank descending, then path. Path filter per D10.
  - Critical paths with a computed reason: entry point, else number of importers, else number of routes.
- **Tests:** T5
- **Done when:** order and reasons depend only on the input, and shuffled input gives the same output.

### S6 — Onboarding facts: collection and facade · package: server · depends on: S5 · owner: implementer
- **Covers:** SPEC-06 AC-1, AC-5, AC-11, AC-12, NFR-1, NFR-7, NFR-9
- **Files:** `server/src/modules/repo-intel/pipeline/onboarding-scan.ts` (new), `server/src/modules/repo-intel/{service,repository,types}.ts` (edit)
- **Skills:** onion-architecture; drizzle-orm-patterns → stable `orderBy`; security → contained reads with size caps
- **Do:**
  - One sorted walk without symlinks: source totals, structure, package folders, manifests (256 KB cap), first 8 KB of the root README, and the first 5 TODO/FIXME comments in source files by path and line. Env files other than `.env.example` are never opened.
  - `RepoIntel.getOnboardingFacts(repoId)` returns null without a clone. With repo-intel off or the graph not built, the index part is unusable but the file facts remain.
  - Commit = last indexed commit when usable, else the working copy's head. Indexed count = ranked files that the scan also found.
  - If the index state changes during collection, collect once more; if it changes again, report the index as unusable.
- **Tests:** T6
- **Done when:** the AC-1 fixture returns all facts, 5,001 files give 5,000 of 5,001, and two runs are byte-identical.

### S7 — Tour domain · package: server · depends on: S6 · owner: implementer
- **Covers:** SPEC-06 AC-4, AC-5, AC-8, AC-9, AC-14, NFR-5, NFR-8
- **Files:** `server/src/modules/onboarding/domain/{run-commands,first-tasks,skeleton,merge,limits,errors}.ts` (new)
- **Skills:** onion-architecture → pure; shared contracts and facts as `import type`
- **Do:**
  - `buildRunCommands`: the SPEC-06 "Run command rules" table, Make replacing the same stage, character allowlist per name, order per U3, limit of 12 by whole package with `omitted_count`.
  - `buildFirstTasks`: untested files by rank (only with a usable index), then TODOs; at most 5.
  - `buildSkeleton`: five sections in contract order with an `unavailable_reason` where empty.
  - `mergeModelAnswer`: D8 and A4. Computed reasons and environment comments stay; model notes are added to them.
  - Own `RepoNotClonedError` with the existing code `repo_not_cloned` and status 409.
- **Tests:** T7, T8
- **Done when:** an answer with an invented path, an extra `curl` or a swapped order yields exactly the fact lists.

### S8 — Prompt and LLM gateway · package: server · depends on: S2, S7 · owner: implementer
- **Covers:** SPEC-06 AC-8, AC-9, AC-11, NFR-2, NFR-6, NFR-7
- **Files:** `server/src/modules/onboarding/application/ports.ts`, `server/src/modules/onboarding/domain/prompt.ts`, `server/src/modules/onboarding/infrastructure/tour-llm.ts` (new), `server/src/prompts/onboarding.system.md` (edit)
- **Skills:** zod → answer schema with nullable, not optional, fields (strict JSON mode); security
- **Do:**
  - Rewrite the system prompt for the five sections, texts only, diagram only in `architecture`. Keep its security paragraph.
  - Build the user message from wrapped facts, cutting the lowest-ranked first until it fits D9.
  - Gateway: `resolveFeatureModel(…, 'onboarding')`, `container.llm`, one `completeStructured` with `maxRetries: 1`, `maxTokens: 4000`, and an abort signal plus race at the remaining time.
  - Map errors: `ConfigError` → `llm_not_configured`; timeout or abort → `llm_timeout`; typed invalid output → `llm_invalid_output`; anything else → `llm_failed`.
- **Tests:** T9
- **Done when:** every failure maps to its reason, and the prompt holds no unwrapped repo text.

### S9 — Use cases and storage · package: server · depends on: S8 · owner: implementer
- **Covers:** SPEC-06 AC-6, AC-7, AC-8, AC-11, AC-13, AC-15, AC-16, NFR-2, NFR-3, NFR-4, NFR-10
- **Files:** `server/src/modules/onboarding/application/{onboarding.service,generation-registry}.ts`, `server/src/modules/onboarding/infrastructure/onboarding.repository.ts` (new)
- **Skills:** onion-architecture → constructor ports, clock injected; drizzle-orm-patterns → upsert, workspace-scoped `findRepo`; security → stored JSON is parsed on read
- **Do:**
  - `getState` and `requestGeneration`: 404 first, then 409. A second request returns the running state. A failed enqueue releases the token.
  - `runGeneration`: facts → reason check (`no_supported_files` before `index_unavailable`) → LLM → merge → store. The 90 s count from the accepted request. The token is checked before each write.
  - On failure: keep an AI tour and set `last_failure`; otherwise store a skeleton. Success clears `last_failure`.
  - `outdated` = a last indexed commit exists and differs from the tour's.
  - A repo deleted mid-run ends quietly. Other errors follow D11.
  - One log record per generation with the NFR-10 fields.
- **Tests:** T10, T11
- **Done when:** each AC-11 reason and the AC-15 sequence give the specified state, and a late run writes nothing.

### S10 — Routes and wiring · package: server · depends on: S9 · owner: implementer
- **Covers:** SPEC-06 AC-6, AC-7, AC-13, NFR-1, NFR-3, NFR-4
- **Files:** `server/src/modules/onboarding/http/routes.ts`, `server/src/modules/onboarding/index.ts` (new), `server/src/modules/index.ts`, `server/src/platform/container.ts` (edit)
- **Skills:** fastify-best-practices → params and response schemas; onion-architecture → the plugin composes the service; security → workspace from `getContext`
- **Do:**
  - `GET /repos/:id/onboarding` → 200 and `POST /repos/:id/onboarding/generate` (no body) → 202, both returning `OnboardingState`.
  - Container getters: `onboardingRepo` and the D6 `JobRunner`.
- **Tests:** T11
- **Done when:** both endpoints answer as in the contract, and `pnpm lint:arch` passes without baseline changes.

### S11 — Shared client pieces · package: client · depends on: S1 · owner: implementer · parallel with: S3–S10
- **Covers:** SPEC-07 AC-1, AC-2, AC-5, NFR-3, NFR-4, NFR-5, NFR-7, NFR-8
- **Files:** `client/src/vendor/ui/nav.ts`, `client/src/components/app-shell/helpers.ts`, `client/src/vendor/ui/primitives/Markdown.tsx`, `client/src/components/mermaid-diagram/MermaidDiagram.tsx`, `client/src/app/repos/[repoId]/pulls/helpers.ts` and its two importers (edit), `client/src/lib/relative-time.ts` (new)
- **Skills:** frontend-ui-architecture → move, don't copy; react-best-practices; security → `innerHTML` only from Mermaid strict mode
- **Do:**
  - Nav item `onboarding-tour` in WORKSPACE, with an icon key that exists in the registry.
  - `activeKeyFor` matches only `/repos/<id>/onboarding`.
  - `Markdown`: opt-in https-only links; the default stays.
  - `MermaidDiagram`: follow the app theme and accept a text alternative.
  - Move `relativeTime` to `lib`.
- **Tests:** T12, T13
- **Done when:** `/onboarding` marks no sidebar item active, and existing Markdown users are unaffected.

### S12 — Page, data and states · package: client · depends on: S11 · owner: implementer · parallel with: S3–S10
- **Covers:** SPEC-07 AC-1, AC-2, AC-8, AC-9, AC-10, AC-12, AC-14, AC-15, AC-16, NFR-1, NFR-2, NFR-4, NFR-7, NFR-9
- **Files:** `client/src/lib/hooks/onboarding.ts`; `client/src/app/repos/[repoId]/onboarding/page.tsx`; its `_components/{OnboardingTourView,TourHeader,TourNotices}/` and `_lib/` (new); `client/messages/en/onboarding.json` (rewrite)
- **Skills:** frontend-ui-architecture → thin page, named hooks; next-best-practices; react-best-practices → derive, no copied server state
- **Do:**
  - `useOnboarding(repoId)` polls every 2 s while `generating`. `useGenerateOnboarding` writes the 202 body to the cache and ignores a second click.
  - States: loading, `none`, generating (with the old tour if any), ready, `repo_not_cloned` with "Refresh repo", other errors with "Retry".
  - Generating that returns to its previous state without a new tour or `last_failure` → "did not finish" message (D11).
  - Notices for skeleton reasons, `last_failure` and `outdated`, which can show together. After "Re-index", follow the index state for up to 130 s, then tell the user to press Regenerate.
  - Header per AC-2, with model and cost for AI tours. "Share link" copies the URL with `#<kind>`, only when a tour exists.
  - One polite live region.
- **Tests:** T14
- **Done when:** every state in SPEC-07 AC-8 to AC-16 is reachable and has its named action.

### S13 — Sections and navigation · package: client · depends on: S12 · owner: implementer · parallel with: S3–S10
- **Covers:** SPEC-07 AC-1, AC-3, AC-4, AC-5, AC-6, AC-7, AC-13, NFR-2, NFR-3, NFR-5, NFR-6
- **Files:** `client/src/app/repos/[repoId]/onboarding/_components/{TourNav,TourSection,FileList,CommandList}/` (new), `client/messages/en/onboarding.json` (edit)
- **Skills:** frontend-ui-architecture; react-best-practices; security → https links only
- **Do:**
  - Section names come from messages by `kind`. An unknown hash is ignored.
  - `aria-current` in the nav and `aria-expanded` on section headers. Selecting a collapsed section expands it.
  - File links use `githubBlobUrl` with the tour commit. The reading path is an ordered list.
  - Copy takes the command only, and its label names the command. A denied clipboard shows an error.
  - Long text wraps, with no truncation. Show `unavailable_reason` and `omitted_count`. The layout stacks at 320 px.
- **Tests:** T15
- **Done when:** all five sections render in order and work by keyboard.

## Tests (owner: test-writer, after the architecture review)
Written from the spec ACs. Test names start with the spec and AC, for example `SPEC-06 AC-2: …`. New files unless marked "extend".

| ID | File | Behaviours |
|---|---|---|
| T1 | `server/test/contracts.test.ts` (extend) | Old `Onboarding` value parses; new fields; exactly 5 sections |
| T2 | `server/test/llm-structured-output.test.ts`, `reviewer-core/test/openrouter-structured.test.ts` | Typed invalid output; abort stops the repair; existing error code unchanged |
| T3 | `server/test/manifest-parser.test.ts` | Each format, malformed input, env values never returned |
| T4 | `server/test/repo-intel-graph-state.test.ts`, `server/test/repo-intel-resync.test.ts` (extend) | Every row of the D3 table; automatic refresh never rebuilds |
| T5 | `server/test/repo-intel-onboarding-domain.test.ts` | Entry point below a helper, equal ranks, root `test/` folder, reasons |
| T6 | `server/test/repo-intel-onboarding-facts.it.test.ts` | AC-1 fixture, 5,000 of 5,001, 5 of 25, two identical runs, 10 s limit |
| T7 | `server/test/onboarding-run-commands.test.ts` | One fixture per ecosystem, Make override, two nested packages, unsafe names, 7 packages |
| T8 | `server/test/onboarding-tour-domain.test.ts` | Tasks, skeleton, Go-only repo, grounding, oversized answer |
| T9 | `server/test/onboarding-prompt.test.ts` | Injected README stays wrapped, `KEY=secret` absent, token budget, error mapping |
| T10 | `server/test/onboarding-service.test.ts` | Double request, expiry, late run, timeout, unexpected error (fake clock) |
| T11 | `server/test/onboarding.it.test.ts` | Endpoints, 404 and 409, 202 before a slow model, each skeleton reason, kept tour, outdated, restart, delete, call count, log record, p95 |
| T12 | `client/src/components/app-shell/helpers.test.ts` | Active key on `/onboarding` and on the tour page |
| T13 | `client/src/vendor/ui/primitives/Markdown.test.tsx`, `client/src/components/mermaid-diagram/MermaidDiagram.test.tsx` | https-only mode, scripts, invalid diagram, text alternative |
| T14 | `client/src/app/repos/[repoId]/onboarding/_components/OnboardingTourView/OnboardingTourView.test.tsx` | All states, notices, polling, one request, share link, no POST on load |
| T15 | `client/src/app/repos/[repoId]/onboarding/_components/TourSection/TourSection.test.tsx` | Navigation, collapse, links, copy, long path, omitted count |
| T16 | `e2e/specs/12-onboarding-tour.flow.json` | Sidebar → "Repo not cloned yet" → "Refresh repo" offered; flow 06 unchanged |
| M1 | Manual browser check | Focus ring, contrast in both themes, 320 px reflow |

## Contracts & data changes
- **Shared schemas:** S1, plus optional `signal` on `StructuredRequest`.
- **API:** two new endpoints. Existing payloads are unchanged, except that `/index-state` gains an optional `graph` field.
- **DB:** no schema change; the existing `onboarding` table gets its first writer.
- **i18n:** `onboarding.json` is rewritten.
- **Docs for doc-writer:** `server/README.md`, `server/src/modules/repo-intel/README.md`, `client/README.md`, `e2e/README.md` (coverage row 12).

```mermaid
flowchart LR
  Page["Tour page"] --> Hook["useOnboarding"] --> Routes["onboarding routes"]
  Routes --> Service["OnboardingService"]
  Service --> Facts["repoIntel.getOnboardingFacts"]
  Service --> LLM["tour LLM gateway"]
  Service --> Repo["onboarding repository"] --> Table[("onboarding")]
```

## Traceability matrix
Commit is filled in as work lands; plan-verifier reports rows without a passing test or commit before merge.

| Requirement | Tasks | Tests | Commit |
|---|---|---|---|
| SPEC-06 AC-1 | S3, S5, S6 | T3, T6 | |
| SPEC-06 AC-2 | S5 | T5 | |
| SPEC-06 AC-3 | S5 | T5 | |
| SPEC-06 AC-4 | S3, S7 | T3, T7 | |
| SPEC-06 AC-5 | S6, S7 | T8 | |
| SPEC-06 AC-6 | S1, S9, S10 | T11 | |
| SPEC-06 AC-7 | S1, S9, S10 | T11 | |
| SPEC-06 AC-8 | S1, S7, S8, S9 | T8, T11 | |
| SPEC-06 AC-9 | S7, S8 | T8 | |
| SPEC-06 AC-11 | S2, S4, S6, S8, S9 | T2, T4, T9, T11 | |
| SPEC-06 AC-12 | S6 | T6 | |
| SPEC-06 AC-13 | S9, S10 | T11 | |
| SPEC-06 AC-14 | S1, S7 | T8 | |
| SPEC-06 AC-15 | S2, S4, S9 | T10, T11 | |
| SPEC-06 AC-16 | S9 | T11 | |
| SPEC-06 NFR-1 | S6, S10 | T6, T11 | |
| SPEC-06 NFR-2 | S2, S8, S9 | T2, T9, T11 | |
| SPEC-06 NFR-3 | S9, S10 | T10, T11 | |
| SPEC-06 NFR-4 | S9, S10 | T11 | |
| SPEC-06 NFR-5 | S3, S7 | T7 | |
| SPEC-06 NFR-6 | S8 | T9 | |
| SPEC-06 NFR-7 | S3, S6, S8 | T3, T9 | |
| SPEC-06 NFR-8 | S7 | T7, T8 | |
| SPEC-06 NFR-9 | S5, S6 | T6 | |
| SPEC-06 NFR-10 | S2, S9 | T11 | |
| SPEC-06 NFR-11 | S1, S4 | T1, T4, existing blast, prompt and MCP tests | |
| SPEC-07 AC-1 | S11, S12, S13 | T14, T15 | |
| SPEC-07 AC-2 | S11, S12 | T14 | |
| SPEC-07 AC-3 | S13 | T15 | |
| SPEC-07 AC-4 | S13 | T15 | |
| SPEC-07 AC-5 | S11, S13 | T13, T15 | |
| SPEC-07 AC-6 | S13 | T15 | |
| SPEC-07 AC-7 | S13 | T15 | |
| SPEC-07 AC-8 | S12 | T14 | |
| SPEC-07 AC-9 | S12 | T14 | |
| SPEC-07 AC-10 | S4, S12 | T4, T14 | |
| SPEC-07 AC-12 | S12 | T14, T16 | |
| SPEC-07 AC-13 | S13 | T15 | |
| SPEC-07 AC-14 | S12 | T14 | |
| SPEC-07 AC-15 | S12 | T14 | |
| SPEC-07 AC-16 | S12 | T14 | |
| SPEC-07 NFR-1 | S12 | T14 | |
| SPEC-07 NFR-2 | S12, S13 | T14, T15, M1 | |
| SPEC-07 NFR-3 | S11, S13 | T13, T15 | |
| SPEC-07 NFR-4 | S11, S12 | T14, M1 | |
| SPEC-07 NFR-5 | S11, S13 | T13, T15 | |
| SPEC-07 NFR-6 | S13 | T15 | |
| SPEC-07 NFR-7 | S11, S12 | T13, T14 | |
| SPEC-07 NFR-8 | S11 | T12, T16, existing flow 06 | |
| SPEC-07 NFR-9 | S12 | T14 | |

## Verification commands
| Package | Command |
|---|---|
| server | `pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server (Docker) | `TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` |
| client | `pnpm typecheck && pnpm lint && pnpm test` |
| reviewer-core | `npm run typecheck && npm run lint && npm test` |
| mcp (NFR-11 regression) | `npm run typecheck && npm run lint && npm test` |
| e2e | `npm run typecheck && npm run e2e:hermetic` |

## Execution
- **Implementer groups:** G1: S1–S3 · G2: S4–S6 · G3: S7–S10 · G4: S11–S13.
- **Order:** G1 first. Then G2 → G3, with G4 parallel to both; the files are disjoint.
- **Command:** `/implement .claude/plans/onboarding-generator.md --tests --it`. Many ACs are proven only by it-tests, which need Docker.
- **After the groups:** architecture-reviewer (fixes by the implementer) → test-writer → `./scripts/verify-all.sh --it` and `npm run e2e:hermetic` → plan-verifier and `/code-review` in parallel, plus `/security-review` → fix loop → doc-writer → `/pr-self-review`.

**Commit points.** `/implement` never commits, so the user or main session commits at each one:

| # | After | Suggested message |
|---|---|---|
| 1 | Plan saved | `docs(plans): add onboarding generator plan` |
| 2 | Cross-model review, if the plan changed | `docs(plans): apply plan review` |
| 3 | Groups G1–G4 (one commit, or one per group) | `feat: add onboarding generator` |
| 4 | Architecture fixes | `refactor: apply onboarding architecture review` |
| 5 | Tests | `test: cover onboarding specs` |
| 6 | Verification fixes and filled matrix | `fix: close onboarding verification gaps` |
| 7 | Docs and insights | `docs: document onboarding generator` |

## Risks & open questions
**Limits within the approved specs.** Every AC can be implemented. These gaps would need a superseding spec to close:
1. With repo-intel switched off, the reason is still `index_unavailable`, so the page offers a "Re-index" that cannot help. The contract has no separate reason.
2. No reason exists for an unexpected internal error (D11).
3. SPEC-06 calls the working copy one commit deep. Re-indexing fetches deeper, but hotness stays 0, so behaviour is unaffected.

**Other risks**
- Routes are found by a line pattern for Fastify/Express-style calls (`server/src/adapters/codeindex/extract.ts:182`), so Next.js, NestJS and Python routes will be missing.
- Index writes are not in one transaction. The S6 re-check narrows the chance of mixing two commits but does not remove it.
- Token counts are estimates (`cl100k_base`) and can differ per provider.
- Timed tests (NFR-1) can be flaky on slow machines.

**For the cross-model reviewer:** please challenge D3, D4, D5, D8 and assumptions A1, A2 and A6 first.

## Handoff to reviewers (not part of implementation)
- **Architecture review:** the new `onboarding` module rings, the facade growth in repo-intel, the second `JobRunner`, and the additive change in reviewer-core.
- **Security review:** untrusted repo text in the prompt, copyable commands, YAML/TOML parsing, env file handling, Mermaid `innerHTML`, link policy, workspace checks, log content.

## Retro (read by /workflow-retro; "none" where nothing applies)
- Unclear in the prompt: none
- Found myself: a rebuild rule needs to tell a failed graph from an empty one, which the current adapter hides. This replaces risk 1 of my questions report: unlinked repos now get an AI tour, not a permanent skeleton
- Duplicated: none
- Friction: some directory listings were truncated
