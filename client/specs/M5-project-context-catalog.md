# Spec: Project Context page (client)
Spec ID: SPEC-05
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-01 (server/specs/M5-project-context.md), SPEC-02 (client/specs/M5-project-context.md), SPEC-04 (server/specs/M5-project-context-catalog.md)
Depends on: SPEC-04 (endpoints and contract)

## Problem and user
A studio user cannot see which written project rules (specs, docs, insights) exist in
the reviewed repo, cannot keep them current from the studio, and cannot tell whether a
document still matches the code. This spec adds the N6 "Project Context" page: a file
list of the active repo's project documents, a Preview/Edit pane, toolbar actions to
create a document, create a folder, upload `.md` files and refresh, "Used by N agents",
a Coverage ring per document and an index status footer. Attaching documents to agents
and skills is SPEC-02.

## Glossary
- **Project document**, **document type**, **studio-saved document**, **document
  version**, **coverage**, **chunk**: as defined in SPEC-04.
- **Active repo**: the repo selected in the sidebar repo switcher.

## Goals / Non-goals
**Goals**
- G-1 Browse and read the active repo's project documents.
- G-2 Edit, create and upload documents and create folders from the studio.
- G-3 Show coverage per document and the state of the document index.

**Non-goals**
- NG-1 Deleting or renaming documents and folders (not in the N6 design).
- NG-2 Attaching documents from this page (SPEC-02 Context tabs).
- NG-3 Committing or pushing edits to GitHub (SPEC-04 Q-14 decision: DevDigest keeps
  studio-saved documents itself).
- NG-4 Reverting a studio-saved document to the repo version (follow-up).

## User stories
- US-1 (must) As a studio user, I want a Project Context page that lists and previews the
  repo's markdown documents, so that I know which project rules exist.
- US-2 (must) As a studio user, I want to edit a document in the studio and save it, so
  that the rules given to reviewers stay current.
- US-3 (must) As a studio user, I want to create documents and folders and upload `.md`
  files, so that I can add rules the repo does not have yet.
- US-4 (must) As a studio user, I want to see each document's coverage and the index
  state, so that I know whether documents match the code and are indexed.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN the user opens the Project Context page from the
  sidebar item "Project Context" under Workspace, the studio shall list the active repo's
  folders and project documents with path, a text type label, a "studio" marker on
  studio-saved documents and the marker "studio · changed in repo" when
  `upstream_changed` is true. [verify: rtl · 3-document list response with both markers]
- AC-2 (US-1, must, event-driven) WHEN the user selects a document, the studio shall show
  its rendered markdown in Preview mode with its path, token count and "Used by N agents". [verify: rtl]
- AC-3 (US-1, must, state-driven) WHILE the active repo has no project documents, the
  studio shall show an empty state that names the search globs and offers "New file",
  "Upload" and "Refresh". [verify: rtl · empty `docs` list]
- AC-4 (US-1, must, unwanted) IF loading the document list fails, THEN the studio shall
  show a message naming the cause ("repo not cloned yet" for `repo_not_cloned`, otherwise
  the API error) with one next action (Refresh repo or Retry). [verify: e2e · 11-project-context-page (seeded repo has no working copy)]
- AC-5 (US-2, must, event-driven) WHEN the user switches a selected document to Edit, the
  studio shall show its markdown text in an editable field with Save and Cancel actions. [verify: rtl]
- AC-6 (US-2, must, event-driven) WHEN the user saves an edited document, the studio shall
  send the text with the version it was loaded at and show the saved document in Preview
  mode. [verify: rtl · PUT body carries base_version]
- AC-7 (US-2, must, unwanted) IF a save is answered with `doc_conflict`, THEN the studio
  shall keep the user's unsaved text and offer "Reload latest" and "Copy my text". [verify: rtl · 409 doc_conflict]
- AC-8 (US-2, must, state-driven) WHILE a document has unsaved edits, WHEN the user selects
  another document or leaves the page, the studio shall ask for confirmation before
  discarding the edits. [verify: rtl]
