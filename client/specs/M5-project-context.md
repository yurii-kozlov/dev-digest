# Spec: Project Context (client)
Spec ID: SPEC-02
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-01 (server/specs/M5-project-context.md), SPEC-03 (reviewer-core/specs/M5-project-context.md), SPEC-04 (server/specs/M5-project-context-catalog.md), SPEC-05 (client/specs/M5-project-context-catalog.md)
Depends on: SPEC-01 and SPEC-04 (endpoints and contract) · M2 Skills UI (client/specs/M2-skills.md, legacy)

## Problem and user
A studio user cannot give the project's written rules (specs, docs, insights) to an
agent and cannot tell what a run was given. This spec adds a Context tab to the agent and
skill editors to attach project documents in order with a live token total, and a
project-context part of the run trace that lists every document read and shows the full
text sent to the model. The Project Context page itself (browse, read, edit, create,
upload, coverage, index) is SPEC-05. Selection is manual; automatic selection by PR
content is a later feature.

## Glossary
- **Project document**, **document type**, **attached document**, **effective
  documents**, **project-context budget**: as defined in SPEC-01 and SPEC-04.
- **Active repo**: the repo selected in the sidebar repo switcher.
- **Context tab**: the agent editor tab "Context" and the skill editor tab "Context".

## Goals / Non-goals
**Goals**
- G-2 Attach, detach and order documents on an agent and on a skill, with a token total.
- G-3 Show in the run trace which documents were read or skipped, their tokens and the full text sent.
- (G-1 removed: the Project Context page moved to SPEC-05.)

**Non-goals**
- NG-1 Automatic selection of documents from PR content (follow-up feature).
- NG-2 The Project Context page (SPEC-05).
- NG-4 Attaching documents from the Project Context page itself (attachment happens in
  the Context tabs, per the user's request).

## User stories
- US-1 (removed: the Project Context page moved to SPEC-05 US-1)
- US-2 (must) As a studio user, I want to attach, detach and order documents on an agent
  and see their token total, so that I control what each review prompt contains and costs.
- US-3 (must) As a studio user, I want the same document section on a skill, so that every
  agent using the skill inherits the documents.
- US-4 (must) As a studio user, I want the run trace to list the documents read with
  their tokens and let me read the full project-context text, so that I can verify what
  the model was given.

## Acceptance criteria (EARS)
- AC-1 (removed: moved to SPEC-05 AC-1)
- AC-2 (removed: moved to SPEC-05 AC-2)
- AC-3 (removed: moved to SPEC-05 AC-3)
- AC-4 (removed: moved to SPEC-05 AC-4)
- AC-5 (US-2, must, event-driven) WHEN the user opens an agent's Context tab, the studio
  shall list the active repo's project documents with a checkbox, file name, folder,
  type label and a Preview action, attached documents first in their attached order. [verify: rtl]
- AC-6 (US-2, must, ubiquitous) The studio shall show on the Context tab a badge
  "N of M attached", where N counts attached and M listed documents. [verify: rtl · "2 of 7 attached"]
- AC-7 (US-2, must, event-driven) WHEN the user checks or unchecks a document on a Context
  tab, the studio shall save the attached list with that document appended at the end or
  removed. [verify: rtl · PUT body order]
- AC-8 (US-2, must, event-driven) WHEN the user drags an attached document to a new
  position, the studio shall save the attached list in the new order. [verify: rtl]
- AC-9 (US-2, must, ubiquitous) The studio shall show below the list "≈ N tokens", the
  sum of the token counts of the attached documents, and update it within 100 ms of
  every attach, detach or reorder. [verify: rtl · 120 + 197 → "≈ 317 tokens"]
- AC-10 (US-2, should, event-driven) WHEN the user types in "Filter documents", the
  studio shall show only documents whose path contains the typed text, ignoring case. [verify: rtl]
- AC-11 (US-2, must, unwanted) IF saving the attached list fails, THEN the studio shall
  show an error message naming the failure next to the last saved attached list. [verify: rtl · 500 on PUT; checkbox back to saved state]
- AC-12 (US-3, must, event-driven) WHEN the user opens a skill's Context tab, the studio
  shall show the section "Project context to use" with the note "Any agent using this
  skill inherits these documents." and the behaviour of AC-5 to AC-11 and AC-16 to AC-18
  for that skill. [verify: rtl]
- AC-13 (US-2, must, event-driven) WHEN the user activates Preview on a document row, the
  studio shall open a drawer with the document's path, type, "Used by N agents", token
  count, an Attached toggle and its rendered markdown. [verify: rtl]
- AC-14 (US-4, must, event-driven) WHEN the user opens a run's trace, the studio shall
  list under "Specs read" each effective document in prompt order, with its token count
  when it was included and its status (missing, unreadable, too large, invalid path, over
  budget) when it was skipped. [verify: rtl · trace with included and skipped `specs_detail`]
- AC-15 (US-4, must, event-driven) WHEN the user expands the prompt-assembly section
  "Project context — attached specs (untrusted)", the studio shall show the full
  project-context text sent to the model, with a Copy action. [verify: e2e · 10-project-context]
- AC-16 (US-2, must, state-driven) WHILE an attached path is not among the active repo's
  project documents, the studio shall list it as "Not found in <repo>" with a Detach
  action. [verify: rtl · attached path absent from list response]
- AC-17 (US-2, must, state-driven) WHILE the token total of the attached documents
  exceeds the project-context budget, the studio shall show a warning that names the
  budget and says that documents past it are skipped in runs. [verify: rtl · total 16,317 vs budget 16,000]
- AC-18 (US-2, must, event-driven) WHEN the user activates "Move up" or "Move down" on an
  attached document, the studio shall save the attached list with that document moved one
  position. [verify: rtl · keyboard Enter on Move down]
- AC-19 (US-3, should, ubiquitous) The studio shall show on the skill's Context tab a
  "Serializes as" box listing the attached paths in the order they enter the prompt. [verify: rtl]

## Edge cases
- EC-1 An attached path is not among the active repo's documents (deleted, renamed, or
  another repo is active) → AC-16.
