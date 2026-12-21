# Spec: Onboarding Generator (server)
Spec ID: SPEC-06
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-07 (client/specs/M5-onboarding-generator.md)
Depends on: imported repo with a local working copy · repo-intel index (optional, see AC-11) · LLM provider key for the "Onboarding Tour" feature model (optional, see AC-11)

## Problem and user
A developer who opens an unfamiliar repository in DevDigest gets pull requests and
findings, but no help with the repository itself: what it is built from, which files
matter, how to run it, what to read first and where to start contributing. repo-intel
already knows much of this (symbols, import graph, file ranks, HTTP routes), but nothing
presents it. This spec adds a per-repo onboarding tour: facts are collected
deterministically, one structured LLM call turns them into five sections, and when the
index or the model is not usable the user gets a deterministic skeleton that says so.
The studio page is SPEC-07.

## Glossary
- **Onboarding tour** (tour): a stored, read-only guide to one repo with five sections,
  shared by everyone in the workspace. Not the "Add repository" screen at `/onboarding`.
- **Facts**: data about the repo computed without an LLM: stack, structure, HTTP routes,
  scripts, file ranks, import counts, run commands and first-task signals.
- **Working copy**: the local clone of the repo, at the last synced commit. It holds one
  commit, without history.
- **Source file**: a TypeScript, JavaScript, Python or Go file of the working copy outside
  dependency and build output folders.
- **Usable index**: a repo-intel index with status `full` or `partial` that has an import
  graph and at least one ranked file. The index covers TypeScript and JavaScript only.
- **Partial tour**: a tour built from a usable index that covers fewer source files than
  the working copy holds.
- **AI tour**: a tour whose texts come from the model.
- **Skeleton**: a tour built from facts only, without LLM text.
- **Tour commit**: the last indexed commit, or the working copy's commit when there is no
  usable index.
- **Rank**: importance of a file, PageRank over the import graph × (1 + hotness).
- **Hotness**: how often a file changed recently. It is 0 for every file in this version,
  because the working copy has no history.
- **Entry point**: an indexed file named by a `package.json` as main or bin, or in its
  start or dev script.
- **Package folder**: the repo root, or a folder at most 2 levels below it, that holds a
  manifest listed under "Run command rules".

## Goals / Non-goals
**Goals**
- G-1 Produce a five-section onboarding tour per repo from deterministic facts and one LLM call.
- G-2 Keep file order, file paths and commands deterministic and grounded in the repo.
- G-3 Always return something honest: a tour, a partial tour, or a skeleton with its reason.

**Non-goals**
- NG-1 The "Add repository" screen at `/onboarding`: unchanged.
- NG-2 Per-user progress, checklists or quizzes, and an introduction to DevDigest itself.
- NG-3 Running any command or code of the analysed repo.
- NG-4 Raising the repo-intel limit of 5,000 files, or indexing Python and Go: those
  repos get commands and structure, but no import graph.
- NG-5 Writing the tour into the repo or a folder.
- NG-6 New MCP tools.
- NG-7 Measuring hotness from git history or pull requests.
- NG-8 Fetching or re-indexing the repo as part of a generation.
- NG-9 First tasks from GitHub issues.

## User stories
- US-1 (must) As a developer new to a repo, I want a generated five-section tour, so that
  I understand the repo without reading it file by file.
- US-2 (must) As a developer new to a repo, I want file orders and commands computed from
  the repo itself, so that I can trust them.
- US-3 (must) As a studio user, I want an honest skeleton when the index or the model is
  not usable, so that I still get facts and know what is missing.

## Acceptance criteria (EARS)
- AC-1 (US-2, must, event-driven) WHEN onboarding facts are requested for a repo with a
  working copy, repo-intel shall return its stack (languages, frameworks, package
  managers), its top-level structure with source file counts, its HTTP routes, and its
  package scripts and Make targets. [verify: it · fixture repo with 1 manifest, 2 routes, 3 scripts]
- AC-2 (US-2, must, ubiquitous) repo-intel shall order the reading path with entry points
  first and all other files after them, each group by rank, highest first and equal ranks
  by path, with tests, type declarations, configuration files and migrations left out. [verify: unit · entry point ranked below a helper, equal ranks, one test file]
- AC-3 (US-2, must, ubiquitous) repo-intel shall select as critical paths the entry points
  and then the highest-ranked files, each with a computed reason: entry point, number of
  importing files, or number of HTTP routes. [verify: unit · fixed graph with 1 entry point]
