# Development Plan: M5 Project Context (catalog, attach, run-time injection, studio UI, e2e)
**Packages:** server, reviewer-core, client, e2e · **Requirements:** SPEC-01 `server/specs/M5-project-context.md`, SPEC-04 `server/specs/M5-project-context-catalog.md`, SPEC-03 `reviewer-core/specs/M5-project-context.md`, SPEC-02 `client/specs/M5-project-context.md`, SPEC-05 `client/specs/M5-project-context-catalog.md` (all `Status: approved`) · **Mode:** multi-agent · **Confidence:** medium

## Goal & scope
- Goal: N6 page lists, reads, edits, creates and uploads a repo's project docs (studio overlay survives sync, coverage, chunk index). Agents and skills attach ordered doc paths. Every run injects the current text of the effective docs as untrusted `## Project context` blocks, within the 256 KB / 16,000-token / 50-path limits, and the trace shows `specs_read`, `specs_detail` and `specs_tokens`.
- In scope: every AC/NFR of SPEC-01…05. Delivered in one PR on the current branch, as ordered increments: catalog → injection → UI → e2e.
- Out of scope: automatic doc selection (SPEC-01 NG-1, SPEC-04 NG-1); delete/rename/revert of docs (SPEC-04 NG-3, NG-6); commit/push (SPEC-04 NG-2); CI-runner/manifest export (SPEC-01 NG-4); new MCP tools (SPEC-01 NG-5); a structured "cited doc" finding field (SPEC-03 Q-13); per-workspace globs (SPEC-04 Q-6); retrieval from the chunk index during runs.

## Requirements review
- SPEC-04 AC-1…AC-16, NFR-1…NFR-10: catalog list/content/save/create/folder/refresh, path rules, overlay, coverage, index. Source `server/specs/M5-project-context-catalog.md` · clear.
- SPEC-04 AC-14 + Q-2: **extension of AC-14**. Doc indexing is also enqueued after repo import (clone) and after repo refresh/sync. Status: clarified (Q-2 A, user 2026-12-20).
- SPEC-01 AC-6…AC-9, AC-11…AC-15, NFR-2…NFR-10: links, effective docs, skip statuses, budget, trace. Source `server/specs/M5-project-context.md` · clear.
- SPEC-03 AC-1…AC-8, NFR-1…NFR-4: per-doc untrusted blocks, label escaping, cite instruction. Source `reviewer-core/specs/M5-project-context.md` · clear.
- SPEC-02 AC-5…AC-19, NFR-1…NFR-8: Context tabs, preview drawer, trace. Source `client/specs/M5-project-context.md` · clear.
- SPEC-05 AC-1…AC-15, NFR-1…NFR-8: N6 page. Source `client/specs/M5-project-context-catalog.md` · clear.
- A1 Upload: the client decodes each file with `TextDecoder('utf-8',{fatal:true})` and rejects locally with the `invalid_doc_content` reason. The server rejects NUL bytes and unpaired surrogates. Why: invalid UTF-8 can no longer be detected once it is inside a JSON string.
- A2 Upload = one `POST /repos/:id/context-docs` per file. The contract has no upload endpoint, and 256 KB fits the global 1 MB `bodyLimit`.
- A3 Agent Context tab with no active or cloned repo: show the list error (SPEC-05 AC-4 wording) and still show the attached paths with Detach.
- A4 Nav item goes in the vendored `client/src/vendor/ui/nav.ts`, following the `conventions` precedent. Route `/repos/:repoId/context`. The stale `client/messages/en/context.json` keys are rewritten.
- A5 The seed trace for e2e flow 10 is added idempotently in `server/src/db/seed.ts`, so it also appears in the dev DB.
- A6 On boot, a `project_context_index` row in state `running` is set to `failed` with cause "interrupted by restart" (SPEC-04 NFR-2).
- Conflicts found: SPEC-04 AC-9 ("git status unchanged") vs plain file writes in the clone (`sync` does `reset --hard`). Resolved by D1, a DB overlay.

## Context used
- `CLAUDE.md` (root): shared contracts are edited in the server copy, then `./scripts/sync-shared.sh`. Never edit migrations. pnpm in server/client, npm in reviewer-core/e2e.
- `server/CLAUDE.md`: zod route schemas; I/O via DI adapters; background work via JobRunner; Onion Architecture plus `pnpm lint:arch`; `*.it.test.ts` for pg tests.
- `server/INSIGHTS.md`: the trace is saved after status `done`, so tests use `waitForPrRuns` (`server/test/helpers/runs.ts`). Ryuk: run it tests with `TESTCONTAINERS_RYUK_DISABLED=true`. Per-route `bodyLimit`. Nullable bodies are `.nullish()` (refresh POST has no body). `domain.ts` cannot import `ports.ts`; ports may be satisfied structurally by another repo.
- `client/CLAUDE.md` / `client/INSIGHTS.md`: no `fetch` in components. One `_components/<Name>/` folder plus a test per component. Text in `messages/`. Import UI primitives only from Client Components. Use only registry `IconName` keys.