- EC-2 The user clicks two checkboxes quickly → AC-7 (each save sends the full list in
  the order shown; the last one wins).
- EC-3 Two tabs edit one agent's list → AC-7 (last save wins; the other tab shows the saved
  list after its next load).
- EC-4 A trace saved before this feature (no `specs_detail`) → AC-14 lists `specs_read`
  paths without token counts.
- EC-5 A run with no documents → AC-14 shows "none"; the AC-15 section is not shown.
- EC-6 A path with unicode or 200+ characters → NFR-5 (rendered as text), NFR-6.
- EC-7 Document markdown contains raw HTML, `<script>` or `javascript:` links → NFR-5.
- EC-8 1,000+ documents (`truncated: true`) → NFR-7.
- EC-9 Attached total exceeds the run budget → AC-17; at run time AC-14 shows `over budget`.
- EC-10 The user switches the active repo while a Context tab is open → AC-5 (the list
  reloads for the new repo; attached paths are unchanged), AC-16.
- EC-11 The list is still loading → NFR-1.
- EC-12 Skill-inherited documents also count toward a run's budget but are not on the
  agent's tab → AC-14 (visible per run); AC-17 covers one list only.

## Non-functional requirements
- NFR-1 (performance) Every list, preview and save shows visible feedback (skeleton,
  spinner or pressed state) within 100 ms of the user action; the Context tab renders
  1,000 documents and applies a filter keystroke within 100 ms. [verify: rtl · 1,000-row fixture; manual timing in browser]
- NFR-2 (accessibility, WCAG 2.1.1 / 2.1.2) Every action (check, reorder, preview, filter,
  expand, copy, detach, close drawer) is operable by keyboard without a trap. [verify: rtl · keyboard events]
- NFR-3 (accessibility, WCAG 4.1.2 / 1.4.1 / 2.5.8) Each checkbox and icon-only button
  has an accessible name that includes the document path; type and status are shown as
  text, not by colour alone; targets are at least 24 × 24 CSS px. [verify: rtl · getByRole name]
- NFR-4 (accessibility, WCAG 4.1.3 / 1.4.3) Save results, moves and the updated token
  total are announced through a live region without moving focus; text contrast is at
  least 4.5:1. [verify: rtl · role=status; manual · contrast check]
- NFR-5 (security) Document markdown and paths are rendered without executing raw HTML or
  scripts; `javascript:` and `data:` links are not clickable. [verify: rtl · `<script>` fixture is shown as text]
- NFR-6 (limits) Paths longer than the row width are truncated in the middle with the full
  path available on hover, focus and to screen readers. [verify: rtl]