- AC-4 (US-2, must, ubiquitous) The server shall build the "How to run locally" commands
  only by the run command rules below, in the order install, environment, services, start,
  and with the package folder in each command of a package outside the repo root. [verify: unit · one fixture per ecosystem; two nested packages, no root manifest]
- AC-5 (US-1, must, ubiquitous) The server shall derive first tasks from repo signals, each
  with the file it concerns: first source files that no test file imports, highest rank
  first, then TODO and FIXME comments in source files, by path and line. [verify: unit · 1 untested file, 1 TODO]
- AC-6 (US-1, must, event-driven) WHEN a client sends `POST /repos/:id/onboarding/generate`,
  the API shall respond 202 with an `OnboardingState` whose `state` is `generating`,
  without waiting for the generation. [verify: route-inject · delayed model]
- AC-7 (US-1, must, event-driven) WHEN a client requests `GET /repos/:id/onboarding`, the
  API shall return the repo's `OnboardingState`, with state `none` and a null tour when no
  tour was ever stored. [verify: route-inject · before, during and after a generation]
- AC-8 (US-1, must, event-driven) WHEN a generation with a usable index and a valid model
  answer finishes, the server shall store a tour with source `ai` and exactly the
  sections `architecture`, `critical_paths`, `run_locally`, `reading_path` and
  `first_tasks`, in that order. [verify: it · mock model, then read]
- AC-9 (US-2, must, unwanted) IF the model answer names a file path that is not in the
  facts, or adds, removes or reorders files or commands, THEN the server shall store the
  file lists, order and commands from the facts and drop the ungrounded link. [verify: unit · invented path, extra `curl` command, swapped order]
- AC-10 (removed: merged into AC-11)
- AC-11 (US-3, must, unwanted) WHILE the repo has no stored AI tour, IF a generation finds
  no usable index, or its model call has no configured key, fails, exceeds its time limit
  or returns output that does not match the schema, THEN the server shall store a skeleton
  with the matching `OnboardingSkeletonReason`. [verify: it · one case per reason; zero model calls without a usable index]
- AC-12 (US-3, must, state-driven) WHILE the index covers fewer source files than the
  working copy holds, the API shall report the tour's index as `partial: true` with the
  indexed and the total number of source files. [verify: it · 5,001 TypeScript files → 5,000 of 5,001; 5 TypeScript + 20 Python → 5 of 25]
- AC-13 (US-3, must, unwanted) IF the repo has no working copy, THEN the API shall respond
  409 with error code `repo_not_cloned` to every onboarding request. [verify: route-inject]
- AC-14 (US-3, must, state-driven) WHILE a section has no facts to show, the API shall
  return it with an empty item list and an `unavailable_reason`. [verify: unit · Go-only repo: reading path and critical paths unavailable, commands present]
- AC-15 (US-3, must, unwanted) WHILE the repo has a stored AI tour, IF a generation ends for
  any reason listed in AC-11, THEN the server shall keep that tour and report the reason
  and time as `last_failure` until a later generation succeeds. [verify: it · AI tour, then a failed call, then a successful one]
- AC-16 (US-3, must, state-driven) WHILE the repo's last indexed commit differs from the
  commit of the stored tour, the API shall report `outdated: true`. [verify: it · re-index at a new commit after a generation]

### Run command rules (AC-4)
A package folder gives at most 1 command per stage and ecosystem. The first match in a
cell wins; a cell without a match gives no command.

| Ecosystem | Install | Start |
|---|---|---|
| Node (`package.json`) | `<pm> install` | script `dev`, else `start`: `<pm> run <script>` (`pnpm <script>` for pnpm, `yarn <script>` for Yarn) |
| Python | `uv.lock` → `uv sync` · `poetry.lock` → `poetry install` · `Pipfile` → `pipenv install` · `requirements.txt` → `pip install -r requirements.txt` · `pyproject.toml` → `pip install .` | `manage.py` → `python manage.py runserver` · first script by name under `[project.scripts]` in `pyproject.toml` → `<script>`; prefixed with `uv run`, `poetry run` or `pipenv run` when that tool installs the package |
| Go (`go.mod`) | `go mod download` | main package in the folder → `go run .` · first `cmd/<name>` by name with a main package → `go run ./cmd/<name>` |
| Make (`Makefile`) | target `install`, else `setup`: `make <target>` | target `dev`, else `run`, else `start`: `make <target>` |