## Code map
- `server/src/db/schema/context.ts:31-47` — `code_chunks` (`source` 'code'|'docs'|'spec', vector 1536). Unused outside the schema; reused for doc chunks.
- `server/src/db/schema/agents.ts:8-69` — `agents`, `agent_skills` (`order`, `enabled`). Pattern for FK cascade and indexes.
- `server/src/db/schema/skills.ts:5-21` — `skills.enabled`.
- `server/src/db/schema/repos.ts:5-25` — `repos.clonePath` (null = not cloned), `defaultBranch`.
- `server/src/db/schema.ts` — schema barrel: register the new schema file here.
- `server/src/db/migrations/0013_*` — latest migration; the new one is generated as 0014.
- `server/src/vendor/shared/contracts/trace.ts:48-68,88-104` — `PromptAssembly` (`specs`, `skills_detail` precedent), `RunTrace.specs_read`.
- `server/src/vendor/shared/index.ts:17-28` — contract barrel.
- `server/src/vendor/shared/contracts/knowledge.ts:282-319` — `Agent`, `AgentSkillLink`.
- `server/src/vendor/shared/adapters.ts:221-242` — `GitClient` (`readFile`, `clonePathFor`). `Embedder.embed` is at `:92-93`.
- `server/src/platform/contained-read.ts:18-37` — `readContainedFile(root, rel, {maxBytes})`: symlink containment, returns null on refusal.
- `server/src/adapters/git/simple-git.ts:181-222` — clone (`core.symlinks=false`), `fetchPullHead` (fetch only, no checkout), `sync` = `reset --hard origin/<branch>`.
- `server/src/platform/config.ts:19-22,76-77,134` — env schema; `embeddingsEnabled`.
- `server/src/platform/container.ts:81-135,185-188,272-284` — lazy repos, `tokenizer.count`, `embedder()` (throws `ConfigError` when disabled), `ContainerOverrides`.
- `server/src/platform/jobs.ts:45-80` — `JobRunner.register(kind, handler)` / `enqueue(workspaceId, kind, payload)`.
- `server/src/modules/index.ts:1-30` — static plugin registry.
- `server/src/modules/repos/service.ts:42` (clone handler), `~69` (INDEX enqueue after clone), `115-138` (`refresh` enqueues CLONE + REFRESH, best-effort try/catch).
- `server/src/modules/skills/repository.ts:143-160` — `enabledBlocksForAgent` (id, name, version; agent-link order, both enabled flags).
- `server/src/modules/skills/index.ts:18-23` — `loadAgentSkillBlocks` facade.
- `server/src/modules/skills/routes.ts:32-80` — route patterns (`IdParams`, `schema`, `bodyLimit`).
- `server/src/modules/reviews/run-executor.ts:195-300` — run body: skills load at ~236, `reviewPullRequest({...})` at 248, prompt log at 282-300.
- `server/src/modules/reviews/run-executor.ts:360-385` — trace build (`specs_read: []` at 377). Failure-trace path at `:520-535`. `promptSections` at `:564`.
- `server/src/modules/reviews/helpers.ts:109-…` — `skillTokenStats`: pattern for `specs_tokens`.
- `server/src/platform/trace-builder.ts:15-61` — trace builder with `specsRead` input.
- `server/src/modules/conventions/` (flat) and `server/src/modules/intent/` (domain/application/infrastructure/http) — module layout references.
- `reviewer-core/src/prompt.ts:30-34` — `wrapUntrusted` (already escapes `</untrusted>`; the label is not escaped).
- `reviewer-core/src/prompt.ts:93-134,142-215` — `PromptParts.specs`, `specsBlock` (`spec-${i}`), `## Project context` position, `assembly.specs`.
- `reviewer-core/src/review/run.ts:45-61,131-185` — `ReviewInput.specs`. `promptParts` is shared by single-pass and per-file map-reduce calls (`:151,181`).
- `reviewer-core/test/prompt.test.ts`, `run.test.ts` — existing unit tests.
- `docs/agent-prompts/README.md:52` — prompt order line `## Project context (untrusted spec chunks)`.
- `client/src/vendor/ui/nav.ts:20-35` — `NAV` WORKSPACE group (add a "Project Context" item).
- `client/src/vendor/ui/primitives/Markdown.tsx:1-30` — safe markdown (no images, safe URLs): reuse for NFR-5.
- `client/src/lib/api.ts:21,65` — `apiFetch`, `api` object.
- `client/src/lib/hooks/skills.ts:27-47` — query-key and hook pattern.
- `client/src/lib/repo-context.tsx:24` — `RepoProvider` (active repo).
- `client/src/app/agents/[id]/_components/AgentEditor/constants.ts` (`TABS`), `AgentEditor.tsx:16-30` — tab switch; `_components/SkillsTab/` as a tab template.
- `client/src/app/skills/_components/SkillDetail/constants.ts` (`SKILL_TABS`), `SkillDetail.tsx:27-46`.
- `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx:39-48,107-108` — "Specs read" row and `prompt.specs` block.
- `client/src/app/repos/[repoId]/conventions/` — repo-scoped page template.
- `client/messages/en/context.json` — stale keys, to be rewritten.
- `e2e/specs/09-conventions.flow.json` — flow format (sidebar link → page → assert).

