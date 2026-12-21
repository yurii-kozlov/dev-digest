# Spec: Project Context catalog (server)
Spec ID: SPEC-04
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-01 (server/specs/M5-project-context.md), SPEC-02 (client/specs/M5-project-context.md), SPEC-05 (client/specs/M5-project-context-catalog.md)
Depends on: imported repo with a local working copy · repo-intel symbol index (coverage, optional) · embeddings setting (optional)

## Problem and user
A studio user wants to see, read and maintain the project's written rules (specs, docs,
insights) of the reviewed repo in one place, the N6 "Project Context" page: browse the
markdown documents, read them, edit them, add new documents and folders, upload files,
see how well each document matches the code (coverage), and see that the documents are
indexed. SPEC-01 attaches these documents to agents and skills and puts them into runs;
this spec owns the catalog itself: discovery, reading, writing, coverage and indexing.

## Glossary
- **Project document**: a `.md` file that matches the search globs, in the repo's local
  working copy or saved in the studio (AC-9).
- **Search globs**: configured patterns that define project documents; default
  `**/{specs,docs,insights}/**/*.md`.
- **Document type**: `specs`, `docs` or `insights`, from the path (AC-2).
- **Studio-saved document**: a document created, uploaded or edited in the studio; its
  text is kept by DevDigest, not by git, and overlays the repo file with the same path
  (AC-9, Q-14).
- **Document version**: an opaque value that changes whenever the document text changes;
  used to detect concurrent edits.
- **Code reference**: an inline code span in a document (text between single backticks).
- **Coverage**: the share of a document's code references found in the repo's code (AC-13).
- **Chunk**: a section of a document stored for later retrieval (AC-14).

## Goals / Non-goals
**Goals**
- G-1 List and read the project documents of a repo with type, size, tokens, usage and coverage.
- G-2 Edit, create and upload documents and create folders, without losing them on a repo sync.
- G-3 Keep a chunk index of the documents and report its state.

**Non-goals**
- NG-1 Automatic selection of documents for a PR from the chunk index (separate follow-up feature).
- NG-2 Committing or pushing studio-saved documents to GitHub (Q-14 decision).
- NG-3 Deleting or renaming documents and folders (not in the N6 design).
- NG-4 Attaching documents and run-time injection (SPEC-01).
- NG-5 New MCP tools.
- NG-6 Reverting a studio-saved document to the repo version (follow-up).

## User stories
- US-1 (must) As a studio user, I want the server to list and serve the repo's markdown
  documents, so that I can find and read the project's rules.
- US-2 (must) As a studio user, I want to edit a document and save it, so that the rules
  the reviewer gets stay current.
- US-3 (must) As a studio user, I want to create documents and folders and upload `.md`
  files, so that I can add rules the repo does not have yet.
- US-4 (must) As a studio user, I want a coverage score per document, so that I can see
  whether a document still matches the code.
- US-5 (must) As a studio user, I want the documents indexed into chunks with a visible
  index state, so that the catalog is ready for retrieval and I can see it is up to date.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN a client requests `GET /repos/:id/context-docs`,
  the API shall return a `ProjectDocList` with every project document of the repo sorted
  by path, every folder under the search roots, the project-context budget and the index
  status. [verify: it · fixture with 3 matching, 2 non-matching files]
- AC-2 (US-1, must, ubiquitous) The API shall report for each project document its type
  (the path segment nearest to the file that is named `specs`, `docs` or `insights`), its
  size in bytes and its token count, counted the same way as the run trace counts tokens. [verify: unit · `docs/specs/a.md` → specs; it · list tokens equal trace tokens for one file]
- AC-3 (removed: merged into AC-2)
- AC-4 (US-1, must, event-driven) WHEN a client requests
  `GET /repos/:id/context-docs/content?path=<path>` for a project document, the API shall
  return its full text and version as a `ProjectDocContent`. [verify: route-inject]