- `<pm>` is the `packageManager` field, else the lockfile's tool (pnpm, Yarn, npm), else npm.
- Environment: `.env.example` → `cp .env.example .env`, with its variable names as the comment.
- Services: a Docker Compose file → `docker compose up -d` followed by the services that
  are not built from the repo, by name.
- When a folder has a Make target for a stage, that target replaces the other ecosystems'
  commands of the same folder and stage (Q-10).
- The limit of 12 commands is filled package by package, the root first and then folders
  by path. The first package whose commands do not all fit, and every package after it, is
  left out, and the section reports the number of commands left out as `omitted_count`.

## Edge cases
- EC-1 Repo with more than 5,000 source files → AC-12.
- EC-2 Index status is `full` although files over the limit were left out → AC-12 (the
  counts decide, not the status).
- EC-3 Index is `partial` because one file failed to parse → AC-8 (still a usable index).
- EC-4 Import graph could not be built → AC-11, AC-15.
- EC-5 Python-only or Go-only repo → AC-11 (skeleton, reason `no_supported_files`), with
  stack, structure, commands and TODO tasks (AC-1, AC-4, AC-5); reading path and critical
  paths are unavailable (AC-14).
- EC-6 repo-intel is switched off in the server configuration → AC-11, AC-15.
- EC-7 Repo was just added: the clone or the first index is still running → AC-13, then AC-11.
- EC-8 Monorepo without a root package manifest → AC-4.
- EC-9 Script or folder name with shell metacharacters → NFR-5.
- EC-10 Second generate request while one is running → NFR-3.
- EC-11 API restart during a generation → NFR-3.
- EC-12 Repo text contains instructions aimed at the model → NFR-6, AC-9.
- EC-13 No untested files and no TODO comments → AC-14.
- EC-14 Repo deleted during a generation → NFR-3.
- EC-15 Regenerating fails while an AI tour exists → AC-15.
- EC-16 PageRank puts widely imported helper files before the entry point → AC-2.
- EC-17 The index moves to a newer commit than the tour → AC-16.
- EC-18 Mixed repo, for example a Python service with a small TypeScript part → AC-12 (AI
  tour, marked partial).
- EC-19 No entry point, or the manifest names only a build output file → AC-2 (rank order only).
- EC-20 Several ecosystems or packages give more than 12 commands → AC-4, NFR-8.
- EC-21 A folder has both a Makefile and a Node, Python or Go manifest → AC-4 (Q-10).
- EC-22 Regenerating fails while only a skeleton exists → AC-11 (a new skeleton replaces it).

## Non-functional requirements
- NFR-1 (performance) `GET /repos/:id/onboarding` and the 202 answer of the generate
  request take at most 300 ms p95 on the seeded dev DB; facts for a working copy with
  5,000 source files take at most 10 s. [verify: it · timed on a generated fixture]
- NFR-2 (LLM cost and latency) One generation makes one structured model request, plus at
  most 1 repair request after schema-invalid output, with the model chosen for
  "Onboarding Tour" in Settings; input is at most 16,000 tokens (lowest-ranked facts are
  cut first), output at most 4,000; a generation ends within 90 s. Reading a tour, and
  generating without a usable index, make 0 model calls. [verify: it · counting mock model, 5,000-file facts]
- NFR-3 (reliability) At most 1 generation per repo runs at a time and a generate request
  during it is answered 202 with the running state; a generation interrupted by an API
  restart or by deleting the repo leaves no repo in `generating` for more than 120 s and
  keeps the previously stored tour. [verify: it · double request, restart, delete]
- NFR-4 (security) Both endpoints answer 404 `not_found` for a repo of another workspace. [verify: route-inject]
- NFR-5 (security) A command is left out when a script, target, service, file or folder
  name in it contains a character outside `A–Z a–z 0–9 . _ : / @ -` or starts with `-`; 0
  commands of the analysed repo are executed. [verify: unit · script `dev; rm -rf ~`, Make target `$(shell id)`]
- NFR-6 (security) All repo text sent to the model is delimited as untrusted data, and
  100 % of model answers are validated against the schema before they are stored. [verify: unit · README with injected instructions]
