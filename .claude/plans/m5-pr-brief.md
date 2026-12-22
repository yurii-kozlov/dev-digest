# Development Plan: PR Brief on the PR Overview tab
**Packages:** server, client, reviewer-core (one small change), e2e · **Requirements:** SPEC-08 `server/specs/M5-pr-brief.md`, SPEC-09 `client/specs/M5-pr-brief.md` (both approved) · **Mode:** multi-agent · **Confidence:** high

Run with `/implement .claude/plans/m5-pr-brief.md --tests --it` (needs Docker). IDs: `8/AC-1` = SPEC-08 AC-1, `9/AC-1` = SPEC-09 AC-1.

## Goal & scope
- Goal: one user-triggered model call turns already computed facts into a stored brief (summary, risks, review focus). Overview shows it and links each review focus item to its line in Files changed.
- In scope: all ACs, NFRs and edge cases of SPEC-08 and SPEC-09; the PR refresh decided in U1.
- Out of scope: the specs' non-goals; loading more than 100 PR files from GitHub; the wrong-repo match in `resolveLinkedIssue`; new MCP tools; moving the other pulls queries out of the route.

## Requirements review
- R1 SPEC-08 AC-1 to AC-12, NFR-1 to NFR-9, EC-1 to EC-18 — status: clear
- R2 SPEC-09 AC-1 to AC-15, NFR-1 to NFR-9, EC-1 to EC-15 — status: clear
- R3 The brief's commit and files belong together — source: 8/G-3, 8/AC-7, 8/AC-8 · status: clarified (U1)
- **User decisions, planning round, 2026-12-22**
  - U1 A generation first refreshes the PR from GitHub. Files, description and commit are saved together, there and when a PR is opened. If GitHub is unreachable, stored data is used.
  - U2 Multi-agent execution with `--tests --it`.
- **Assumptions (made by the planner, accepted with the plan approval of 2026-12-22)**
  - A1 The repair message is capped so a repair request stays within 11,000 tokens (8/NFR-2). See D5.
  - A2 If the never-cut facts alone exceed 8,000 tokens, the brief is still generated and the overrun is logged. Intent items have no length limit.
  - A3 The linked issue is the first issue reference to the PR's own repo. Only foreign references → `unreadable`. A missing GitHub token → `unreadable`, never `config_error`.
  - A4 "Complete blast radius" = what `GET /pulls/:id/blast` returns (at most 20 callers per symbol).
  - A5 One reason per input. Precedence: `outdated` / `index_incomplete`, `unreadable`, `over_budget`. All left-out documents are listed either way.
  - A6 A range that starts at line 0 becomes line 1. On a tie, the nearest line is the lower one.
  - A7 The 60 s limit covers the whole generation. GitHub refresh gets at most 15 s, a separate issue read at most 8 s.
  - A8 The logged request count is exact for a success or an invalid answer, and `null` when the provider call itself failed.
  - A9 "Latest review" = the newest review of kind `review`. Blockers = CRITICAL findings that are not dismissed.
  - A10 Switching tabs by hand drops `file` and `line` and keeps `router.replace`.
  - A11 An input cut completely is `missing` / `over_budget`; one cut in part is `partial` / `over_budget`. Two exceptions stay `partial` / `over_budget`: attached specs, even when no document fits, with every left-out document in `omitted_refs` (8/EC-5); and blast radius when all callers are cut, because its summary remains.
  - A12 `diff_stats` is `partial` / `unreadable` when the PR has more files than are stored (the adapter loads 100). It is `partial` / `outdated` when GitHub was unreachable and the stored commits (fewer than 100) do not include the head commit.
- Conflicts found: none with the specs. Today the PR list updates the commit but not the files, and PR detail does the opposite; U1 resolves it.

## Recommendations
- REC1 Load all PR files instead of the first 100 — `server/src/adapters/github/octokit.ts:81-86` — changes Files changed and Smart Diff for large PRs — proposal, not planned

## Context used
- `server/CLAUDE.md`, `client/CLAUDE.md`, root `CLAUDE.md` — layering, contract sync, hooks, messages, test names.
- `server/INSIGHTS.md` — a body-less POST arrives as `null`, so use `.nullish()`; `config_error` comes from the feature's default provider; testcontainers may need `TESTCONTAINERS_RYUK_DISABLED=true`.
- `client/INSIGHTS.md` — import `@devdigest/shared` as types only; a failed refetch keeps `data`, so check the error too; `user-event` is not installed, use `fireEvent`; give `beforeEach` a block body; only registry icons are valid.
- `INSIGHTS.md` — deferred tests hid real defects, hence `--tests`.