- AC-5 (US-1, should, ubiquitous) The API shall report for each project document
  `used_by_agents`: the number of the workspace's agents that attach its path directly or
  through a linked skill that is enabled for that agent. [verify: it · one direct + one via skill = 2]
- AC-6 (US-1, must, unwanted) IF a path in a catalog request is absolute, contains a `..`
  segment, does not match the search globs (folders: does not lie under a search root),
  or resolves through a symlink to a location outside the working copy, THEN the API
  shall respond 422 with error code `invalid_doc_path` without reading or writing any
  file. [verify: route-inject · `../../etc/passwd`, `.git/config`, escaping symlink]
- AC-7 (US-2, must, event-driven) WHEN a client sends `PUT /repos/:id/context-docs/content`
  with a path, new text and the current document version, the API shall store the new
  text so that later list, content and run reads return it. [verify: it · content and next run show new text]
- AC-8 (US-2, must, unwanted) IF the version in a save request differs from the
  document's current version, THEN the API shall respond 409 with error code
  `doc_conflict` and keep the current text. [verify: route-inject · two saves with the same base version]
- AC-9 (US-2, must, ubiquitous) The server shall keep studio-saved documents and folders
  across a repo sync without committing or pushing them to the repo. [verify: it · save, run repo sync, content unchanged; git status of working copy unchanged]
- AC-10 (US-3, must, event-driven) WHEN a client sends `POST /repos/:id/context-docs` with
  a path where no document exists and its text, the API shall create the document and
  return it with status 201. [verify: route-inject · new doc appears in list]
- AC-11 (US-3, must, unwanted) IF the text of a created, uploaded or saved document is
  not valid UTF-8 or contains a NUL byte, or the path does not end in `.md`, THEN the API
  shall respond 422 with error code `invalid_doc_content` and store nothing. [verify: route-inject · PNG bytes as content]
- AC-12 (US-3, must, event-driven) WHEN a client sends `POST /repos/:id/context-folders`
  with a folder path under a search root, the API shall create the folder and list it in
  `folders` even while it holds no document. [verify: route-inject]
- AC-13 (US-4, must, ubiquitous) The API shall report each project document's `coverage`
  as the percentage (0–100, rounded down) of its distinct code references whose text,
  without glob characters, occurs in at least one non-document file of the working copy,
  and `null` for a document without code references. [verify: unit · 4 references, 3 found → 75]
- AC-14 (US-5, must, event-driven) WHEN a document is created, uploaded or saved, or a
  client sends `POST /repos/:id/context-docs/refresh`, the server shall re-index the
  changed documents into chunks in the background and answer the request without waiting
  for the indexing. [verify: it · refresh returns 202 with index state `running`]
- AC-15 (US-5, must, ubiquitous) The API shall report the index status with the number
  of indexed documents, the number of chunks, the time of the last completed indexing and
  the state `idle`, `running` or `failed` with the failure cause. [verify: it · failed embedder → state failed, documents still listed]
- AC-16 (US-2, must, ubiquitous) The API shall report `upstream_changed: true` for a
  studio-saved document whose repo file changed in the working copy after the studio
  save, and `false` otherwise. [verify: it · studio save, repo sync with a change to that file]

## Edge cases
- EC-1 Two tabs save the same document from the same version → AC-8 (second save gets `doc_conflict`).
- EC-2 A repo sync changes a file that was also saved in the studio → AC-9 (studio text
  kept), AC-16 (`upstream_changed`).
- EC-3 Create at a path that already exists → NFR-6 (`doc_exists`, nothing overwritten).
- EC-4 Upload of a 5 MB `.md` file, a `.png`, or a latin-1 text → NFR-5 (`doc_too_large`), AC-11.
- EC-5 Create `../outside.md`, `/etc/x.md`, `.git/hooks/x.md` or `src/x.md` (outside the
  globs) → AC-6.