- NFR-7 (limits) WHILE the list response has `truncated: true`, the Context tabs show
  "Showing the first 1,000 documents". [verify: rtl]
- NFR-8 (compatibility) Traces without `specs_detail` and runs without documents render
  without errors (EC-4, EC-5); UI strings live in the message catalogue. [verify: rtl · legacy trace fixture]

## Dependencies and rollout
Needs SPEC-01 and SPEC-04 (endpoints, contract) and SPEC-03 (prompt section). No feature
flag: the tabs appear for everyone; agents and skills start with no documents.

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
- `e2e/specs/10-project-context.flow.json` (new): open a seeded run's trace, expand
  "Project context — attached specs (untrusted)", see the document text (AC-15). Needs
  one seeded trace with `specs_detail` and project-context text (Q-11 decision).
- `e2e/specs/03-agents.flow.json`: the agent editor gains a Context tab (tab list changes).
- `e2e/specs/08-skills.flow.json`: the skill editor gains a Context tab (tab list changes).

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Document list, content | `GET /repos/:id/context-docs`, `…/content` (SPEC-04) | no: repo content rendered as markdown |
| Attached lists | `GET`/`PUT /agents/:id/context-docs`, `/skills/:id/context-docs` (SPEC-01) | server data |
| Trace | `GET /runs/:id/trace` → `RunTrace` (`specs_read`, `prompt_assembly.specs`, `specs_detail`) | text is untrusted repo content |
| Filter text | user typing | no: user input (filters locally only) |
| Designs | Agent editor "Context" tab; Skill editor "Context (project docs)"; Agent run drawer trace; doc preview drawer (images 4–7, 2026-12-18) | — |
| Requirements and decisions | user request 2026-12-18; P-1, P-2, P-3, P-4 accepted (2026-12-18) | — |

## Untrusted inputs
- Document markdown and paths (repo content) → NFR-5 (no HTML/script execution, unsafe
  links inert), NFR-6 (long paths).
- Project-context text in the trace → NFR-5 (shown as text in the expanded section).
- Filter text → used only for local matching, never sent to the API → AC-10.
- No secrets are handled by this feature.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-2 | AC-5 | must | rtl | EC-8, EC-10, EC-11 | NFR-1, NFR-3, NFR-7 | design Agent Context tab; user: checkbox, path, type, search, preview |
| US-2 | AC-6 | must | rtl | — | — | design "2 of 7 attached" |
| US-2 | AC-7 | must | rtl | EC-2, EC-3 | NFR-1, NFR-4 | design "Toggle to attach" |
| US-2 | AC-8 | must | rtl | — | NFR-2 | design "Order matters"; drag handles |
| US-2 | AC-9 | must | rtl | — | NFR-4 | user: tokens counted on the spot; design "≈ 317 tokens" |
| US-2 | AC-10 | should | rtl | — | NFR-1 | design "Filter documents…"; user: search |
| US-2 | AC-11 | must | rtl | — | NFR-4 | ux-design-review error recovery |
| US-3 | AC-12 | must | rtl | — | NFR-2, NFR-3 | design Skill "Project context to use"; user request |
| US-2 | AC-13 | must | rtl | EC-6, EC-7 | NFR-5, NFR-6 | design doc preview drawer (image 7) |
| US-4 | AC-14 | must | rtl | EC-4, EC-5, EC-9, EC-12 | NFR-3, NFR-8 | user: trace shows `specs_read` with tokens; P-2 accepted |
| US-4 | AC-15 | must | e2e · 10-project-context | EC-5 | NFR-5, NFR-8 | user: "Project context attached specs" openable with full text; design run drawer |
| US-2 | AC-16 | must | rtl | EC-1, EC-10 | NFR-3 | P-1 accepted (2026-12-18) |
| US-2 | AC-17 | must | rtl | EC-9 | NFR-4 | P-2 accepted (2026-12-18); Q-4 answer (16,000 tokens) |
| US-2 | AC-18 | must | rtl | — | NFR-2, NFR-4 | P-3 accepted (2026-12-18); WCAG 2.1.1 |
| US-3 | AC-19 | should | rtl | — | — | P-4 accepted (2026-12-18); design Skill "SERIALIZES AS" |

## Open questions
none. Resolved 2026-12-18 by the user: Q-10 (P-1, AC-16), Q-11 A (seed one trace with
`specs_detail` for the e2e flow), Q-12 (P-4, AC-19).