## Decisions
- D1 Studio-saved docs and folders live in DB tables, never in the clone (REC1). `version` = sha256 of the effective text. `upstream_changed` = the repo file's sha256 at save time ≠ the current repo file's sha256.
- D2 Doc chunks go into `code_chunks` with `source` 'spec' (type specs) or 'docs' (docs, insights) (REC2). Change detection uses a new `project_doc_index_entries` table (repo, path, content_hash).
- D3 All file reads use `readContainedFile` with `maxBytes` 256 KB, then strict UTF-8 decoding of the Buffer (REC3). Discovery uses `@vscode/ripgrep --files --hidden --no-ignore -g '!.git' -g '!node_modules'` (no symlink following), filtered by picomatch (REC4).
- D4 Coverage: one ripgrep fixed-string pass over non-doc files for all references, cached in memory by (repo HEAD sha, doc version) (REC4).
- D5 reviewer-core: new optional `projectContext?: ProjectContextDoc[]` on `ReviewInput`/`PromptParts`. Legacy `specs` is kept; `projectContext` wins when both are given (REC5).
- D6 New module `server/src/modules/project-context/` in folder layout. It owns the catalog, links, indexing and run-context resolution. Agent/skill ownership checks go through structural ports satisfied by `container.agentsRepo` / `container.skillsRepo`.
- D7 Links are stored in two tables, `agent_context_docs` and `skill_context_docs` (FK cascade gives SPEC-01 EC-14 for free, unique (owner, path), `position`).
- D8 `project_context_index` has one row per repo. Single-flight: a refresh while `running` returns the current status and does not enqueue. Job kind `project-context-index`.
- D9 Q-2: `repos/service.ts` enqueues `project-context-index` (best-effort, same try/catch) after the clone job and in `refresh`, via the project-context facade. This extends SPEC-04 AC-14.
- D10 The run reads docs through the facade `resolveRunProjectContext({workspaceId, repoId, agentId, skillBlocks})`. It returns `{docs, detail, specsRead, tokens, logLine}`. run-executor only forwards.

## Constraints (must not violate)
- C1 Onion: routes → services → ports. Drizzle only in `infrastructure/`. Domain is pure (no fs, crypto or env). `pnpm lint:arch` passes and the baseline does not grow. Source: `server/CLAUDE.md`, skill `onion-architecture`.
- C2 Route validation via zod `params`/`querystring`/`body`. Errors are domain errors mapped by `app.ts` to `{error:{code,…}}` with codes exactly as in the shared contract. Source: skill `fastify-best-practices`, SPEC-01 "Shared contract".
- C3 Never edit `server/src/db/migrations/**`. Schema → `pnpm db:generate`. Source: root `CLAUDE.md`.
- C4 `@devdigest/shared`: edit `server/src/vendor/shared` only, then `./scripts/sync-shared.sh`. Never edit `client/src/vendor/shared`. Source: root `CLAUDE.md`.
- C5 reviewer-core stays pure. Doc text only through `wrapUntrusted`, only in the user message. No keyword filtering. Source: `reviewer-core/CLAUDE.md` (via root map), SPEC-03 NFR-1.
- C6 Every query is scoped by workspaceId. Another workspace's id → 404 `not_found`. Source: SPEC-01 NFR-4, SPEC-04 NFR-3.
- C7 Doc text is never logged (pino or run-log lines); only path, action, counts. Source: SPEC-01 NFR-6, SPEC-04 NFR-4/NFR-8, `platform/prompt-log.ts:11`.
- C8 Embeddings only via `container.embedder()`, which throws when disabled. Disabled → chunks without vectors, 0 calls. Source: `container.ts:272-284`, SPEC-04 NFR-4.
- C9 Indexing only via `JobRunner`. Callers that need results `await done`. Source: `server/CLAUDE.md`, `server/INSIGHTS.md`.
- C10 Client: component → `src/lib/hooks` → `api.ts`. One `_components/<Name>/` folder with a test each. All text in `messages/en/*.json`. Markdown only via `@devdigest/ui` `Markdown`. Source: `client/CLAUDE.md`, skill `frontend-ui-architecture`.
- C11 Tests importing `test/helpers/pg.ts` are named `*.it.test.ts`. Source: `server/CLAUDE.md`.

## Steps

### S1 — Shared contracts · package: server (+client mirror) · depends on: — · owner: implementer · parallel with: S10
- Covers: SPEC-01 "Shared contract", NFR-9; SPEC-04 NFR-10
- Files: `server/src/vendor/shared/contracts/project-context.ts` (new), `server/src/vendor/shared/contracts/trace.ts` (edit), `server/src/vendor/shared/index.ts` (edit), `client/src/vendor/shared/**` (via script only)
- Skills: zod → `z.infer` as the single type source; additive `.nullish()` for the new trace fields
- Do: define `ProjectDocType`, `ProjectDoc`, `ProjectContextIndexStatus`, `ProjectDocList`, `ProjectDocContent`, `SaveProjectDocBody`, `CreateProjectDocBody`, `CreateProjectFolderBody`, `ContextDocLink`, `SetContextDocsBody` (`paths` max 50, each max 512, unique via refine → `validation_error`), `ProjectContextDetail`, plus `ContextDocPathQuery {path}`. `PromptAssembly` gains `specs_detail`, `specs_tokens` (nullish). Run `./scripts/sync-shared.sh`.
- Tests: `server/test/contracts.test.ts`: a legacy trace fixture without `specs_detail` parses; `SetContextDocsBody` rejects 51 paths and duplicates.
- Done when: both copies are identical and server/client typecheck passes.