## Code map (downstream reads these ranges instead of searching)
**Contracts and LLM**
- `server/src/vendor/shared/contracts/brief.ts:9-14,45-50,70-86,152-158` — `Intent`, `BlastRadius`, `Risk`/`Risks`, `PrBrief`
- `server/src/vendor/shared/contracts/platform.ts:59-65,198-211` — `risk_brief` default, `IssueMeta`, `PrDetail`
- `server/src/vendor/shared/adapters.ts:55-82` — `StructuredRequest`, `StructuredResult.attempts`
- `reviewer-core/src/llm/structured.ts:52-86` — `parseWithRepair`; `reviewer-core/src/llm/openrouter.ts:115-118` — repair push
- `server/src/adapters/llm/openai.ts:131-134`, `server/src/adapters/llm/anthropic.ts:173` — repair push
- `reviewer-core/src/prompt.ts:31-37` — `wrapUntrusted`

**Server patterns**
- `server/src/modules/onboarding/infrastructure/tour-llm.ts:49-118` — model call with token budget, deadline, abort
- `server/src/modules/onboarding/domain/prompt.ts` — pure prompt builder
- `server/src/modules/intent/index.ts:16-51` — composition, GitHub reader; `intent/http/routes.ts:15-39` — routes and rate limit
- `server/src/modules/intent/application/intent.service.ts:91-95,158-208` — `get`, prompt and result logs
- `server/src/modules/intent/domain/links.ts` — `extractLinkRefs`; `intent/infrastructure/intent.repository.ts:16-50` — PR and file reads
- `server/src/modules/blast/application/blast.service.ts:9-17`, `blast/domain/blast.ts:73-81` — result, empty case
- `server/src/modules/smart-diff/index.ts:6` — `classifyFile`
- `server/src/modules/settings/index.ts` — `resolveFeatureModel`; `server/src/platform/prompt-log.ts` — `buildPromptLogEvent`
- `server/src/platform/container.ts:99,154-164,263-281` — repository getters, `github()`, `llm()`
- `server/src/platform/errors.ts` — `ExternalServiceError`, `InvalidModelOutputError` (its `details.raw` holds model output)
- `server/src/app.ts:130-172` — error envelope returns `details`; `server/src/modules/index.ts` — module registry
- `server/src/db/schema/reviews.ts:72-77` — `pr_brief`; `server/src/db/schema/pulls.ts:36-45` — `pr_files`

**PR refresh and documents**
- `server/src/modules/pulls/routes.ts` — handler `GET /pulls/:id` (refresh, delete + insert, stored fallback)
- `server/src/modules/pulls/service.ts:13-85`, `pulls/ports.ts`, `pulls/repository.ts:14-132`, `pulls/index.ts`
- `server/src/adapters/github/octokit.ts:72-137` — `getPullRequest` also resolves `linked_issue`; `:353-366` — `getIssue`
- `server/src/modules/project-context/application/run-context.service.ts:51-119` — `resolve`, private `read`
- `server/src/modules/project-context/domain/effective-docs.ts:11-26`; `project-context/index.ts:104-131` — per-agent facade
- `server/src/modules/agents/repository.ts:91-96` — `listEnabled` (unsorted); `server/src/modules/skills/index.ts:18-23` — `loadAgentSkillBlocks`

**Client** (`P` = `client/src/app/repos/[repoId]/pulls/[number]`)
- `P/page.tsx:37-41,66-76,146-190` — list and detail queries, `setParam`/`setTab`, tabs
- `P/_components/OverviewTab/OverviewTab.tsx`, `OverviewTab/styles.ts:4-9` — layout, 420 px grid minimum
- `P/_components/IntentCard/IntentCard.tsx:24-60,130-150` — body states, risk phrases; `IntentCard/helpers.ts` — `riskIcon`
- `P/_components/VerdictBanner/VerdictBanner.tsx:14-73` — `summary: null` and absent `run` are supported
- `P/_components/ReviewRunAccordion/ReviewRunAccordion.tsx:60` — blocker count
- `P/_components/DiffTab/DiffTab.tsx:28-136`, `DiffTab/helpers.ts:14-16`, `DiffTab/_components/RoleGroup/RoleGroup.tsx:15-54`
- `client/src/components/diff-viewer/` — `DiffViewer/DiffViewer.tsx:15-35`, `FileCard/FileCard.tsx:49-153`, `CodeLine/CodeLine.tsx:16-80`, `constants.ts:4`
- `client/src/lib/hooks/intent.ts` — hook pattern; `client/src/lib/hooks/core.ts:102-120` — PR queries; `client/src/lib/hooks/smart-diff.ts`
- `client/src/lib/api.ts:8-20` — `ApiError.code`; `client/src/components/run-cost-badge/RunCostBadge.tsx` — "—" for unknown cost
- `client/messages/en/brief.json`, `client/messages/en/intent.json`; `e2e/specs/05-pr-diff.flow.json` — flow pattern