- AC-9 (US-3, must, event-driven) WHEN the user confirms "New file" with a name, the
  studio shall create the document in the folder chosen in the dialog (default: the
  folder shown in the list header) and open it in Edit mode. [verify: rtl · POST path under `.devdigest/specs/`]
- AC-10 (US-3, must, event-driven) WHEN the user confirms "New folder" with a name, the
  studio shall create the folder and show it in the list. [verify: rtl]
- AC-11 (US-3, must, event-driven) WHEN the user uploads one or more `.md` files, the
  studio shall create one document per file in the folder chosen in the dialog (default:
  the folder shown in the list header) and report the result of each file. [verify: rtl · 2 files, 1 rejected]
- AC-12 (US-3, must, unwanted) IF a name or uploaded file is rejected (not `.md`, larger
  than 256 KB, invalid path, already exists, not UTF-8 text), THEN the studio shall show
  the reason for that file and keep the other files' results. [verify: rtl · 422 doc_too_large and 409 doc_exists]
- AC-13 (US-4, must, ubiquitous) The studio shall show for the selected document a
  Coverage ring with the percentage as text and a tooltip that explains what coverage
  measures, or "—" with "No code references" when coverage is null. [verify: rtl · coverage 78 and null]
- AC-14 (US-4, must, ubiquitous) The studio shall show in the list footer the index state
  as "Indexed: N files · N chunks · last <relative time>", "Indexing…" while running, or
  "Indexing failed" with the cause. [verify: rtl · idle, running, failed fixtures]
- AC-15 (US-4, must, event-driven) WHEN the user activates Refresh, the studio shall
  request a refresh and update the list and the footer until the index state leaves
  `running`. [verify: rtl · 202 then idle]

## Edge cases
- EC-1 The document list is still loading → NFR-1.
- EC-2 Another tab saved the same document → AC-7.
- EC-3 The user leaves with unsaved edits → AC-8.
- EC-4 Upload of a `.png`, a 5 MB file, or an existing name → AC-12.
- EC-5 A file or folder name with `/`, `..`, or leading `.git` → AC-12 (`invalid_doc_path`).
- EC-6 Long path, unicode name → NFR-6.
- EC-7 Document markdown contains raw HTML, `<script>` or `javascript:` links → NFR-5.
- EC-8 1,000+ documents → NFR-7.
- EC-9 The active repo changes while the page is open → AC-1 (the list reloads for the new
  repo), AC-8 (unsaved edits ask first).
- EC-10 Indexing fails (embedding provider error) → AC-14; list, preview and edit keep working.
- EC-11 Upstream changed a file the user edited in the studio → AC-1 (the studio text
  stays in effect and the row shows "studio · changed in repo"; SPEC-04 AC-16).
- EC-12 Double click on Save or Create → NFR-8.

## Non-functional requirements
- NFR-1 (performance) Every list load, selection, save, create, upload and refresh shows
  visible feedback within 100 ms of the user action; the list renders 1,000 documents
  within 300 ms after the response. [verify: rtl · 1,000-row fixture; manual timing in browser]
- NFR-2 (accessibility, WCAG 2.1.1 / 2.1.2) Every action (select, Preview/Edit switch,
  save, cancel, new file, new folder, upload, refresh, dialogs) is operable by keyboard;
  dialogs trap focus only while open and return focus on close. [verify: rtl · keyboard events]