### S2 — DB schema + migration · package: server · depends on: — · owner: implementer
- Covers: SPEC-01 AC-7/8/9, EC-14; SPEC-04 AC-9, AC-12, AC-15, AC-16; D1, D2, D7, D8
- Files: `server/src/db/schema/project-context.ts` (new), `server/src/db/schema.ts` (edit), `server/src/db/migrations/0014_*.sql` + `meta/` (generated)
- Skills: postgresql-table-design → FK `on delete cascade`, unique indexes, index on FK columns; drizzle-orm-patterns → `pgTable` like `agents.ts`
- Do: add tables `agent_context_docs(agent_id FK, workspace_id, path, position, uq(agent_id,path))` and `skill_context_docs(skill_id FK, …)`. Add `project_docs_studio(id, workspace_id, repo_id FK, path, content, version, repo_hash nullable, updated_at, uq(repo_id,path))`. Add `project_doc_folders(repo_id FK, workspace_id, path, uq)`. Add `project_context_index(repo_id PK FK, workspace_id, state, indexed_files, chunks, indexed_at, error, updated_at)` and `project_doc_index_entries(repo_id FK, path, content_hash, pk(repo_id,path))`. Run `pnpm db:generate`.
- Tests: covered by the S6/S7 it tests.
- Done when: a new migration 0014 exists, no existing migration file changed, and `pnpm db:migrate` succeeds on a fresh DB.

### S3 — Config globs · package: server · depends on: — · owner: implementer
- Covers: SPEC-04 NFR-7
- Files: `server/package.json` (add `picomatch` + `@types/picomatch`), `server/src/platform/config.ts` (edit)
- Skills: zod → parse env once at boot; security → no shell interpolation of globs
- Do: add env `PROJECT_CONTEXT_GLOBS` (comma-separated, default `**/{specs,docs,insights}/**/*.md`) → `config.projectContext.globs`. Compile with picomatch `{dot:true}` at boot. An invalid glob throws a config error that names it. `.git/` is always excluded.
- Tests: `server/test/project-context-config.test.ts`: default glob, `.devdigest/specs/a.md` matches, `.git/specs/a.md` does not, an invalid glob throws with its text.
- Done when: the unit test passes and the server boots with the default.

### S4 — Domain rules · package: server · depends on: S1 · owner: implementer · parallel with: S5
- Covers: SPEC-04 AC-2, AC-6 (syntactic), AC-11, AC-13, NFR-5 (chunk ≤ 800); SPEC-01 AC-6, AC-12, AC-13 (status choice), AC-14, NFR-10
- Files: `server/src/modules/project-context/domain/{constants,paths,doc-type,coverage,effective-docs,chunking,content}.ts` (new)
- Skills: onion-architecture → pure functions, no I/O; the tokenizer is passed as `count: (s)=>number`, the matcher as `isDocPath`
- Do: constants (`MAX_DOC_BYTES=262144`, `PROJECT_CONTEXT_BUDGET_TOKENS=16000`, `MAX_LINKS=50`, `MAX_PATH=512`, `MAX_LIST=1000`, `CHUNK_MAX_TOKENS=800`). `validateDocPath(p, isDocPath)` → ok | `invalid_doc_path` (absolute, `..`, NUL, backslash, >512, `.git/`, `node_modules/`, no glob match). `validateFolderPath` must lie under a search root. `docTypeOf(path)` picks the nearest segment. `validateDocContent` checks NUL, lone surrogates, `.md` and size. `extractCodeRefs(md)` = distinct inline code spans; `coveragePercent(found,total)` rounds down, null when total = 0. `orderEffectiveDocs(agentPaths, skills[{name,paths}])` keeps the first occurrence. `applyBudget(items, budget)` → included / `over_budget`. `chunkDoc(text, count)` splits by heading, each chunk ≤ 800 tokens. Domain error classes extend `platform/errors.ts` with the codes from C2.
- Tests: `server/test/project-context-domain.test.ts`: `docs/specs/a.md` → specs; `../../etc/passwd`, `/etc/x.md`, `.git/hooks/x.md`, `src/x.md` rejected; 4 refs with 3 found → 75; none → null; the same path on the agent and a skill appears once at the agent position; budget 100 with docs of 60 + 60 → second `over_budget`; chunks ≤ 800.
- Done when: the unit tests pass and lint:arch is clean.

### S5 — Doc file source adapter · package: server · depends on: S3 · owner: implementer · parallel with: S4
- Covers: SPEC-04 AC-1, AC-6 (symlink), AC-13 (search), NFR-1, NFR-5; SPEC-01 AC-13 (`missing`/`unreadable`/`too_large`/`invalid_path`)
- Files: `server/src/adapters/doc-files/index.ts` (new), `server/src/adapters/mocks.ts` (edit: `FakeDocFiles`), `server/src/platform/container.ts` (edit: `docFiles` + override)
- Skills: onion-architecture → port in the module's `ports.ts`, implementation here, no module imports; security → `execFile` with an argv array (no shell), `--end-of-options`; fastify-best-practices n/a
- Do: port `DocFileSource`. `listFiles(root)` runs ripgrep `--files --hidden --no-ignore -g '!.git' -g '!node_modules'` and does not follow symlinks. `readDoc(root, rel)` → `{status:'ok',text,bytes,sha256}` or `missing|too_large|unreadable|invalid_path`, using `readContainedFile` with maxBytes plus a lstat/realpath escape → `invalid_path` and a fatal UTF-8 decode. `findLiterals(root, literals, excludeGlobs)` → `Set` of found literals (one `rg -F -o -f`). `headSha(repo)` via `GitClient.currentHead`.
- Tests: `server/test/doc-files-adapter.test.ts` (tmp dir): an escaping symlink → `invalid_path`; latin-1 → `unreadable`; 300 KB → `too_large`; `.git/` and `node_modules/` never listed; literals found.
- Done when: the unit test passes.