## Decisions
All are planner decisions except D1, which implements U1.
- D1 `PullSyncService.refreshDetail` serves both `GET /pulls/:id` and the brief. One transaction updates the `pull_requests` row first (row lock), then replaces files and commits, so parallel refreshes cannot duplicate rows.
- D2 New folder-layout module `server/src/modules/brief/`, using other modules only through their `index.ts`.
- D3 The generation runs inside the request, not in `JobRunner`, because the contract returns the finished brief. A map of running promises per PR gives a second request the same result; a restart clears it.
- D4 The record is stored in `pr_brief.json` with `head_sha`; `stale` is computed on read. No migration.
- D5 Optional `StructuredRequest.maxRepairChars`, set to 2,000 only by the brief. Other features send unchanged requests.
- D6 The linked issue returned by the refresh is reused when its number equals the reference from A3. Otherwise it is read once with `getIssue`. The adapter's own match ignores the repo name, so its result cannot be trusted alone.
- D7 The LLM schema has no length or count limits; the domain shortens and caps after grounding (8/NFR-7).
- D8 Generation state on the client comes from the mutation key, so it survives leaving Overview.
- D9 One persistent button serves as "Generate brief" and as refresh, so focus is not lost when the first brief arrives.
- D10 The brief is re-read when the polled commit of the PR list changes. After a generation the PR detail, intent, blast radius and Smart Diff are re-read.
- D11 Diff targets live in the URL as `tab=diff&file=…&line=…`. Links use Next `Link` (push, `scroll={false}`).

## Constraints (must not violate)
- C1 Routes → use cases → ports; Drizzle only in repositories; `pnpm lint:arch` passes and its baseline does not grow — `server/CLAUDE.md`
- C2 Domain files import `@devdigest/shared` as types only — `server/.dependency-cruiser.cjs`
- C3 Existing migrations are never edited — root `CLAUDE.md`
- C4 Contracts change in `server/src/vendor/shared` only, then `./scripts/sync-shared.sh` — root `CLAUDE.md`
- C5 reviewer-core stays pure; untrusted text goes through `wrapUntrusted` — `reviewer-core/CLAUDE.md`
- C6 No patch text, hunk header text, document, PR text or model output in logs or error `details` — 8/NFR-6, 8/NFR-8
- C7 Components never call `fetch`; UI text lives in `messages/`; one folder per component with a test — `client/CLAUDE.md`
- C8 Model text is rendered as plain React text, never through a Markdown component — 9/NFR-4
- C9 No new dependencies

## Steps

### S1 — Shared contracts · package: server (synced to client) · depends on: — · owner: implementer · parallel with: —
- Covers: R1, R2 (shared contract)
- Files: `server/src/vendor/shared/contracts/brief.ts` (edit), `server/src/vendor/shared/adapters.ts` (edit), client copies through the sync script
- Skills: zod → infer types from schemas; onion-architecture → contracts live in shared; typescript-expert
- Do: add `ReviewFocusItem`, `BriefInput`, `PrBriefRecord`, `PrBriefResponse` (`{ brief: PrBriefRecord | null }`) and extend `PrBrief` exactly as in "Shared contract" of SPEC-08. Add optional `maxRepairChars` to `StructuredRequest`. Run the sync script.
- Tests: `server/test/contracts.test.ts` — a full record parses; null `intent`, `blast`, `history` parse; line 0 is rejected
- Done when: both copies are identical and server and client typecheck