- NFR-7 (privacy) Only facts, symbol signatures and the first 8 KB of the root README go
  to the model provider; values from environment files (0 bytes) are never read into
  facts, prompts, responses or logs, only variable names from the example file. [verify: unit · example file with `KEY=secret`]
- NFR-8 (limits) A tour has at most 8 reading-path files, 6 critical paths, 12 commands
  and 5 first tasks; a section text is at most 4,000 characters and an item text at most
  200; a diagram has at most 12 nodes. [verify: unit · oversized facts and model answer; 7 packages → 12 commands or fewer and `omitted_count`]
- NFR-9 (reliability) For the same commit and index, two fact collections return
  byte-identical results. [verify: it · two runs]
- NFR-10 (observability) Each generation logs repo id, source, failure reason, duration,
  model, tokens and cost in 1 record, without repo text or model output. [verify: it · log capture]
- NFR-11 (compatibility) Contract changes are additive: a stored or sent `Onboarding`
  value without the new fields still parses, and 0 fields of review prompts, blast radius
  and MCP outputs change. [verify: unit · existing contract fixture; it]

## Dependencies and rollout
Needs an imported repo with a working copy. The "Onboarding Tour" entry in Settings →
Feature Models already exists and is used as is. No feature flag. Existing repos start in
state `none`; nothing is generated until a user asks. A generation uses the current index
and working copy; it does not fetch new code.

### Shared contract (identical in SPEC-06, SPEC-07)
Additive changes to `@devdigest/shared` (both copies):
- `OnboardingSectionKind` = `"architecture" | "critical_paths" | "run_locally" | "reading_path" | "first_tasks"`.
- `OnboardingItem` = `{ path: string | null (repo-relative), command: string | null, text: string (plain text, may be empty) }`.
- `OnboardingSection` keeps `{ kind, title, body (markdown), diagram (mermaid) | null, links }` and gains optional `items: OnboardingItem[]` (ordered), `unavailable_reason: string | null` and `omitted_count: int` (items left out by a limit, default 0).
- `OnboardingSkeletonReason` = `"index_unavailable" | "no_supported_files" | "llm_not_configured" | "llm_failed" | "llm_timeout" | "llm_invalid_output"`; `no_supported_files` means the working copy has no TypeScript or JavaScript file.
- `OnboardingTour` = `{ source: "ai" | "skeleton", skeleton_reason: OnboardingSkeletonReason | null, generated_at: string (ISO 8601), commit_sha: string, index: { files_indexed: int, files_total: int, partial: boolean }, model: string | null, cost_usd: number | null, sections: OnboardingSection[] (exactly 5, in the order of OnboardingSectionKind) }`.
- `OnboardingState` = `{ repo_id: string, state: "none" | "generating" | "ready", tour: OnboardingTour | null, outdated: boolean, last_failure: { reason: OnboardingSkeletonReason, failed_at: string (ISO 8601) } | null }`; while `generating`, `tour` is the previously stored tour or null; `last_failure` is set only while an AI tour was kept after a failed generation.
- Endpoints: `GET /repos/:id/onboarding` → `OnboardingState` ·
  `POST /repos/:id/onboarding/generate` (no body) → 202 `OnboardingState`.
- Errors (`{ error: { code, message, details } }`): 404 `not_found`, 409 `repo_not_cloned`.

## Affected e2e flows
- none on the server side; studio flows are in SPEC-07.

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Symbols, import graph, ranks, HTTP routes | repo-intel index | derived from untrusted repo content |
| Manifests, lockfiles, Makefiles, compose files, example env file, README, TODO comments | working copy of the imported repo | no: repo content |
| Section texts, diagram | LLM provider | no: model output |
| Model choice | Settings → Feature Models, `onboarding` | yes: user setting |
| Repo id | studio | no: user input |
| Requirements | user request 2026-12-22, including the pipeline notes (facts from repo-intel, PageRank × (1 + hotness) as an example, one LLM call, skeleton with honest status) | — |
| Decisions | user answers to Q-1 to Q-10 and P-1 to P-4, 2026-12-22 | — |
| Design | two "Onboarding Tour" screenshots, 2026-12-22 (sections 1–4; First tasks and all non-happy states are not designed) | — |
| Existing limits | code reading 2026-12-22: index covers at most 5,000 TypeScript/JavaScript files, chosen alphabetically; clones hold one commit; hotness is always 0 | — |