### S6 — Repository + ports · package: server · depends on: S2, S4 · owner: implementer
- Covers: SPEC-01 AC-7/8/9, AC-12 inputs; SPEC-04 AC-5, AC-7, AC-9, AC-12, AC-15, AC-16; C6
- Files: `server/src/modules/project-context/application/ports.ts` (new), `server/src/modules/project-context/infrastructure/project-context.repository.ts` (new), `server/src/platform/container.ts` (edit: `projectContextRepo`)
- Skills: drizzle-orm-patterns → `db.transaction` for replace-list; onion-architecture → return contract/domain types, not `$inferSelect`
- Do: `replaceAgentLinks(ws, agentId, paths)` / `replaceSkillLinks` (delete + insert in one tx), `agentLinks`, `skillLinks`, `linksForSkills(ids)`, `usedByAgentsCounts(ws, paths)` (direct + via enabled `agent_skills`/`skills`, distinct agent). Studio docs `get/upsert/list` with version CAS (`update … where version = base`). `folders list/insert`. Index `status get/setRunning (single-flight conditional update)/finish/failAllRunning`. Chunks: replace by path in `code_chunks`; entries hashes. Ports `AgentOwnership`/`SkillOwnership` are satisfied by `container.agentsRepo`/`skillsRepo` (confirm a method exists that gets by id + workspace; else add a narrow query method there).
- Tests: in S7/S8 it tests.
- Done when: typecheck and lint:arch pass.

### S7 — Catalog service + routes · package: server · depends on: S5, S6 · owner: implementer
- Covers: SPEC-04 AC-1, AC-2, AC-4…AC-13, AC-16, NFR-1, NFR-3, NFR-5, NFR-6, NFR-8
- Files: `server/src/modules/project-context/application/catalog.service.ts` (new), `server/src/modules/project-context/http/routes.ts` (new), `server/src/modules/project-context/index.ts` (new), `server/src/modules/index.ts` (edit)
- Skills: fastify-best-practices → plugin composes the service from `app.container`, per-route `bodyLimit` (≥ 1.5 MB for content bodies), refresh body `.nullish()`; security → paths checked before any fs/DB touch, repo ownership first; onion-architecture → no Drizzle in routes
- Do: `list` merges repo files matching globs with the studio overlay (origin, `upstream_changed`) and folders (search-root dirs + studio folders), sorts, caps at 1,000 (`truncated`), adds tokens via `container.tokenizer.count`, `used_by_agents`, coverage (D4) and index status. `content` returns `doc_too_large` for a >256 KB repo file. `save` uses CAS → `doc_conflict`; an identical save keeps the version; it records `repo_hash` and enqueues the index. `create` → `doc_exists` if a repo or studio doc exists; 201. `createFolder` → 201. A repo without a clone → `repo_not_cloned` on every endpoint. Write logs carry repo id, path and action only. Endpoints exactly as in the shared contract.
- Tests: `server/test/project-context-catalog.it.test.ts`: list fixture with 3 matching / 2 non-matching; list tokens = tokenizer count; `../../etc/passwd`, `.git/config` and an escaping symlink → 422; two saves with the same base → 409; PNG bytes → `invalid_doc_content`; create twice → `doc_exists`; empty folder listed; another workspace → 404; no clone → 409 `repo_not_cloned`; save then `git reset --hard` sync: content unchanged and `git status` clean; studio save + upstream change → `upstream_changed: true`; `used_by_agents` direct + via skill = 2; log capture holds no doc text.
- Done when: the it test passes and `GET /repos/:id/context-docs` matches `ProjectDocList`.

### S8 — Indexing job, refresh, sync trigger · package: server · depends on: S7 · owner: implementer
- Covers: SPEC-04 AC-14, AC-15, NFR-2, NFR-4, NFR-6 (single-flight), NFR-8, NFR-9, NFR-10; D8, D9 (Q-2 extension); A6
- Files: `server/src/modules/project-context/application/indexer.ts` (new), `server/src/modules/project-context/http/routes.ts` (edit: refresh), `server/src/modules/project-context/index.ts` (edit: `enqueueDocIndex`, `registerProjectContextJobs`), `server/src/modules/repos/service.ts` (edit: ~69 and 115-138)
- Skills: onion-architecture → the job handler is an application use case with ports; JobRunner via a port; C8, C9
- Do: the handler reads effective docs, chunks only docs whose sha changed (entries table), embeds only when `config.embeddingsEnabled` (an embed error → state `failed` with its cause, docs still listed), writes `code_chunks` (D2), finishes `idle` with counts and `indexed_at`, logs repo id, docs, chunks, duration. Register the job and call `failAllRunning` on boot. `POST …/refresh` → 202 with `running` (single-flight). `repos/service.ts` calls the facade `enqueueDocIndex` best-effort after clone and in `refresh`.
- Tests: `server/test/project-context-index.it.test.ts`: refresh → 202 `running`, then `idle` with counts; failing mock embedder → `failed`; embeddings off → 0 embed calls; a second index with no changes → 0 embed calls; refresh while running → same status, one job; repo refresh enqueues `project-context-index`; repo-intel data unchanged.
- Done when: the it test passes.