### S2 — Cap for the repair message · package: server, reviewer-core · depends on: S1 · owner: implementer · parallel with: —
- Covers: 8/NFR-2 (A1, D5)
- Files: `reviewer-core/src/llm/structured.ts`, `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/src/index.ts` (if a helper is exported), `server/src/adapters/llm/openai.ts`, `server/src/adapters/llm/anthropic.ts` (all edit)
- Skills: onion-architecture → SDK types stay in adapters; security → no raw output in messages; typescript-expert
- Do: shorten `repromptMessage` to `maxRepairChars` when it is set, in all three providers, through one shared helper
- Tests: `server/test/llm-structured-output.test.ts` — capped when set; byte-identical repair message when unset
- Done when: all three providers honour the option and existing LLM tests pass unchanged

### S3 — PR refresh that saves files and commit together · package: server · depends on: — · owner: implementer · parallel with: S4
- Covers: R3, 8/AC-7, 8/AC-8, 8/EC-13
- Files: `server/src/modules/pulls/{service,ports,repository,routes,index}.ts` (edit)
- Skills: onion-architecture → move the refresh into the use case, SQL into the repository; drizzle-orm-patterns → `db.transaction`; fastify-best-practices → thin handler; security → workspace-scoped lookup
- Do:
  - Add `PullStore.findDetail(workspaceId, prId)` and `saveDetail(prId, detail)`. `saveDetail` follows D1 and writes `head_sha`, body, diff stats, files and commits.
  - Add `refreshDetail(workspaceId, prId, log)` → `{ detail: PrDetail, source: 'github' | 'stored' }`; throw `NotFoundError` for an unknown PR. Any GitHub or save error falls back to stored data, as today.
  - Add a read of stored detail alone for the brief's 15 s fallback.
  - `GET /pulls/:id` calls `refreshDetail` and returns the same payload as before, including `linked_issue`.
  - Export a `createPullSyncService(container)` factory from the facade and use it in the route.
- Tests:
  - `server/test/pulls-sync.test.ts` — fallback without a token and on a GitHub error
  - `server/test/pulls-detail.it.test.ts` (new) — commit, body and files change together; two parallel refreshes leave no duplicate files; 404 for another workspace; payload unchanged
- Done when: after a refresh with a new commit, the stored commit and files are both the new ones and existing pulls tests pass

### S4 — Documents of all enabled agents · package: server · depends on: — · owner: implementer · parallel with: S3
- Covers: 8/AC-2 (attached specs), 8/EC-4
- Files: `server/src/modules/project-context/application/run-context.service.ts`, `server/src/modules/project-context/index.ts` (edit)
- Skills: onion-architecture → ports in, no container in the service; typescript-expert
- Do: add a use case and facade `resolveAttachedDocs(container, { workspaceId, repoId, agents })`, where each agent has `id`, `name` and its enabled skills. Order agents by name, then use `orderEffectiveDocs` per agent and keep the first occurrence of each path. Reuse `read`. Return `{ path, status, content, tokens }[]` without a budget. `resolve` behaves as before.
- Tests: `server/test/project-context-attached.test.ts` (new) — order by name, one entry per path, skill documents, unreadable document, uncloned repo with a studio document
- Done when: review-run context tests pass unchanged and the new facade returns each document once

### S5 — Brief domain rules · package: server · depends on: S1 · owner: implementer · parallel with: —
- Covers: 8/AC-2, AC-4, AC-5, AC-9; 8/NFR-2, NFR-5, NFR-6, NFR-7; 8/EC-1 to EC-10, EC-14, EC-16 to EC-18
- Files: `server/src/modules/brief/domain/{limits,ranges,input,prompt,grounding}.ts` (new)
- Skills: onion-architecture → pure functions, token counter passed in; typescript-expert
- Do:
  - `ranges.ts`: `changedRanges(patch)` returns new-side `{ start, end }` from anchored hunk headers, numbers only (A6). No patch → empty list.
  - `input.ts`: build facts and `BriefInput[]` with the limits of "Model input". List every fact, `included` with reason `null` when complete; list `linked_issue` only when a reference exists. Apply A5, A11, A12. Map intent `summary` to the contract's `intent` field.
  - `prompt.ts`: render each fact, including title and paths, inside `wrapUntrusted`. Cut in the spec's six-step order until the count fits. Count each document once and do one full count at the end.
  - `grounding.ts`: `groundBrief(answer, files, callers)` uses the complete, uncut lists. Match identical paths first, then without a trailing `:line` or `:line-line`. Apply the spec's grounding rules, keep the model's order, remove duplicates, then apply the limits of 8/NFR-7. Return counts of left-out items.
