# Insights — server

Verified, non-obvious lessons for agents and humans. Maintained by the `engineering-insights` skill.
Entry: `` - YYYY-MM-DD · trigger · rule — why · `evidence` `` (path + symbol, no line numbers; max 2 lines). Append-only, newest at the bottom of each section.
To correct an entry, append a new one with `(supersedes YYYY-MM-DD)` and prefix the old one with `[SUPERSEDED]`.

## What Works
<!-- Approaches that solved a problem where the default way fails or is worse. -->

## What Doesn't Work
<!-- Dead ends and antipatterns. Always state the alternative. The most valuable section. -->
- 2026-11-21 · A failed fire-and-forget job crashed the API (unhandled rejection) ·
  JobRunner marks `done` as handled; callers that need the result must `await done`. · `server/src/platform/jobs.ts`
- 2026-11-22 · Settings Test connection said "OK — 441 models" for a URL saved as the OpenRouter key · listModels is no key check: OpenRouter GET /api/v1/models is public (200 with any Bearer), and Test connection IS the
  save action, so any value gets persisted — validate via GET /api/v1/key (401 on a bad key) instead · `server/src/modules/settings/routes.ts test-connection`
- 2026-12-02 · `pnpm lint:arch` failed with 3 "new" violations after eslint was added to server devDeps · the depcruise baseline keyed drizzle by its pnpm virtual-store dir, whose peer suffix changed —
  keep `preserveSymlinks: true` so paths stay `node_modules/<pkg>/…`, and generate the baseline from the committed tree only · `server/.dependency-cruiser.cjs options.preserveSymlinks`
- 2026-12-02 · batched PR upsert · one `INSERT … ON CONFLICT DO UPDATE` fails when the batch holds the same conflict key twice — dedupe by key before the insert (last wins) · `server/src/modules/pulls/repository.ts PullRepository.upsertFromGitHub`
- 2026-12-04 · skills.it trace asserts failed only in the full suite (`reading skills of undefined`) · a terminal agent_runs status does not mean the trace is saved: run-executor sets status done BEFORE saveRunTrace —
  wait for the run_traces row too (waitForPrRuns now does) before reading /runs/:id/trace · `server/test/helpers/runs.ts waitForPrRuns`
- [SUPERSEDED] 2026-12-21 · project-context indexer: three review rounds found runs overwriting each other (B-4, B-11, B-25) · a JobRunner timeout retries the job while the first handler still runs, so a DB "running" flag is not a lock —
  give each run an in-memory token, re-check it before every write, and touch shared state only when the token is yours · `server/src/modules/project-context/application/indexer.ts DocIndexer.run`
- 2026-12-22 · indexer runs overwrote each other after a job timeout · a JobRunner timeout marks the job failed while its handler keeps running (TimeoutError is not retried), so a new job can overlap and a DB "running" flag is not a lock —
  give each run an in-memory token and re-check it before every write (supersedes 2026-12-21) · `server/src/platform/resilience.ts defaultIsRetryable`
- 2026-12-22 · index jobs waiting for their repo blocked clones and timed out · waiting inside a JobRunner handler uses up a slot and the time limit —
  wait in the `turn` gate of `register` instead, which takes a slot only when the turn is free · `server/src/platform/jobs.ts JobRunner.register`
- 2026-12-22 · an LLM call kept running after its time limit · `withTimeout` only stops waiting, it does not cancel the promise, so the provider may still bill the request —
  pass an AbortSignal with the deadline when the work itself must stop · `server/src/platform/resilience.ts withTimeout`

## Codebase Patterns
<!-- Conventions and architectural decisions with their reason, not documented elsewhere. -->
- 2026-12-02 · read-model types for a pure domain builder · `domain.ts` may not import `ports.ts` (application ring, `domain-is-pure`), so declare the repository's raw read-model types in
  `domain.ts` and have `ports.ts` import them; ports may also be satisfied structurally by another module's repo (`AgentLookup` ← `container.agentsRepo`) · `server/src/modules/agent-stats/domain.ts AgentStatsRaw`
- 2026-12-21 · doc-writer found project docs stay at the old commit after POST /repos/:id/refresh · `git.clone` on an existing clone only fetches; only `git.sync` (resync) moves the working copy —
  anything that reads files from the clone must run after resync, not refresh · `server/src/adapters/git/simple-git.ts`, `server/src/modules/repo-intel/service.ts`
- 2026-12-22 · a half-finished clone counted as cloned · a folder at the clone path means "clone complete", so clone into a sibling folder and rename it —
  let git create that folder (`mkdtemp` would leave the clone with mode 0700) · `server/src/adapters/git/simple-git.ts SimpleGitClient.clone`