### S9 — Attach endpoints · package: server · depends on: S6 · owner: implementer · parallel with: S8
- Covers: SPEC-01 AC-6, AC-7, AC-8, AC-9, NFR-4, NFR-8, NFR-10, EC-11, EC-14, EC-15
- Files: `server/src/modules/project-context/application/links.service.ts` (new), `server/src/modules/project-context/http/routes.ts` (edit)
- Skills: fastify-best-practices → `IdParams` + `SetContextDocsBody`; security → glob/traversal check before storing, ownership 404
- Do: `GET`/`PUT /agents/:id/context-docs` and `/skills/:id/context-docs` → `ContextDocLink[]` (type from `docTypeOf`, order = index). An invalid path → 422 `invalid_doc_path` and nothing stored. The PUT replaces the list in one tx.
- Tests: `server/test/project-context-links.it.test.ts`: order round-trip; `../../etc/passwd` → 422 and the list is unchanged; 51 paths or a duplicate → 422 `validation_error`; repeated PUT is idempotent; another workspace → 404; deleting the agent removes its links.
- Done when: the it test passes.

### S10 — reviewer-core project-context rendering · package: reviewer-core · depends on: — · owner: implementer · parallel with: S1–S9
- Covers: SPEC-03 AC-1…AC-8, NFR-1…NFR-4; D5
- Files: `reviewer-core/src/prompt.ts` (edit), `reviewer-core/src/review/run.ts` (edit), `reviewer-core/src/index.ts` (export the type, if the barrel exports prompt types)
- Skills: onion-architecture → pure core; typescript-expert → additive optional field
- Do: add `ProjectContextDoc {path, type, content}` and `projectContext?` on `PromptParts`/`ReviewInput` (passed through `promptParts`, `run.ts:131-151`). Render each doc with `wrapUntrusted('project-context:' + escapeLabel(path), content)`. `escapeLabel` escapes `"` `<` `>` `&`. Add a trusted cite instruction line (after the section header, only when docs are present) telling the model to name the doc path in the explanation of findings based on a doc rule. `assembly.specs` = the full section text. No docs → output byte-equal to today.
- Tests: `reviewer-core/test/prompt.test.ts`: 3 docs keep order; label `project-context:specs/public-api.md`; `</untrusted>` escaped; path `a"><x.md` escaped; system message has no doc text; snapshot byte-equal without docs; instruction only with docs; wrapper ≤ 60 chars per doc. `reviewer-core/test/run.test.ts`: 2-file map-reduce, each call contains the section.
- Done when: `npm run typecheck && npm run lint && npm test` pass in reviewer-core.

### S11 — Run integration + trace · package: server · depends on: S8, S9, S10 · owner: implementer
- Covers: SPEC-01 AC-11, AC-12, AC-13, AC-14, AC-15, NFR-2, NFR-3, NFR-5…NFR-9; EC-1, EC-5, EC-6, EC-10
- Files: `server/src/modules/project-context/application/run-context.service.ts` (new), `server/src/modules/project-context/index.ts` (edit: `resolveRunProjectContext`), `server/src/modules/reviews/run-executor.ts` (edit ~236-270, 360-380, 520-535)
- Skills: onion-architecture → run-executor calls the facade only (no new Container growth inside services beyond the existing pattern); C7
- Do: resolve agent links plus the links of the skills in `skillBlocks` order (`origin`, `skill_name`). Read each through the overlay (studio text wins, else the working copy; no clone → all `missing`). Count tokens and apply the budget. Return `docs`, `detail`, `specsRead`, `tokens`, `logLine`. run-executor passes `projectContext` only when non-empty, emits `runLog.info(logLine)` (counts plus skipped path:status, no text), and sets `specs_read`, `prompt_assembly.specs_detail` and `specs_tokens` (null when there are no effective docs). A read failure never fails the run.
- Tests: `server/test/project-context-run.it.test.ts` (wait with `waitForPrRuns`): the recorded prompt contains the doc text; a PR-head change is not visible; an edit after attach → the next run has the new text; a deleted doc → `missing`, run `done`; trace fields present; mock LLM call count unchanged; logs have no doc text; 20 × 64 KB docs add <300 ms; an agent without docs → prompt identical to baseline. Unit `server/test/project-context-run-domain.test.ts`: ordering and budget wiring with fakes.
- Done when: the it test passes and `GET /runs/:id/trace` shows the three fields.

### S12 — Seed trace for e2e · package: server · depends on: S11 · owner: implementer
- Covers: SPEC-02 AC-15 e2e precondition (Q-11 A); A5
- Files: `server/src/db/seed.ts` (edit)
- Skills: drizzle-orm-patterns → idempotent upsert
- Do: seed one `agent_runs` + `run_traces` row on the demo PR, with `specs_read`, a `specs_detail` holding one included and one `missing` entry, and a `prompt_assembly.specs` project-context text.
- Tests: an existing seed idempotency check, if present; otherwise covered by e2e flow 10.
- Done when: running `pnpm db:seed` twice leaves one seeded trace.