- Tests:
  - `server/test/brief-input.test.ts` (new) — one case per reason; cut order with 300 files and 20 documents; 30 files stay while documents are cut; no document fits → specs `partial` / `over_budget` with all of them in `omitted_refs`; description cut last; every fact wrapped, with injected instructions; marker string from a hunk body and a hunk header absent
  - `server/test/brief-grounding.test.ts` (new) — invented path; caller outside the PR; 900 → 52 for ranges 12–18 and 40–52; `file:12-18` suffix; no patch → risk kept, focus dropped; deletion-only hunk; duplicates; all items dropped; a file cut from the input is still accepted; oversized answer
- Done when: every grounding rule, cut step and reason of SPEC-08 has a passing unit test

### S6 — Brief use case, model gateway and storage · package: server · depends on: S2, S3, S4, S5 · owner: implementer · parallel with: —
- Covers: 8/AC-1, AC-3, AC-6 to AC-12; 8/NFR-2, NFR-3, NFR-5, NFR-8; 8/EC-11 to EC-15
- Files: `server/src/modules/brief/application/{ports,brief.service}.ts`, `server/src/modules/brief/infrastructure/{brief-llm,brief.repository}.ts`, `server/src/modules/brief/index.ts`, `server/src/prompts/brief.system.md` (new); `server/src/platform/container.ts`, `server/src/modules/intent/index.ts` (edit: `briefRepo` getter, export `extractLinkRefs`)
- Skills: onion-architecture → named ports, composition in `index.ts`; drizzle-orm-patterns → upsert on `pr_id`; zod → strict-mode schema, nullable instead of optional; fastify-best-practices, security → `container.ts` is platform code, secrets only through its provider
- Do:
  - `get`: check the PR is in the workspace, read the record, parse it with the contract (mismatch → `null`), compute `stale`.
  - `generate`, in this order: check the PR; join a running generation; resolve model and provider (missing key → `ConfigError`); refresh the PR (S3); read stored intent, blast radius, documents and issue (A3, D6); build the prompt; one `completeStructured` with `maxRetries: 1`, `maxTokens: 2000`, `maxRepairChars: 2000`; ground; store; return with `stale` computed.
  - Never call intent classification. A blast radius failure becomes `missing` / `index_incomplete`.
  - One 60 s deadline aborts the model request. Check the abort signal before storing, so a late answer is never saved. Always remove the running entry. Make the limit injectable for tests.
  - Turn any model failure, timeout or invalid answer into a new `ExternalServiceError` with a fixed message and no `details`.
  - Log one input record with `buildPromptLogEvent` and one result record with the fields of 8/NFR-8, also on failure.
  - System prompt: role, untrusted-data rule, only listed paths and line ranges, plain text, the output limits, what a risk and a review focus item are.
- Tests: `server/test/brief-service.test.ts` (new), with fake ports and an LLM double that can fail, stall or answer invalidly — success; no second call while one runs; failure keeps the old brief; timeout stores nothing; a later request works after a failure; no intent call; GitHub down uses stored data; issue read once or not at all (D6); request count and log contents without payloads
- Done when: the service tests pass with exactly one `completeStructured` call per generation

### S7 — Brief endpoints · package: server · depends on: S6 · owner: implementer · parallel with: —
- Covers: 8/AC-1, AC-3, AC-6 to AC-8, AC-10 to AC-12; 8/NFR-1 to NFR-4, NFR-8, NFR-9
- Files: `server/src/modules/brief/http/routes.ts` (new), `server/src/modules/index.ts` (edit)
- Skills: fastify-best-practices → params, body and response schemas; security → scoped by `getContext`; onion-architecture → no branching in the handler; zod
- Do: `GET` and `POST /pulls/:id/brief` with `IdParams` and response schemas; POST body `.nullish()`; rate limit 10 per minute as in the intent route. Create the service once per app so running generations are shared.
- Tests: `server/test/brief.it.test.ts` (new) — `brief: null`, then a record, with the model call counted; workspace model override and default; second generation replaces the first; new head commit → `stale: true`; 502 for failing, slow and invalid models, without model text in the body; 500 `config_error`; failed call keeps the stored brief; two parallel requests → one call; 404 for another workspace on both routes; invalid stored JSON → `null`; GET p95 ≤ 300 ms; 300 files and 20 documents stay within budget; log capture; rate-limit config present
- Done when: the integration suite passes and `pnpm lint:arch` reports no new violation