- EC-6 A file `specs/x.md` is a symlink to a file outside the working copy → AC-6.
- EC-7 The repo has no working copy → NFR-6 (`repo_not_cloned` on every catalog endpoint).
- EC-8 More than 1,000 documents → NFR-5 (`truncated: true`).
- EC-9 Embeddings are disabled or the embedding call fails → AC-15 (chunks without
  vectors, or state `failed` with the cause); list, read, save and runs keep working (NFR-2).
- EC-10 A document without inline code → AC-13 (`coverage: null`).
- EC-11 Refresh while an indexing is running → NFR-6 (one indexing per repo at a time).
- EC-12 A document contains instructions aimed at the reviewer → stored as data; prompt handling is SPEC-03.
- EC-13 Path with spaces, unicode or longer than 512 characters → AC-6, NFR-5.

## Non-functional requirements
- NFR-1 (performance) `GET /repos/:id/context-docs` answers within 1 s p95 for a working
  copy of 10,000 files with 200 project documents; content read and save answer within
  300 ms p95 for a 256 KB document. [verify: it · timed on a generated fixture]
- NFR-2 (reliability) Indexing runs as a background job: it never blocks listing, reading,
  saving or review runs, ends as `idle` or `failed` within 60 s for 200 documents without
  embeddings, and a server restart during indexing ends it as `failed`, not `running`. [verify: it]
- NFR-3 (security) Every endpoint of this spec answers 404 `not_found` for a repo of
  another workspace. [verify: route-inject]
- NFR-4 (privacy) Document text leaves the machine only to the embedding provider and
  only while embeddings are enabled in the server configuration; it is never written to
  logs. [verify: it · embeddings disabled → zero embedding calls; log capture has no document text]
- NFR-5 (limits) Listing returns at most 1,000 documents (first 1,000 by path, then
  `truncated: true`); a document is at most 256 KB (larger create, upload or save → 422
  `doc_too_large`; larger repo file → listed, content refused with `doc_too_large`); paths
  at most 512 characters; `.git/` and `node_modules/` are never scanned or written;
  symlinked directories are not followed; a chunk is at most 800 tokens. [verify: unit · route-inject]
- NFR-6 (reliability) Create never overwrites (existing path → 409 `doc_exists`); a
  repeated identical save leaves the same text and version; every catalog endpoint answers
  409 `repo_not_cloned` when the repo has no working copy; at most one indexing per repo
  runs at a time and a refresh during a run is answered with the running status. [verify: route-inject · it]
- NFR-7 (reliability) The search globs come from server configuration with the default
  `**/{specs,docs,insights}/**/*.md`, dot-directories included except `.git/`; an invalid
  configured glob stops the server at boot with a message naming it. [verify: unit]
- NFR-8 (observability) Each indexing logs repo id, documents, chunks, duration and, on
  failure, the cause; each write logs repo id, path and action, never the text. [verify: it]
- NFR-9 (LLM cost and latency) Listing, coverage and indexing make 0 chat-completion
  calls; indexing sends embedding requests only for documents whose text changed since
  the last indexing. [verify: it · counting mock embedder]
- NFR-10 (compatibility) All contract changes are additive; existing code-index data and
  repo-intel results are unchanged by document indexing; MCP tool outputs are unchanged. [verify: it]

## Dependencies and rollout
Needs a repo working copy (import or repo refresh). Coverage uses only the working copy
text. Embeddings follow the existing server embeddings switch (off → chunks without
vectors). No feature flag. The chunk index is not used by review runs in M5: runs get
the full text of attached documents (SPEC-01); the index serves the N6 footer and the
future automatic selector (NG-1, Q-16).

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
- none on the server side; studio flows are in SPEC-05.

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Repo files | local working copy of the imported repo, default branch as last synced (SPEC-01 Q-2 answer) | no: repo content |
| Paths, document text, uploads | studio via the endpoints above | no: user input |
| Search globs, embeddings switch | server configuration | yes: operator config |
| Agent skill links | M2 skills | yes: server data |
| Existing repo sync behaviour | the repo sync resets the working copy to the remote branch (code reading 2026-12-18), so plain file edits would be lost | — |
| Requirements | user request 2026-12-18; Q-3 answer "everything from the N6 design is in scope" (2026-12-18) | — |
| Design | N6 "Project Context" page (image 3): file list, toolbar new/folder/upload/refresh, Preview/Edit, "Used by 3 agents", COVERAGE ring, footer "Indexed: 12 files · 1,240 chunks · last 5m ago" | — |