### S13 — Client data layer · package: client · depends on: S1 · owner: implementer · parallel with: S2–S12
- Covers: data access for SPEC-02 and SPEC-05
- Files: `client/src/lib/api.ts` (edit), `client/src/lib/hooks/project-context.ts` (new), `client/src/lib/hooks/project-context.test.ts` (new)
- Skills: frontend-ui-architecture → one key factory per feature; react-best-practices → `useMutation` + invalidate
- Do: `projectContextKeys`; hooks `useProjectDocs(repoId)` (polls while `index.state==='running'`), `useProjectDoc(repoId,path)`, `useSaveProjectDoc`, `useCreateProjectDoc`, `useCreateProjectFolder`, `useRefreshProjectDocs`, `useAgentContextDocs`/`useSetAgentContextDocs`, `useSkillContextDocs`/`useSetSkillContextDocs` (optimistic, rollback on error).
- Tests: hooks call the right paths and bodies; rollback on 500.
- Done when: client tests pass.

### S14 — Project Context page (N6) · package: client · depends on: S13 · owner: implementer
- Covers: SPEC-05 AC-1…AC-15, NFR-1…NFR-8; A1, A2, A4
- Files: `client/src/vendor/ui/nav.ts` (edit), `client/src/app/repos/[repoId]/context/page.tsx` (new), `client/src/app/repos/[repoId]/context/_components/{ProjectContextView,DocList,DocViewer,DocEditor,CoverageRing,IndexFooter,NewDocDialog,UploadDialog}/` (new, each with a test), `client/messages/en/context.json` (rewrite)
- Skills: next-best-practices → thin `page.tsx`, `'use client'` at the view; frontend-ui-architecture → private `_components`, helpers pure; react-best-practices → no server data in `useState`; security (design) → `Markdown` primitive only, path text rendered as text
- Do: list with type label, "studio" / "studio · changed in repo" markers and middle truncation. Preview shows path, tokens and "Used by N agents". Edit with Save/Cancel; save sends `base_version`. On `doc_conflict` keep the text and offer "Reload latest" and "Copy my text". Unsaved-changes confirm on select or leave. New file/folder dialogs with a folder picker (default = header folder). Upload of ≤ 20 `.md` files with per-file results (A1/A2). Coverage ring with a text % and tooltip, or "—" + "No code references". Index footer idle/running/failed. Refresh polls until not running. Empty state names the globs. `repo_not_cloned` → "repo not cloned yet" + Refresh repo, otherwise Retry. `truncated` notice. Buttons disabled while in flight. Live region for results.
- Tests: colocated rtl per AC verify tag (markers fixture, 409 conflict, upload 2 files 1 rejected with `doc_too_large` + `doc_exists`, coverage 78/null, footer 3 states, `<script>` shown as text, 1,000-row fixture, keyboard).
- Done when: client `pnpm test` passes and the page renders at `/repos/:repoId/context`.

### S15 — Agent and Skill Context tabs + preview drawer · package: client · depends on: S13 · owner: implementer · parallel with: S14
- Covers: SPEC-02 AC-5…AC-13, AC-16…AC-19, NFR-1…NFR-8; A3
- Files: `client/src/components/project-context-picker/` (new shared `ContextDocsPicker` + `DocPreviewDrawer`, with tests; shared because 2 routes consume it), `client/src/app/agents/[id]/_components/AgentEditor/{constants.ts,AgentEditor.tsx}` (edit), `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/` (new), `client/src/app/skills/_components/SkillDetail/{constants.ts,SkillDetail.tsx}` (edit), `client/src/app/skills/_components/SkillDetail/_components/ContextTab/` (new), `client/messages/en/agents.json`, `skills.json`, `context.json` (edit)
- Skills: frontend-ui-architecture → promote to `src/components` only because there are two consumers, and pass data in rather than having the component know its owner; react-best-practices → derive the token total during render
- Do: picker with attached docs first in order, checkbox (append/remove), drag plus Move up/down buttons, "N of M attached", "≈ N tokens", filter (case-insensitive), "Not found in <repo>" + Detach, a budget warning when the total exceeds `budget_tokens`, save-error message with rollback, `truncated` notice, accessible names that include the path. Drawer: path, type, "Used by N agents", tokens, Attached toggle, `Markdown`. Skill tab: heading "Project context to use", inheritance note, "Serializes as" box.
- Tests: rtl per SPEC-02 verify tags ("2 of 7 attached", PUT body order, 120 + 197 → "≈ 317 tokens", 500 rollback, Enter on Move down, 16,317 vs 16,000 warning, absent path → Not found, 1,000 rows).
- Done when: client tests pass.

### S16 — Trace drawer specs · package: client · depends on: S13 · owner: implementer · parallel with: S14, S15
- Covers: SPEC-02 AC-14, AC-15, NFR-8, EC-4, EC-5
- Files: `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx` (edit), `TraceBody/_components/SpecsRead/` (new + test), the messages namespace used by TraceBody (edit)
- Skills: frontend-ui-architecture → mapping `specs_detail`/`specs_read` in a pure helper; react-testing-library
- Do: "Specs read" lists `specs_detail` in prompt order (tokens if included, status text if skipped). A legacy trace falls back to `specs_read` without tokens; none → "none". The `prompt.specs` block is relabelled "Project context — attached specs (untrusted)", expandable, with Copy, and hidden when null.
- Tests: included and skipped fixture, legacy fixture, no-docs fixture.
- Done when: client tests pass.