### S8 — Client data, messages and diff address · package: client · depends on: S1 · owner: implementer · parallel with: S3–S7
- Covers: 9/AC-3, AC-12; 9/NFR-1, NFR-3, NFR-6, NFR-9; 9/EC-5, EC-6, EC-11, EC-13, EC-15
- Files: `client/src/lib/hooks/brief.ts` (new), `P/_lib/diff-target.ts` (new), `P/_lib/reviews.ts` (new), `client/messages/en/brief.json`, `client/messages/en/intent.json`, `P/page.tsx`, `P/_components/DiffTab/helpers.ts`, `P/_components/ReviewRunAccordion/ReviewRunAccordion.tsx` (edit)
- Skills: frontend-ui-architecture → hooks own queries, pure helpers in `_lib`; react-best-practices → no derived state in effects; next-best-practices → search params
- Do:
  - `usePrBrief(prId, listHeadSha)`: re-read when the commit changes, keeping current data visible (D10).
  - `useGenerateBrief(prId)`: keyed mutation; ignore a trigger while one with the same key runs; set the cache from the response; re-read the queries of D10. Expose pending, error and start time from `useMutationState`, so they survive unmounting.
  - `diff-target.ts`: build the address and parse `file` and a positive integer `line`; an invalid line is ignored.
  - `reviews.ts`: `latestReview` (kind `review`, A9) and `countBlockers`; switch existing users to `countBlockers`. DiffTab keeps its current `latestReview` rule.
  - `page.tsx`: `setTab` also removes `file` and `line` (A10); pass the list's commit to Overview.
  - Add all brief messages, including one plain sentence per `BriefInput` reason and "File not in this PR's diff". Remove `unavailable`, `unavailableHint` and `intent.riskAreas` once unused.
- Tests: `client/src/lib/hooks/brief.test.tsx`, `P/_lib/diff-target.test.ts`, `P/_lib/reviews.test.ts` (new) — no POST on load; double trigger → one POST; pending survives remount; commit change re-reads; special characters in a path survive a round trip
- Done when: hooks and helpers are tested and client typecheck and lint pass

### S9 — Brief on Overview · package: client · depends on: S8 · owner: implementer · parallel with: S3–S7
- Covers: 9/AC-1 to AC-7, AC-10, AC-12 to AC-15; 9/NFR-1 to NFR-5, NFR-7 to NFR-9; 9/EC-1 to EC-6, EC-9, EC-10, EC-12 to EC-14
- Files: `P/_components/PrBriefCard/` (new, with a private child for the inputs list), `P/_components/RiskAreas/` (new), `P/_components/ReviewFocus/` (new), `P/_components/OverviewTab/{OverviewTab.tsx,styles.ts}`, `P/_components/IntentCard/IntentCard.tsx`, `P/page.tsx` (edit)
- Skills: frontend-ui-architecture → one folder per component; react-best-practices → derive during render, clean up timers; next-best-practices → `Link`; react-testing-library
- Do:
  - **Order on Overview:** PR Brief at full width; Intent and Blast radius side by side; Review focus at full width; Description.
  - **PR Brief layout:** small uppercase section label with a document icon above one elevated card (1 px border, 8 px radius). Left: summary as main text. Right column: icon-only refresh button, then the brief's cost and tokens with `RunCostBadge`, labelled as the brief's.
  - **Latest review:** a visually separate row below the summary, labelled as from the latest review. Use `VerdictBanner` with `summary={null}` and no `run`; it already shows verdict, counts, agent and the score ring. Hide it without a review.
  - **States:** no brief → explanation and "Generate brief"; first generation → placeholders for summary and Review focus, and for Risk areas only when the intent has no phrases; refresh → keep the old brief; outdated → text badge next to refresh with the reason; missing inputs → list with reason and left-out documents.
  - **Errors:** show the cause with one action: `config_error` → link to `/settings/api-keys`; failed load → reload the brief; failed generation → generate again. Check errors even when old data exists.
  - After 10 s of waiting show the 60 s hint. Use D9 with `aria-disabled` while pending. Announce the end through a mounted `role="status"`, failures through `role="alert"`.
  - **RiskAreas:** passed to `IntentCard` as a slot. It replaces the phrases and also shows below the card's empty, loading and error states. Each risk is a bordered box: icon, bold title, severity as text, files below in monospace accent colour, and a chevron button (`aria-expanded`) in its own right-hand cell. File links open the file without a line.
  - **ReviewFocus:** elevated card with checklist icon, "Review focus — read these first" and a count badge. One row per item: small marker, monospace accent `file:line` link, dash, reason in secondary text.
  - Long paths wrap inside the card (`overflow-wrap: anywhere`, `min-width: 0`). Change the grid minimum to `min(420px, 100%)`. Targets are at least 24 × 24 px with a visible focus ring.
  - Where the design differs, follow the spec: no line ranges on risks, no "Compose review", the brief's summary instead of the verdict text.