- NFR-3 (accessibility, WCAG 4.1.2 / 2.5.8 / 1.4.1) Icon-only toolbar buttons ("New
  file", "New folder", "Upload", "Refresh") have accessible names; targets are at least
  24 × 24 CSS px; the Coverage value is shown as text, not by ring colour alone. [verify: rtl · getByRole name]
- NFR-4 (accessibility, WCAG 4.1.3 / 1.4.3 / 1.4.11) Save, create, upload and index
  results are announced through a live region without moving focus; text contrast at
  least 4.5:1, ring and focus indicator at least 3:1. [verify: rtl · role=status; manual · contrast check]
- NFR-5 (security) Document markdown and names are rendered without executing raw HTML
  or scripts; `javascript:` and `data:` links are not clickable. [verify: rtl · `<script>` fixture is shown as text]
- NFR-6 (limits) Paths longer than the row width are truncated in the middle with the full
  path available on hover, focus and to screen readers. [verify: rtl]
- NFR-7 (limits) WHILE the list response has `truncated: true`, the page shows "Showing
  the first 1,000 documents"; one upload accepts at most 20 files. [verify: rtl]
- NFR-8 (reliability) Save, Create and Upload are disabled while their request is in
  flight, so a double click sends one request. [verify: rtl]

## Dependencies and rollout
Needs SPEC-04. No feature flag: the nav item appears for everyone.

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
- `e2e/specs/11-project-context-page.flow.json` (new): open "Project Context" from the
  sidebar on the seeded repo (no working copy) and see the "repo not cloned yet" state
  with its next action (AC-4). Read-only, no model call.
- `e2e/specs/01-app-boot.flow.json`: the sidebar gains the "Project Context" item (only if
  the flow asserts the nav item list).

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Document list, content, index status | SPEC-04 endpoints | no: repo content rendered as markdown |
| Edited text, file and folder names, uploaded files | user | no: user input |
| Design | N6 "Project Context" page (image 3, 2026-12-18) | — |
| Decisions | Q-3 answer "everything from the N6 design is in scope"; Q-14 A (DevDigest keeps studio-saved documents); Q-15 coverage confirmed; Q-17 A (user, 2026-12-18) | — |

## Untrusted inputs
- Document markdown and names → NFR-5, NFR-6.
- Uploaded files (type, size, encoding) → AC-12 (server-side rules in SPEC-04 AC-11, NFR-5); at most 20 per upload (NFR-7).
- New file and folder names (traversal, `.git`) → AC-12 (SPEC-04 AC-6).
- No secrets are handled by this feature.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | rtl | EC-1, EC-6, EC-8, EC-9, EC-11 | NFR-1, NFR-6, NFR-7 | design N6 list; user: discover all specs/md docs; Q-14 decision |
| US-1 | AC-2 | must | rtl | EC-7 | NFR-5 | design N6 Preview, "Used by 3 agents" |
| US-1 | AC-3 | must | rtl | — | — | ux-design-review empty state |
| US-1 | AC-4 | must | e2e · 11-project-context-page | — | NFR-4 | ux-design-review error / missing-config state |
| US-2 | AC-5 | must | rtl | — | NFR-2 | design N6 Edit toggle; Q-3 answer |
| US-2 | AC-6 | must | rtl | EC-12 | NFR-4, NFR-8 | design N6 Edit; Q-3 answer |
| US-2 | AC-7 | must | rtl | EC-2 | NFR-4 | ux-design-review concurrent edit |
| US-2 | AC-8 | must | rtl | EC-3, EC-9 | NFR-2 | ux-design-review navigate away mid-action |
| US-3 | AC-9 | must | rtl | EC-5, EC-12 | NFR-2, NFR-3, NFR-8 | design N6 "+" button; Q-3 answer; Q-17 decision |
| US-3 | AC-10 | must | rtl | EC-5 | NFR-3 | design N6 folder button; Q-3 answer |
| US-3 | AC-11 | must | rtl | EC-4 | NFR-4, NFR-7 | design N6 upload button; Q-3 answer; Q-17 decision |
| US-3 | AC-12 | must | rtl | EC-4, EC-5 | NFR-4 | untrusted-inputs checklist (uploads) |
| US-4 | AC-13 | must | rtl | — | NFR-3, NFR-4 | design N6 COVERAGE ring; Q-15 decision (user, 2026-12-18) |
| US-4 | AC-14 | must | rtl | EC-10 | NFR-4 | design N6 footer "Indexed: 12 files · 1,240 chunks · last 5m ago" |
| US-4 | AC-15 | must | rtl | — | NFR-1 | design N6 refresh button |

## Open questions
none. Resolved 2026-12-18 by the user: Q-14 A (DevDigest keeps studio-saved documents;
upstream changes are shown as "studio · changed in repo"), Q-15 (coverage as in SPEC-04
AC-13), Q-17 A (folder picker in the dialog, defaulting to the list header folder).