## Untrusted inputs
- Paths in requests (traversal, absolute, `.git/`, symlink escape, overlong) → AC-6, NFR-5.
- Uploaded and edited text (binary, non-UTF-8, NUL, oversize) → AC-11, NFR-5.
- Repo document text (prompt injection, oversize) → stored and served as data; never
  logged (NFR-4, NFR-8); prompt handling in SPEC-03.
- Text sent to the embedding provider → NFR-4.
- Another workspace's repo id → NFR-3.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | it | EC-7, EC-8 | NFR-1, NFR-5, NFR-7 | user: reader + default glob; design N6 list and folders |
| US-1 | AC-2 | must | unit, it | — | NFR-1 | designs Context tabs (type tags); user: tokens per document; Q-9 decision (user, 2026-12-18) |
| US-1 | AC-4 | must | route-inject | — | NFR-1, NFR-5 | design N6 Preview |
| US-1 | AC-5 | should | it | — | — | design N6 "Used by 3 agents" |
| US-1 | AC-6 | must | route-inject | EC-5, EC-6, EC-13 | NFR-5 | spec-writing untrusted-inputs checklist |
| US-2 | AC-7 | must | it | — | NFR-1, NFR-8 | design N6 Edit; Q-3 answer |
| US-2 | AC-8 | must | route-inject | EC-1 | NFR-6 | ux-design-review concurrent edit |
| US-2 | AC-9 | must | it | EC-2 | — | code reading: sync resets the working copy; Q-14 decision (user, 2026-12-18) |
| US-3 | AC-10 | must | route-inject | EC-3 | NFR-6 | design N6 "+" and upload; Q-3 answer |
| US-3 | AC-11 | must | route-inject | EC-4 | NFR-5 | untrusted-inputs checklist (uploads) |
| US-3 | AC-12 | must | route-inject | — | — | design N6 folder button; Q-3 answer |
| US-4 | AC-13 | must | unit | EC-10 | NFR-9 | design N6 COVERAGE ring; Q-15 decision (user, 2026-12-18) |
| US-5 | AC-14 | must | it | EC-11 | NFR-2, NFR-9 | design N6 footer and refresh; Q-3 answer; Q-16 decision (user, 2026-12-18) |
| US-5 | AC-15 | must | it | EC-9 | NFR-2, NFR-8 | design N6 footer "Indexed … last 5m ago" |
| US-2 | AC-16 | must | it | EC-2 | — | Q-14 decision (user, 2026-12-18): studio overlay, upstream change marker |
| (all) | — | — | route-inject | — | NFR-3 | spec-writing security default |
| (all) | — | — | it | — | NFR-4 | spec-writing privacy default; embeddings switch in server config |
| (all) | — | — | it | — | NFR-10 | spec-writing compatibility default |
| — | — | — | — | EC-12 | — | SPEC-03 |

## Open questions
none. Resolved 2026-12-18 by the user:
- Q-6: search globs come from the server configuration (NFR-7); a per-workspace setting is a later follow-up.
- Q-7: dot-directories such as `.devdigest/specs/` count, except `.git/` (NFR-7).
- Q-9: when a path has two type folders, the one nearest to the file wins (AC-2).
- Q-14 A: DevDigest keeps studio-saved documents itself; they overlay the repo file with the same path, survive syncs, are marked "studio" and are never committed (AC-9, AC-16, NG-2, NG-6).
- Q-15: coverage = share of the document's inline code references found in the repo's code (AC-13).
- Q-16: in M5 the chunk index serves only the N6 footer and the future automatic selector; chunks get embeddings only when embeddings are enabled (AC-14, NFR-4).