- Tests: `PrBriefCard.test.tsx`, `RiskAreas.test.tsx`, `ReviewFocus.test.tsx` (new); `OverviewTab.test.tsx`, `IntentCard.test.tsx` (edit) — every state above; one case per reason; two omitted documents; 0 risks and 0 items; brief without intent; intent without brief; `<script>` and Markdown-link text stays text; 512-character path; cost null; fake timers for 10 s; failed refresh keeps the brief; focus stays on the button; replaced message values; accessible names
- Done when: each listed AC has a passing test and no brief label is hardcoded

### S10 — Open and highlight a target in Files changed · package: client · depends on: S8 · owner: implementer · parallel with: —
- Covers: 9/AC-8 to AC-11; 9/NFR-4, NFR-6 to NFR-8; 9/EC-7, EC-8, EC-11, EC-15
- Files: `P/page.tsx`, `P/_components/DiffTab/DiffTab.tsx`, `P/_components/DiffTab/_components/RoleGroup/RoleGroup.tsx`, `client/src/components/diff-viewer/{DiffViewer/DiffViewer.tsx,FileCard/FileCard.tsx,CodeLine/CodeLine.tsx,styles.ts}` (edit)
- Skills: frontend-ui-architecture → the viewer gets an optional prop and knows nothing about briefs; react-best-practices → effect only for scroll and focus; next-best-practices; react-testing-library
- Do:
  - `page.tsx` parses the target, passes it to `DiffTab` and keys the tab by file and line, so a new target remounts it.
  - The role group and file that hold the target start open, also above 200 changed lines.
  - Reveal once, only after reviews and Smart Diff have settled (success or error), because their arrival remounts the list. Switching the order later must not reveal again.
  - Reveal = scroll to the line, or to the file when the line is not shown, and focus the file card (`tabIndex={-1}`, named by its path) without a second scroll.
  - Design: the target file has an accent-coloured border. Highlight the line whose new-side number matches, without hiding add/delete colours or finding stripes, and not by colour alone. Leave scroll margin for the sticky header.
  - Target not in the PR's files → the message with the path as plain text, focused, above the normal diff.
  - Without a target, rendering and behaviour stay as they are.
- Tests: `DiffTab.test.tsx`, `FileCard.test.tsx` (edit), `P/page.test.tsx` (new) — collapsed docs group; more than 200 lines; "Original" order; line highlighted; line not shown; no patch; file not in the PR; one reveal when Smart Diff arrives late; focus on the file; target read from the address; a brief link adds one history entry while a manual tab change replaces; `?tab=diff` alone unchanged. Stub `scrollIntoView`, which jsdom lacks.
- Done when: all listed cases pass and existing diff-viewer tests pass unchanged

### S11 — Browser flow · package: e2e · depends on: S7, S9 · owner: implementer · parallel with: —
- Covers: 9/AC-1; 9/NFR-6 (existing diff flow)
- Files: `e2e/specs/14-pr-brief.flow.json` (new); `e2e/README.md` (edit only if it lists flows)
- Skills: none in the skill map
- Do: follow flow 05 to PR #482, then wait for the PR Brief block and "Generate brief". Do not click it.
- Tests: the flow itself; `05-pr-diff.flow.json` stays unchanged
- Done when: flows 05 and 14 pass in the hermetic run

## Contracts & data changes
- Contracts: `ReviewFocusItem`, `BriefInput`, `PrBriefRecord`, `PrBriefResponse` new; `PrBrief` extended; `StructuredRequest.maxRepairChars` optional.
- API: `GET` and `POST /pulls/:id/brief`. `GET /pulls/:id` keeps its payload and now also saves the head commit.
- DB: no schema change, no migration.
- Messages: `brief.json` extended; `riskAreas` moves there from `intent.json`.