## Tool & Library Notes
<!-- Quirks of our pinned dependencies, CLIs, and setup. -->
- 2026-12-02 · zip import limits · fflate `unzipSync`'s `filter` sees each central-directory entry (name, originalSize) BEFORE inflating, so count/size limits and "md only" go there; re-check
  the inflated byte total after, since headers can lie · `server/src/adapters/archive/index.ts FflateArchiveReader`
- 2026-12-02 · a 1.4 MB base64 import body got 413 under the app-wide 1 MB `bodyLimit` · raise it per route (`{ bodyLimit }` in the route options), not globally · `server/src/modules/skills/routes.ts POST /skills/import/preview`
- 2026-12-02 · dependency-cruiser 17.4.3 rules on npm packages silently never fired · a custom enhancedResolveOptions.conditionNames drops drizzle-orm imports from the graph (no couldNotResolve), and ESM-only octokit stays a bare
  specifier — keep default resolve options and match packages with `(^|node_modules/)pkg(/|$)` · `server/.dependency-cruiser.cjs npm()`
- 2026-12-02 · `.optional()` route body schema rejected a body-less POST with 422 · Fastify hands handlers body=null (not undefined) when no body is sent — make optional route bodies `.nullish()` and default with `req.body ?? {}` · `server/src/modules/reviews/routes.ts POST /pulls/:id/review`
- 2026-12-04 · conventions extract returned config_error 500 on a workspace with only an OpenRouter key · system features default to their FEATURE_MODELS provider (conventions → openai/gpt-5.4) —
  set the feature model in Settings (e.g. openrouter deepseek/deepseek-v4-flash) before testing an LLM feature locally · `server/src/vendor/shared/contracts/platform.ts FEATURE_MODELS`
- 2026-12-21 · one unreadable file made the doc list 500, and a partial list pruned the index · `rg --files` / `rg -o` exit 2 when some entries are unreadable but stdout still has the rest —
  use err.stdout and return a `complete` flag so callers never prune from a partial (or empty exit-2) listing · `server/src/adapters/doc-files/index.ts FsDocFileSource.listFiles`
- 2026-12-22 · one line of 4,000 `─` in a PR text froze the API for 10+ s, and `<|endoftext|>` made encode throw · js-tiktoken is quadratic on an unbroken run and rejects special tokens —
  count author text only through the Tokenizer adapter, which splits long runs and passes `encode(text, [], [])` · `server/src/adapters/tokenizer/index.ts splitLongRuns`

## Recurring Errors & Fixes
<!-- Start with the exact error text in backticks, then the cause and the fix. -->
- 2026-12-02 · `Log stream ended and message "/.*Started.*/" was not received` on every `*.it.test.ts` · the testcontainers Ryuk reaper fails to start on this Docker setup, not the tests —
  run with `TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` (startPg's afterAll still stops the container) · `server/test/helpers/pg.ts startPg`
- 2026-11-22 · `401 Missing Authentication header` on every openrouter review run · the stored OPENROUTER_API_KEY was not an sk-or-v1- key (a pasted URL); ~/.devdigest/secrets.json wins over .env —
  check the stored value shape, then paste the real key into Settings and click Test connection · `server/src/adapters/secrets/local.ts LocalSecretsProvider.get`

## Session Notes
<!-- One dated line per substantial session: goal · outcome · open end. Keep the last 10. -->
- 2026-11-22 · M1 cost badge server side: agent_runs.cost_usd (migration 0010) + cost on runs/trace/PR-list routes · done; openrouter Test connection false positive still unfixed
- 2026-12-02 · onion-architecture skill + `pnpm lint:arch` (dependency-cruiser, CI step in server-unit.yml) · 39 violations baselined, shrinking as modules are extracted; open: reviews/agents/repos/repo-intel services still take Container
- 2026-12-04 · M2 Conventions extractor (specs/M2-conventions.md): module conventions/ + settings facade, 303/303 server tests · done; real extraction on dev-digest kept 15 verified rules; pr-self-review + PR left to the user

## Open Questions
<!-- Unverified hypotheses and unexplained behaviour. Move them out once confirmed. -->
- 2026-12-09 · Smart Diff takes findings from the single newest review, but a multi-agent run writes one review per agent — on PR #482 the newest review has 0 findings while older ones have 5, so the diff shows no markers · consider "all reviews of the latest run batch" (no batch id today) · `server/src/modules/reviews/repository/review.repo.ts latestReviewFindingAnchors`
- 2026-12-22 · Known bug, not fixed: parseUnifiedDiff counts the `\ No newline at end of file` marker as a line, so an agent finding one line past the end can pass grounding (client parsePatch is fixed) · `server/src/adapters/git/diff-parser.ts`
