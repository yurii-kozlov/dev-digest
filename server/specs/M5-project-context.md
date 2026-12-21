# Spec: Project Context (server)
Spec ID: SPEC-01
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-02 (client/specs/M5-project-context.md), SPEC-03 (reviewer-core/specs/M5-project-context.md), SPEC-04 (server/specs/M5-project-context-catalog.md), SPEC-05 (client/specs/M5-project-context-catalog.md)
Depends on: SPEC-04 (project documents of a repo) · M2 Skills (server/specs/M2-skills.md, legacy)

## Problem and user
A studio user configures review agents, but an agent only sees the diff, the PR text,
its skills and repo-intel context. The project's own written rules (specs, architecture
docs, incident insights such as "module `api/` must not import `db/` directly") never
reach the reviewer, so it cannot flag a change that breaks a documented invariant.
The user wants to attach chosen project documents (listed by SPEC-04) to an agent or a
skill, know how many tokens they add, and have every run include their current text as
data, with the trace showing what was read. Selection is manual for now; automatic
selection by PR content is a later feature.

## Glossary
- **Project document**, **search globs**, **document type**: as defined in SPEC-04.
- **Attached document**: a repo-relative path stored on an agent or a skill, with a position.
- **Effective documents**: the ordered, de-duplicated list of documents a run uses: the
  agent's own plus those inherited from its skills (AC-12).
- **Project-context budget**: the maximum number of tokens of document text one run may
  add: 16,000 (Q-4 answer).

## Goals / Non-goals
**Goals**
- G-2 Store attached documents per agent and per skill as ordered paths, never as text.
- G-3 On every run, read the current text of the effective documents and pass it to
  reviewer-core as untrusted project context, with no extra LLM call.
- G-4 Record in the run trace which documents were read, their tokens and why any was skipped.
- (G-1 removed: listing documents moved to SPEC-04.)

**Non-goals**
- NG-1 Automatic selection of documents from PR content (separate follow-up feature).
- NG-2 Discovery, reading, editing, creating, uploading, coverage and indexing of
  documents (SPEC-04).
- NG-3 Reading documents from the PR head: runs read the default-branch state (Q-2 answer).
- NG-4 Project context in the CI runner / agent manifest export (M6 Export to CI).
- NG-5 New MCP tools; existing MCP tool outputs stay unchanged.
- NG-6 New agent or skill versions when attached documents change: the trace records the
  exact documents of each run (Q-8 decision).

## User stories
- US-1 (removed: document discovery moved to SPEC-04 US-1)
- US-2 (must) As a studio user, I want to attach an ordered set of documents to an agent,
  so that its reviews check the project's written rules.
- US-3 (must) As a studio user, I want to attach documents to a skill, so that every
  agent using the skill inherits them.
- US-4 (must) As a studio user, I want each run to include the current text of the
  attached documents as untrusted data, so that the reviewer judges the PR against them.
- US-5 (must) As a studio user, I want the run trace to show which documents were read
  and their size in tokens, so that I can see what the model was given.

## Acceptance criteria (EARS)
- AC-1 (removed: moved to SPEC-04 AC-1)
- AC-2 (removed: moved to SPEC-04 AC-2)
- AC-3 (removed: moved to SPEC-04 AC-3)
- AC-4 (removed: moved to SPEC-04 NFR-6)
- AC-5 (removed: moved to SPEC-04 AC-4)
- AC-6 (US-2, must, unwanted) IF a path in an attach request is absolute, contains a
  `..` segment or does not match the search globs, THEN the API shall respond 422 with
  error code `invalid_doc_path` and store nothing. [verify: route-inject · `../../etc/passwd`]
- AC-7 (US-2, must, event-driven) WHEN a client sends `PUT /agents/:id/context-docs`
  with an ordered list of paths, the API shall replace the agent's attached documents
  with exactly that list in that order. [verify: route-inject · following GET returns the same order]
- AC-8 (US-3, must, event-driven) WHEN a client sends `PUT /skills/:id/context-docs`
  with an ordered list of paths, the API shall replace the skill's attached documents
  with exactly that list in that order. [verify: route-inject · following GET returns the same order]