```mermaid
flowchart LR
  UI[PrBriefCard] --> H[hooks/brief.ts] --> R[POST /pulls/:id/brief] --> S[BriefService]
  S --> P[pulls: refreshDetail] --> GH[GitHub or stored PR]
  S --> F[stored intent · blast · attached docs · issue]
  S --> M[one structured model call] --> G[grounding] --> DB[(pr_brief)]
```

## Coverage of the specs
| Spec items | Steps |
|---|---|
| 8/AC-1, AC-3, AC-6, AC-10, AC-12 | S6, S7 |
| 8/AC-2 | S4, S5 |
| 8/AC-4, AC-5, AC-9 | S5 (AC-9 also S6) |
| 8/AC-7, AC-8 | S3, S6, S7 |
| 8/AC-11 | S6, S7 |
| 8/EC-1 to EC-10, EC-14, EC-16 to EC-18 | S5 (EC-4 also S4) |
| 8/EC-11, EC-12, EC-13, EC-15 | S6, S7 (EC-13 also S3) |
| 8/NFR-1, NFR-4, NFR-9 | S7 (NFR-9 also existing suites) |
| 8/NFR-2 | S2, S5, S6, S7 |
| 8/NFR-3, NFR-8 | S6, S7 |
| 8/NFR-5, NFR-6, NFR-7 | S5 (NFR-5 also S6) |
| 9/AC-1 | S9, S11 |
| 9/AC-2 to AC-7, AC-10, AC-12 to AC-15 | S9 (AC-3, AC-12 also S8; AC-10 also S10) |
| 9/AC-8, AC-9, AC-11 | S10 |
| 9/EC-1 to EC-6, EC-9, EC-10, EC-12 to EC-14 | S9 (EC-5, EC-6, EC-13 also S8) |
| 9/EC-7, EC-8, EC-11, EC-15 | S10 (EC-11, EC-15 also S8) |
| 9/NFR-1, NFR-3, NFR-9 | S8, S9 |
| 9/NFR-2, NFR-5 | S9 |
| 9/NFR-4, NFR-7, NFR-8 | S9, S10 |
| 9/NFR-6 | S8, S10, S11 |
| Manual in a browser | 9/NFR-5 contrast in both themes and reflow at 320 px; 9/NFR-7 focus ring |

## Verification commands
| Package | Command |
|---|---|
| server | `pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server (Docker) | `pnpm exec vitest run .it.test` |
| client | `pnpm typecheck && pnpm lint && pnpm test` |
| reviewer-core | `npm run typecheck && npm run lint && npm test` |
| e2e | `npm run typecheck && npm run e2e:hermetic` |

## Execution
- Implementer groups: `G1: S1–S2 · G2: S3–S4 · G3: S5–S7 · G4: S8–S9 · G5: S10–S11`
- Order: G1 → (G2 → G3) in parallel with (G4 → S10) → S11 once S7 and S9 are done. The server and client chains touch disjoint files.
- Then: architecture-reviewer (→ fixes) → test-writer → `./scripts/verify-all.sh --it` once → browser flows, not at the same time → plan-verifier ∥ `/code-review` → gaps loop → doc-writer → `/pr-self-review`
- Docs: brief endpoints and the commit refresh in `server/README.md`; the Overview API calls in `client/README.md`

## Risks & open questions
- Reasoning models may spend the 2,000 output tokens on thinking and return an invalid answer (502). The default `gpt-4.1` is not affected.
- Tokens are counted with the local tokenizer; other providers may count slightly differently.
- A push between the adapter's separate GitHub reads can still mix a commit with newer files. The window is one request.
- Comments that load after the reveal can move the target line.
- The seeded PR has no patch text, so Review focus and scrolling need a check on a real PR with a real model.
- A failed generation shows both the global error toast and the message in the block.

## Handoff to reviewers (not part of implementation)
- Architecture review: `modules/brief/` rings and ports; `PullSyncService.refreshDetail`; the optional target prop in the diff viewer
- Security review: untrusted PR, issue and document text in the prompt; foreign issue references; no model text or key in errors and logs; `file` and `line` from the URL

## Retro (read by /workflow-retro; "none" where nothing applies)
- Unclear in the prompt: none
- Found myself: PR files are loaded only up to 100; the adapter's linked-issue match ignores the repo name; error `details` can carry raw model output
- Duplicated: none
- Friction: none
