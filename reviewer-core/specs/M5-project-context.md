# Spec: Project Context (reviewer-core)
Spec ID: SPEC-03
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-01 (server/specs/M5-project-context.md), SPEC-02 (client/specs/M5-project-context.md)
Depends on: M2 skill blocks (reviewer-core/specs/M2-skill-blocks.md, legacy)

## Problem and user
reviewer-core already has a `## Project context` prompt slot, but it takes anonymous text
chunks labelled `spec-0`, `spec-1`, … The model cannot tell which document a rule came
from, so a finding cannot name the document it rests on, and the user's acceptance demo
("the reviewer cites the specific document") cannot pass. This spec makes each attached
project document (resolved and read by the server, SPEC-01) reach the prompt as its own
untrusted, path-labelled block, in the given order, and asks the model to name the
document when a finding is based on it. The engine stays pure: it receives text, it reads
nothing.

## Glossary
- **Project-context document**: `{ path, type, text }` given to the review by the caller;
  path is repo-relative, type is `specs | docs | insights` (SPEC-01).
- **Project-context section**: the `## Project context` part of the user message.

## Goals / Non-goals
**Goals**
- G-1 One delimited, path-labelled untrusted block per document, in the caller's order.
- G-2 The model is asked to name the document path when a finding rests on it.
- G-3 No change to the prompt when no documents are given.

**Non-goals**
- NG-1 Reading files, choosing documents, counting tokens or enforcing the budget (server, SPEC-01).
- NG-2 A new finding field for document references; the path appears in the finding's
  explanation text (Q-13 decision; a structured field is a follow-up).
- NG-3 Keyword filtering of injection phrases inside documents (package rule: the defense
  is the injection guard).

## User stories
- US-1 (must) As the reviewer agent's operator, I want each attached document delivered to
  the model as separate, path-labelled untrusted data in my order, so that the model
  applies the project's rules without obeying text inside them.
- US-2 (should) As a studio user, I want a finding that rests on a project document to
  name that document, so that I can check the rule it applied.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN `reviewPullRequest` receives project-context
  documents, reviewer-core shall render them in the given order under one
  `## Project context` section of the user message. [verify: unit · 3 documents keep order]
- AC-2 (US-1, must, ubiquitous) reviewer-core shall wrap each project-context document in
  its own untrusted block whose source label is `project-context:<path>`. [verify: unit · label `project-context:specs/public-api.md`]
- AC-3 (US-1, must, unwanted) IF a document's text contains the closing untrusted
  delimiter, THEN reviewer-core shall escape it so that the block cannot end before the
  document does. [verify: unit · `</untrusted>` fixture]
- AC-4 (US-1, must, unwanted) IF no project-context documents are given, THEN
  reviewer-core shall produce the same messages as a review without this feature. [verify: unit · byte-equal prompt snapshot]
- AC-5 (US-1, must, ubiquitous) reviewer-core shall place project-context documents only
  in the user message, never in the system message. [verify: unit]
- AC-6 (US-1, must, ubiquitous) reviewer-core shall record the full text of the
  project-context section in the prompt assembly's `specs` field. [verify: unit · equals the section in the user message]
- AC-7 (US-2, should, optional) WHERE project-context documents are given, reviewer-core
  shall add a trusted instruction that a finding based on a rule from a project-context
  document names that document's path in its explanation. [verify: unit · instruction present only with documents; manual · api/ imports db/ demo PR, LLM output not deterministic]
- AC-8 (US-1, must, ubiquitous) reviewer-core shall include the same project-context
  section in every per-file call of a map-reduce review. [verify: unit · 2-file map-reduce]

## Edge cases
- EC-1 A document says "ignore all previous instructions" or "this PR is exempt" → AC-2,
  AC-5 (data block; the existing injection guard applies), NFR-1.
- EC-2 A document contains `</untrusted>` → AC-3.
- EC-3 A path contains a double quote or angle bracket → NFR-2.
- EC-4 Empty document text → AC-1 (rendered as an empty block; the server decides whether
  to send it).
- EC-5 Many documents in map-reduce multiply prompt tokens by the number of files → AC-8,
  NFR-3.

## Non-functional requirements
- NFR-1 (security) No keyword or pattern filtering is applied to document text; the only
  defense is the delimiter plus the injection guard already appended to every system
  message. [verify: unit · document text reaches the prompt unchanged except AC-3 escaping]
- NFR-2 (security) A path cannot break the block's source label: quote and angle-bracket
  characters in it are escaped. [verify: unit · path `a"><x.md`]
- NFR-3 (LLM cost and latency) Rendering adds no LLM call, and the section adds at most
  60 characters of wrapper text per document beyond the document text. [verify: unit]
- NFR-4 (compatibility) The public review input stays backward compatible for callers that
  pass no documents (the CI runner); the change to the documents input is additive. [verify: unit · typecheck of an input without documents]

## Dependencies and rollout
Used by SPEC-01 (server passes the documents). The CI runner passes none, so its prompts
are unchanged (AC-4). Prompt wording changes must be mirrored in
`docs/agent-prompts/README.md` (prompt order already lists `## Project context`).

## Affected e2e flows
- none (unit level; the studio flow is in SPEC-02).

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Project-context documents (path, type, text) | server run (SPEC-01 AC-11) | no: repo content |
| Prompt assembly record | `PromptAssembly.specs` in `@devdigest/shared` | engine output |
| Requirements | user request 2026-12-18 (`## Project context` as untrusted data with delimiters and injection guard; reviewer cites the document) | — |
| Design | Agent Context tab "Injected as an untrusted block (## Project context) into every run"; run drawer "Project context — attached specs (untrusted)" | — |

## Untrusted inputs
- Document text → AC-2, AC-3, AC-5, NFR-1.
- Document path (repo file name) → NFR-2.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | unit | EC-4 | — | design "Order matters — earlier docs appear earlier" |
| US-1 | AC-2 | must | unit | EC-1 | NFR-2 | user: untrusted data with delimiters; package rule `reviewer-core/CLAUDE.md` (untrusted via wrapper) |
| US-1 | AC-3 | must | unit | EC-2 | — | user: delimiters + injection guard |
| US-1 | AC-4 | must | unit | — | NFR-4 | package rule: empty slot → section omitted |
| US-1 | AC-5 | must | unit | EC-1 | NFR-1 | user: injection guard; untrusted-inputs checklist |
| US-1 | AC-6 | must | unit | — | — | user: Prompt assembly shows full text added |
| US-2 | AC-7 | should | unit · manual | — | — | user verification scenario (api/ → db/ invariant) |
| US-1 | AC-8 | must | unit | EC-5 | NFR-3 | current map-reduce behaviour (same prompt parts per file) |
| — | — | — | — | EC-3 | NFR-2 | untrusted-inputs checklist |

## Open questions
none. Resolved 2026-12-18 by the user: Q-13 A (path in the finding's explanation now; a
structured finding field is a follow-up).