- AC-9 (US-2, must, ubiquitous) The API shall store only the repo-relative path and the
  position of each attached document, never its text. [verify: it · document edited after attach; next run carries the new text]
- AC-10 (removed: moved to SPEC-04 AC-5)
- AC-11 (US-4, must, event-driven) WHEN a review run starts for an agent, the server
  shall pass reviewer-core the path, type and current text of each effective document as
  the PR's repo serves it through SPEC-04, which is the default-branch working copy as
  last synced plus studio-saved documents. [verify: it · recorded prompt contains the document text; PR-head change not visible]
- AC-12 (US-4, must, ubiquitous) The server shall order a run's effective documents as
  the agent's own attached documents in their order, then, for each skill that reaches
  the prompt in skill order, that skill's documents in their order, keeping only the
  first occurrence of each path. [verify: unit · same path on agent and skill appears once, at the agent's position]
- AC-13 (US-4, must, unwanted) IF an effective document does not exist in the PR's repo,
  is not valid UTF-8 text, is larger than 256 KB, or fails the path rules of SPEC-04 AC-6
  at run time, THEN the server shall record it in the trace with status `missing`,
  `unreadable`, `too_large` or `invalid_path` instead of adding it to the prompt. [verify: it · document deleted after attach; run ends `done`]
- AC-14 (US-4, must, unwanted) IF adding the next effective document would bring the
  run's project-context tokens above 16,000, THEN the server shall record that document
  with status `over_budget` instead of adding it to the prompt. [verify: unit · budget fixture 100, documents of 60 + 60 tokens]
- AC-15 (US-5, must, event-driven) WHEN a run finishes, the server shall save in its
  trace `specs_read` (included paths in prompt order), `prompt_assembly.specs_detail`
  (one entry per effective document, with status) and `prompt_assembly.specs_tokens`. [verify: it · `GET /runs/:id/trace` after run]

## Edge cases
- EC-1 A document is deleted or renamed after it was attached → AC-13 (`missing`).
- EC-2 A document is edited after it was attached (in git or in the studio) → AC-9, AC-11.
- EC-3 The same path is attached to the agent and to one of its skills, or to two skills → AC-12.
- EC-4 A linked skill is disabled globally or for this agent → AC-12 (only skills that reach the prompt contribute).
- EC-5 The PR's repo is not the repo the user browsed while attaching and the path does
  not exist there → AC-13 (`missing`) (Q-1 answer).
- EC-6 The PR itself changes an attached document → AC-11 (the run uses the default-branch
  state, not the PR's change) (Q-2 answer).
- EC-7 A symlinked document points outside the working copy → AC-13 (`invalid_path`).
- EC-8 A `.md` file is binary or in a non-UTF-8 encoding → AC-13 (`unreadable`).
- EC-9 A 5 MB `.md` file is attached → AC-13 (`too_large`).
- EC-10 The repo has no working copy when the run starts → AC-13 (every document `missing`).
- EC-11 Two studio tabs save different lists for one agent → AC-7 (last write wins).
- EC-12 The attached documents together exceed 16,000 tokens → AC-14.
- EC-13 A document tries to instruct the model or close the data block → SPEC-03 AC-2, AC-3.
- EC-14 An agent or skill is deleted → its attached documents go with it → AC-7, AC-8.
- EC-15 More than 50 paths or a duplicate path in one request → NFR-10.
- EC-16 (removed: listing limit moved to SPEC-04 EC-8)

## Non-functional requirements
- NFR-1 (removed: listing performance moved to SPEC-04 NFR-1)
- NFR-2 (performance) Reading and assembling project context adds at most 300 ms p95 to a
  run with 20 effective documents of 64 KB each. [verify: it · timed with mock LLM]
- NFR-3 (LLM cost and latency) Adding project context makes 0 additional LLM calls per
  run. [verify: it · mock LLM call count equals a run without documents]
- NFR-4 (security) Every endpoint of this spec answers 404 `not_found` for an agent or
  skill of another workspace. [verify: route-inject]
- NFR-5 (security) Document text reaches reviewer-core only as project-context documents,
  never as system prompt, skill or memory text. [verify: unit · assembled system message has no document text]
- NFR-6 (privacy) Document text leaves the machine only inside the review prompt sent to
  the agent's LLM provider; it is never written to server logs or run-log lines. [verify: it · captured logs contain no document text]
- NFR-7 (observability) Each run's live log has one line with the number of included
  documents, their total tokens, and each skipped path with its status. [verify: it]
- NFR-8 (reliability) A failure to read any document never fails the run; the run ends
  `done` when the LLM call succeeds. A repeated identical `PUT` leaves the same stored
  list. [verify: it]
- NFR-9 (compatibility) An agent with no effective documents produces a prompt identical
  to today's; traces saved before this feature (no `specs_detail`) still parse; all
  contract changes are additive; MCP tool outputs are unchanged. [verify: it · prompt snapshot; unit · legacy trace fixture]
- NFR-10 (limits) At most 50 attached paths per agent or skill and no duplicates (else
  422 `validation_error`); paths at most 512 characters; per-document cap 256 KB;
  project-context budget 16,000 tokens per run (Q-4 answer). [verify: route-inject · unit]
- NFR-11 (removed: search-glob configuration moved to SPEC-04 NFR-7)

## Dependencies and rollout
Needs SPEC-04 (documents of a repo) and the M2 skills module (skill links, enabled
flags). No feature flag: agents and skills start with no attached documents, so
existing runs are unchanged (NFR-9). Existing traces keep `specs_read: []`.
Acceptance demo (user's scenario, manual, LLM output is not deterministic): attach a
document with the invariant "module `api/` must not import `db/` directly", open a PR
that adds such an import, run the agent; the finding names that document (SPEC-03 AC-7).

### Shared contract (identical in SPEC-01, SPEC-02, SPEC-04, SPEC-05)
Additive changes to `@devdigest/shared` (both copies):
- `ProjectDocType` = `"specs" | "docs" | "insights"`.
- `ProjectDoc` = `{ path: string (repo-relative, "/"-separated), type: ProjectDocType, size_bytes: int, tokens: int, used_by_agents: int, coverage: int (0–100) | null, version: string, origin: "repo" | "studio", upstream_changed: boolean }`.
- `ProjectContextIndexStatus` = `{ state: "idle" | "running" | "failed", indexed_files: int, chunks: int, indexed_at: string (ISO 8601) | null, error: string | null }`.
- `ProjectDocList` = `{ repo_id: string, globs: string[], branch: string, budget_tokens: int, docs: ProjectDoc[] (sorted by path), folders: string[] (sorted), truncated: boolean, index: ProjectContextIndexStatus }`.
- `ProjectDocContent` = `ProjectDoc & { content: string }`.
- `SaveProjectDocBody` = `{ path: string, content: string, base_version: string }`.
- `CreateProjectDocBody` = `{ path: string, content: string }`.
- `CreateProjectFolderBody` = `{ path: string }`.
- `ContextDocLink` = `{ path: string, order: int, type: ProjectDocType }`.
- `SetContextDocsBody` = `{ paths: string[] }` (ordered, unique, at most 50).
- `PromptAssembly` gains `specs_detail: ProjectContextDetail[] | null` and `specs_tokens: int | null`;
  `ProjectContextDetail` = `{ path: string, type: ProjectDocType, origin: "agent" | "skill", skill_name: string | null, tokens: int, status: "included" | "missing" | "unreadable" | "too_large" | "invalid_path" | "over_budget" }`.
  `RunTrace.specs_read` keeps its shape (`string[]`, included paths in prompt order).
- Endpoints: `GET /repos/:id/context-docs` → `ProjectDocList` ·
  `GET /repos/:id/context-docs/content?path=` → `ProjectDocContent` ·
  `PUT /repos/:id/context-docs/content` (`SaveProjectDocBody`) → `ProjectDocContent` ·
  `POST /repos/:id/context-docs` (`CreateProjectDocBody`) → 201 `ProjectDocContent` ·
  `POST /repos/:id/context-folders` (`CreateProjectFolderBody`) → 201 `{ path }` ·
  `POST /repos/:id/context-docs/refresh` → 202 `ProjectDocList` ·
  `GET /agents/:id/context-docs` → `ContextDocLink[]` ·
  `PUT /agents/:id/context-docs` (`SetContextDocsBody`) → `ContextDocLink[]` ·
  `GET /skills/:id/context-docs` → `ContextDocLink[]` ·
  `PUT /skills/:id/context-docs` (`SetContextDocsBody`) → `ContextDocLink[]`.
- Errors (`{ error: { code, message, details } }`): 404 `not_found`, 409 `repo_not_cloned`,
  409 `doc_conflict`, 409 `doc_exists`, 422 `invalid_doc_path`, 422 `doc_too_large`,
  422 `invalid_doc_content`, 422 `validation_error`.

## Affected e2e flows
- none on the server side (route-inject and it cover it); studio flows are in SPEC-02.

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Document text at run time | SPEC-04 (default-branch working copy as last synced + studio-saved documents) | no: repo or user content |
| Paths in attach requests | studio via the endpoints above | no: user input |
| Agent's skill links and enabled flags | M2 skills (`AgentSkillLink`) | yes: server data |
| Trace fields | `RunTrace`, `PromptAssembly` in `@devdigest/shared` | server-computed |
| Requirements | user request 2026-12-18 (manual selection, paths not text, `## Project context` untrusted with delimiters and guard, trace `specs_read` with tokens, no extra LLM call, api/db demo) | — |
| User decisions | Q-1 A, Q-2 A, Q-4 A, Q-5 A, Q-8 A, Q-14 A, P-2 accepted (2026-12-18) | — |
| Designs | Agent editor "Context" tab; Skill editor "Context (project docs)"; Agent run drawer trace (images 4–6, 2026-12-18) | — |

## Untrusted inputs
- Paths sent by the client: traversal, absolute, outside globs, overlong → AC-6, NFR-10.
- Document text: prompt injection → passed only as untrusted project context (NFR-5,
  SPEC-03 AC-2, AC-3); oversize → AC-13, AC-14; binary / non-UTF-8 → AC-13; symlink
  escape at run time → AC-13; never logged → NFR-6.
- Another workspace's ids → NFR-4.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-2 | AC-6 | must | route-inject | — | NFR-10 | spec-writing untrusted-inputs checklist |
| US-2 | AC-7 | must | route-inject | EC-11, EC-14 | NFR-8, NFR-10 | design Agent Context tab |
| US-3 | AC-8 | must | route-inject | EC-14 | NFR-10 | design Skill Context tab |
| US-2 | AC-9 | must | it | EC-2 | — | user: metadata stores paths, not text |
| US-4 | AC-11 | must | it | EC-2, EC-6 | NFR-2, NFR-3, NFR-5, NFR-6 | user: run-executor reads files before the run; Q-2 answer A |
| US-4 | AC-12 | must | unit | EC-3, EC-4 | — | design Skill tab "Any agent using this skill inherits"; Q-5 decision (user, 2026-12-18) |
| US-4 | AC-13 | must | it | EC-1, EC-5, EC-7, EC-8, EC-9, EC-10 | NFR-7, NFR-8 | Q-1 answer A; ux-design-review missing state |
| US-4 | AC-14 | must | unit | EC-12 | NFR-10 | Q-4 answer A |
| US-5 | AC-15 | must | it | — | NFR-7, NFR-9 | user: trace shows `specs_read`, docs, tokens; P-2 accepted (skipped statuses) |
| (all) | — | — | route-inject | EC-15 | NFR-4, NFR-10 | spec-writing security default; Q-4 answer A |
| (all) | — | — | it | — | NFR-9 | insight `server/INSIGHTS.md:19` (trace is saved after status done: tests wait for the trace) |
| — | — | — | — | EC-13 | NFR-5 | SPEC-03 AC-2, AC-3 |

## Open questions
none. Resolved 2026-12-18 by the user: Q-1 A (path resolved in the PR's repo), Q-2 A
(default branch), Q-4 A (256 KB / 16,000 tokens / 50), Q-5 A (agent documents first,
AC-12), Q-8 A (no new versions, NG-6).