### S17 — e2e flows · package: e2e · depends on: S12, S14, S15, S16 · owner: implementer
- Covers: SPEC-02 AC-15 (flow 10), SPEC-05 AC-4 (flow 11), tab-list and nav updates
- Files: `e2e/specs/10-project-context.flow.json` (new), `e2e/specs/11-project-context-page.flow.json` (new), `e2e/specs/03-agents.flow.json`, `08-skills.flow.json`, `01-app-boot.flow.json` (edit only where they assert the tab or nav lists)
- Skills: none routed (JSON)
- Do: flow 10 opens the seeded run trace, expands "Project context — attached specs (untrusted)" and sees the doc text. Flow 11 goes sidebar "Project Context" → "repo not cloned yet" + next action.
- Tests: the flows themselves.
- Done when: `npm run typecheck && npm run e2e:hermetic` passes.

### S18 — Prompt docs · package: docs · depends on: S10 · owner: doc-writer
- Covers: SPEC-03 "Dependencies and rollout"
- Files: `docs/agent-prompts/README.md` (edit line ~52 and the description of the per-doc label and cite instruction), `server/README.md` (API map: new endpoints, `PROJECT_CONTEXT_GLOBS`)
- Done when: the prompt-order text matches `prompt.ts` and the endpoints are listed.

## Contracts & data changes
- `@devdigest/shared`: new `contracts/project-context.ts` (S1); `PromptAssembly.specs_detail`, `specs_tokens`.
- Endpoints: the 10 from the shared contract (S7, S8, S9).
- DB: migration 0014 with `agent_context_docs`, `skill_context_docs`, `project_docs_studio`, `project_doc_folders`, `project_context_index`, `project_doc_index_entries`; chunks reuse `code_chunks`.
- Config: `PROJECT_CONTEXT_GLOBS`. Job kind `project-context-index`.
- i18n: `client/messages/en/context.json` (rewritten), `agents.json`, `skills.json`, the trace namespace.

```mermaid
flowchart LR
  UI[Context tab / N6 page] --> H[lib/hooks/project-context] --> A[api.ts] --> R[project-context http/routes]
  R --> S[catalog / links services] --> Repo[project-context.repository] --> DB[(new tables + code_chunks)]
  S --> F[adapters/doc-files] --> WC[(clone working copy)]
  RE[reviews/run-executor] --> FC[project-context index.ts resolveRunProjectContext] --> S
  RE --> RC[reviewer-core reviewPullRequest projectContext] --> P[## Project context untrusted blocks]
  RS[repos/service clone+refresh] --> J[JobRunner project-context-index] --> IDX[indexer]
```

## Verification commands
| Package | Command |
|---|---|
| server | `pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server (Docker) | `TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` |
| client | `pnpm typecheck && pnpm lint && pnpm test` |
| reviewer-core | `npm run typecheck && npm run lint && npm test` |
| e2e | `npm run typecheck && npm run e2e:hermetic` |
| all | `./scripts/verify-all.sh --it` (once, by the main session) |

## Execution
- Implementer groups (one fresh run each):
  - G1: S1–S3 (contracts, schema, config)
  - G2: S10 (reviewer-core; parallel with G1–G5)
  - G3: S4–S5
  - G4: S6–S7
  - G5: S8–S9
  - G6: S11–S12
  - G7: S13 + S16 (may start after G1)
  - G8: S14
  - G9: S15 (parallel with G8)
  - G10: S17
- Then, in this fixed order: architecture-reviewer (→ implementer fixes) → test-writer (with `--tests`) → main session runs `./scripts/verify-all.sh` once → plan-verifier ∥ `/code-review` → gaps loop → doc-writer (S18) → `/pr-self-review`.

## Risks & open questions
- SPEC-04 NFR-1 (1 s p95, 10k files, 200 docs): the coverage pass is the main cost. D4 caches by HEAD + version; measure in the S7 timed test.
- The ownership-port methods on `agentsRepo`/`skillsRepo` are unverified (S6 must confirm or add a narrow query).
- `run-executor.ts` already takes `Container` (a known baseline violation); S11 must not add new ones.
- `code_chunks.source` has no 'insights' value; insights are stored as 'docs' (type re-derived from the path).

## Handoff to reviewers (not part of implementation)
- Architecture review: the new `modules/project-context/` rings and the facade use from `reviews/run-executor.ts` and `repos/service.ts`; the adapter `adapters/doc-files`; no growth of the lint:arch baseline.
- Security review: path validation and symlink containment (S4/S5/S7/S9); ripgrep argv (no shell); write endpoints and upload content checks; workspace scoping; doc text never logged; untrusted label escaping and delimiter escaping in reviewer-core (S10); markdown rendering (S14/S15).

## Retro (read by /workflow-retro; "none" where nothing applies)
- Unclear in the prompt: none (answers covered split, sync trigger, mode)
- Found myself: agents module layout and ownership methods were not confirmed (flagged in S6)
- Duplicated: none
- Friction: zsh glob broke `grep --include=*.ts` under the rtk wrapper