## Untrusted inputs
- Repo files in the prompt (prompt injection) → NFR-6, AC-9; size → NFR-2, NFR-7, NFR-8.
- Script, target, service and folder names shown as copyable commands → NFR-5, AC-9.
- Model output (invented paths, commands, HTML, invalid JSON) → AC-9, AC-11, AC-15, NFR-6;
  rendering rules in SPEC-07.
- Secrets in environment files → NFR-7.
- Another workspace's repo id → NFR-4.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-2 | AC-1 | must | it | EC-5 | NFR-1, NFR-9 | user: repo-intel collects stack, structure, routes, scripts; Q-8 (user, 2026-12-22) |
| US-2 | AC-2 | must | unit | EC-16, EC-19 | NFR-8, NFR-9 | user: PageRank × (1 + hotness); Q-5, P-2 (user, 2026-12-22) |
| US-2 | AC-3 | must | unit | — | NFR-8 | design "Critical paths" |
| US-2 | AC-4 | must | unit | EC-5, EC-8, EC-9, EC-20, EC-21 | NFR-5, NFR-8 | design "How to run locally"; Q-8, Q-10 (user, 2026-12-22) |
| US-1 | AC-5 | must | unit | EC-5, EC-13 | NFR-8 | Q-4 (user, 2026-12-22) |
| US-1 | AC-6 | must | route-inject | EC-10, EC-11, EC-14 | NFR-1, NFR-3 | design "Regenerate"; Q-7 (user, 2026-12-22); ux-design-review in-progress state |
| US-1 | AC-7 | must | route-inject | — | NFR-1, NFR-4 | design page; Q-1 (user, 2026-12-22); ux-design-review empty state |
| US-1 | AC-8 | must | it | EC-3 | NFR-2, NFR-8 | user: one structured call → five sections; design nav order |
| US-2 | AC-9 | must | unit | EC-12 | NFR-6 | user: deterministic facts; untrusted-inputs checklist (LLM output) |
| US-3 | AC-11 | must | it | EC-4, EC-5, EC-6, EC-7, EC-22 | NFR-2 | user: degraded index or failed call → skeleton with honest status; P-1 (user, 2026-12-22) |
| US-3 | AC-12 | must | it | EC-1, EC-2, EC-18 | — | Q-2 (user, 2026-12-22) |
| US-3 | AC-13 | must | route-inject | EC-7 | — | Q-3 (user, 2026-12-22); SPEC-04 `repo_not_cloned` |
| US-3 | AC-14 | must | unit | EC-5, EC-13 | — | user: honest status |
| US-3 | AC-15 | must | it | EC-4, EC-6, EC-15 | NFR-3 | P-1 (user, 2026-12-22) |
| US-3 | AC-16 | must | it | EC-17 | — | P-4 (user, 2026-12-22) |
| (all) | — | — | route-inject | — | NFR-4 | spec-writing security default |
| (all) | — | — | unit | — | NFR-7 | Q-6 (user, 2026-12-22) |
| (all) | — | — | it | — | NFR-10 | spec-writing observability default |
| (all) | — | — | unit, it | — | NFR-11 | spec-writing compatibility default; existing `Onboarding` contract |

## Open questions
none. Resolved 2026-12-22 by the user (IDs shared with SPEC-07):
- Q-1 A: a read-only tour per repo; "Add repository" stays as it is (NG-1, NG-2).
- Q-2 A: a repo above the index limit gets an AI tour marked partial with both counts (AC-12).
- Q-3 A: no tour without a working copy (AC-13).
- Q-4 A: first tasks come from repo signals (AC-5).
- Q-5 A: hotness stays 0 in this version (NG-7).
- Q-6 A: limits accepted; only facts, signatures and 8 KB of README are sent (NFR-2, NFR-7, NFR-8).
- Q-7 A: a generation uses the current index (NG-8).
- Q-8 B: commands for Node, Docker Compose, Python, Go and Make (AC-4).
- Q-9 A: the tour is not written into the repo folder (NG-5).
- Q-10 A: when a folder has both a Makefile and another manifest, the Make target is shown for that stage (AC-4).
- P-1 accepted: a failed generation replaces nothing while an AI tour exists (AC-11, AC-15).
- P-2 accepted: the reading path starts with the entry points (AC-2).
- P-3 accepted: SPEC-07 AC-15.
- P-4 accepted: an outdated tour is marked (AC-16).
