# Spec: Onboarding Tour page (client)
Spec ID: SPEC-07
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-06 (server/specs/M5-onboarding-generator.md)
Depends on: SPEC-06 (endpoints and contract)

## Problem and user
A developer who opens an unfamiliar repository in the studio has no page that explains
it: what it is built from, which files matter, how to run it, what to read first and
where to start. This spec adds the "Onboarding Tour" page of the active repo with five
sections, an in-page navigation, Generate, Regenerate and Share link, and visible states
for every case in which the tour is missing, partial, outdated or built without the
model. How the tour is produced is SPEC-06.

## Glossary
- **Onboarding tour**, **AI tour**, **skeleton**, **partial tour**, **working copy**,
  **source file**: as defined in SPEC-06.
- **Active repo**: the repo selected in the sidebar repo switcher.
- **Current section**: the section marked as current under "On this page".
- **Add repository screen**: the existing screen at `/onboarding`; not part of this feature.

## Goals / Non-goals
**Goals**
- G-1 Read the active repo's five-section tour and act on it (open a file, copy a
  command, share a link).
- G-2 Generate and regenerate the tour from the studio.
- G-3 Always show what the tour is based on and what is missing.

**Non-goals**
- NG-1 Changing the Add repository screen.
- NG-2 Per-user progress or checklists.
- NG-3 Editing the tour text.
- NG-4 Viewing file contents inside the studio.
- NG-5 Making a tour readable for people who cannot reach this studio (export, public link).

## User stories
- US-1 (must) As a developer new to a repo, I want to read the tour in five sections, so
  that I understand the repo quickly.
- US-2 (must) As a developer new to a repo, I want to open the named files, copy the
  commands and share a section, so that I can act on the tour.
- US-3 (must) As a studio user, I want to generate and regenerate the tour, so that it
  exists and stays current.
- US-4 (must) As a studio user, I want to see when a tour is missing, partial, outdated or
  built without the model, so that I do not trust it more than it deserves.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN the user opens "Onboarding Tour" from the Workspace
  group of the sidebar, the studio shall show the active repo's tour at
  `/repos/:repoId/onboarding` with the sections Architecture overview, Critical paths, How
  to run locally, Guided reading path and First tasks, in that order. [verify: rtl · ready tour]
- AC-2 (US-1, must, ubiquitous) The Onboarding Tour page shall show in its header the repo
  name, "last refreshed" with the relative generation time, and "Generated from index of N
  files", or "Based on N of M source files" for a partial tour. [verify: rtl · 320 files, 2 h old; partial 5,000 of 12,450]
- AC-3 (US-1, must, event-driven) WHEN the user selects an entry under "On this page" or
  opens a link to a section, the studio shall bring that section into view and mark its
  entry as current. [verify: rtl · `aria-current` after a click and after a deep link]
- AC-4 (US-1, should, event-driven) WHEN the user activates the header control of a
  section, the studio shall collapse or expand that section. [verify: rtl · `aria-expanded`]
- AC-5 (US-1, must, ubiquitous) The Onboarding Tour page shall render the architecture
  text as markdown with its diagram, and the reading path as a numbered list of file paths
  with their reasons. [verify: rtl · 3-step path, code span]
- AC-6 (US-2, must, event-driven) WHEN the user activates "Open" on a critical path or a
  file path in another section, the studio shall open that file on GitHub at the tour's
  commit in a new tab. [verify: rtl · link target with `commit_sha`]
- AC-7 (US-2, must, event-driven) WHEN the user activates the copy control of a command,
  the studio shall copy the command without its comment to the clipboard and confirm it. [verify: rtl · clipboard text]
- AC-8 (US-3, must, state-driven) WHILE the repo's state is `none`, the studio shall show
  an empty state that says what a tour contains and offers "Generate onboarding tour". [verify: rtl]
- AC-9 (US-3, must, event-driven) WHEN the user activates "Generate onboarding tour" or
  "Regenerate", the studio shall show the generation as in progress and then its result
  without a page reload. [verify: rtl · 202, generating, ready]
- AC-10 (US-4, must, state-driven) WHILE the tour's source is `skeleton`, the studio shall
  show a notice that the tour was built without AI, with the reason in plain words and its
  next action: re-index for `index_unavailable`, Settings for `llm_not_configured`, no
  action for `no_supported_files` (only TypeScript and JavaScript are indexed), otherwise
  Regenerate. [verify: rtl · one case per reason]
- AC-11 (removed: merged into AC-2)
- AC-12 (US-4, must, unwanted) IF loading the tour or starting a generation fails, THEN the
  studio shall show a message naming the cause ("Repo not cloned yet" for
  `repo_not_cloned`, otherwise the API error) with one next action (Refresh repo or
  Retry). [verify: e2e · 12-onboarding-tour (seeded repo has no working copy); rtl · 500 response]
- AC-13 (US-4, must, state-driven) WHILE a section has an `unavailable_reason`, the studio
  shall show that reason in the section instead of an empty card. [verify: rtl]
- AC-14 (US-4, must, state-driven) WHILE `last_failure` is set, the studio shall show the
  kept tour with the notice "Regeneration failed, showing the tour from <date>", the
  reason in plain words and a Retry action. [verify: rtl · AI tour with `llm_timeout`]
- AC-15 (US-2, must, event-driven) WHEN the user activates "Share link", the studio shall
  copy a link to the current section and confirm it with the text that only people who can
  reach this studio can open it. [verify: rtl · clipboard URL ends with the section]
- AC-16 (US-4, must, state-driven) WHILE the tour is `outdated`, the studio shall show the
  notice "The repo changed since this tour" with a Regenerate action. [verify: rtl]

## Edge cases
- EC-1 The tour is still loading → NFR-1.
- EC-2 Double click on Generate or Regenerate → NFR-7.
- EC-3 The user leaves during a generation and comes back → AC-9 (progress is read from the server).
- EC-4 The active repo changes while the page is open → AC-1 (the tour of the new repo).
- EC-5 The diagram text is invalid → NFR-7.
- EC-6 Long or unicode path, long command → NFR-6.
- EC-7 Tour text contains raw HTML, `<script>` or `javascript:` links → NFR-5.
- EC-8 Clipboard access is denied → NFR-7.
- EC-9 The Add repository screen at `/onboarding` is open → NFR-8.
- EC-10 No repo has been added → NFR-8 (the existing "No repositories yet" screen stays).
- EC-11 "Regenerate" fails while an AI tour is shown → AC-14.
- EC-12 "Share link" is used while no tour exists → NFR-7 (the action is not offered).
- EC-13 The repo was re-indexed after the tour was generated → AC-16.
- EC-14 A shared link names an unknown section, or the repo has no tour → AC-1 (page from
  the top), AC-8.
- EC-15 A Python-only or Go-only repo → AC-10 (`no_supported_files`), AC-13; its commands are shown.
- EC-16 More than 12 commands were found → NFR-6.
- EC-17 A tour is outdated and its regeneration failed → AC-14, AC-16 (both notices).

## Non-functional requirements
- NFR-1 (performance) Every load, Generate, Regenerate, Share link and copy shows visible
  feedback within 100 ms; while a generation runs, its result appears within 3 s after the
  server has stored it. [verify: rtl · pending response, fake timers]
- NFR-2 (accessibility, WCAG 2.1.1 / 2.4.7) 100 % of the page's actions (navigation,
  collapse, Open, copy, Share link, Generate, Regenerate, Retry) are operable by keyboard
  with a visible focus indicator. [verify: rtl · roles and focus order; manual · focus ring needs a browser]
- NFR-3 (accessibility, WCAG 4.1.2 / 2.5.8 / 1.1.1) Icon-only controls have names that
  include their target ("Copy pnpm install"); targets are at least 24 × 24 CSS px; the
  diagram has a text alternative, and node roles are not shown by colour alone. [verify: rtl · getByRole name]
- NFR-4 (accessibility, WCAG 4.1.3 / 1.4.3 / 1.4.11 / 1.4.10) Generation, share and copy
  results are announced without moving focus; text contrast is at least 4.5:1 and diagram
  lines at least 3:1 in the dark and light themes; the page is usable at 320 CSS px. [verify: rtl · role=status; manual · contrast and reflow need a browser]
- NFR-5 (security) Tour text, paths and diagrams are rendered with 0 executed scripts and
  0 raw HTML elements; only `https:` links are clickable. [verify: rtl · `<script>` and `javascript:` fixtures]
- NFR-6 (limits) Paths and commands of up to 512 characters stay inside their card, with
  the full text available to keyboard and screen-reader users; a section with an
  `omitted_count` above 0 says how many items are not shown. [verify: rtl · 512-character path; `omitted_count` 4]
- NFR-7 (reliability) Generate and Regenerate send 1 request while a generation runs; an
  invalid diagram is left out without an empty box while its section text stays; a denied
  clipboard shows an error message instead of a confirmation; "Share link" is offered on 0
  pages without a tour. [verify: rtl]
- NFR-8 (compatibility) The Add repository screen and the "No repositories yet" screen
  behave as before, and "Onboarding Tour" is marked active in the sidebar on 0 pages other
  than the tour page. [verify: rtl · `/onboarding`; e2e · 06-onboarding]
- NFR-9 (LLM cost) Opening the page starts 0 generations; for an AI tour the page shows the
  model and the cost of the run, or "—" when the cost is unknown. [verify: rtl · no POST on load, cost null]

## Dependencies and rollout
Needs SPEC-06. No feature flag: the sidebar item appears for everyone. The unused
onboarding texts already in the studio describe five other sections ("key modules",
"conventions & gotchas"); the section names of AC-1 replace them.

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
- `e2e/specs/12-onboarding-tour.flow.json` (new): open "Onboarding Tour" from the sidebar
  on the seeded repo (no working copy) and see "Repo not cloned yet" with its next action
  (AC-12). Read-only, no model call.
- `e2e/specs/06-onboarding.flow.json`: unchanged; it guards the Add repository screen (NFR-8).

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Tour, state, counts | SPEC-06 endpoints | no: repo content and model output are rendered |
| Section named in a shared link | page URL | no: user input |
| Repo full name | existing repo list | yes: validated on import |
| Requirements | user request 2026-12-22 | — |
| Decisions | user answers to Q-1 to Q-10 and P-1 to P-4, 2026-12-22 | — |
| Design | two "Onboarding Tour" screenshots, 2026-12-22: page header, "On this page", sections 1–4. First tasks and all loading, empty, error, partial and skeleton states are not designed | — |
| Conventions reused | file links open GitHub at a fixed commit in a new tab, as on findings, blast radius and conventions; "Repo not cloned yet" with "Refresh repo" as in SPEC-05 | — |

## Untrusted inputs
- Section markdown, item texts and paths (repo content, model output) → NFR-5, NFR-6.
- Diagram text from the model → NFR-5, NFR-7.
- Commands offered for copying → built and filtered by SPEC-06 AC-4, AC-9 and NFR-5; shown
  in full before copying (NFR-6).
- Section name in the page URL → AC-3 for the five known sections; any other value is
  ignored (EC-14, AC-1).
- No secrets are handled by this page.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | rtl | EC-1, EC-4, EC-14 | NFR-1, NFR-8 | design sidebar and section order; Q-1 (user, 2026-12-22) |
| US-1 | AC-2 | must | rtl | — | NFR-9 | design header; Q-2 (user, 2026-12-22) |
| US-1 | AC-3 | must | rtl | EC-14 | NFR-2 | design "On this page"; P-3 (user, 2026-12-22) |
| US-1 | AC-4 | should | rtl | — | NFR-2 | design collapse chevrons |
| US-1 | AC-5 | must | rtl | EC-5, EC-6, EC-7 | NFR-3, NFR-5, NFR-6, NFR-7 | design "Architecture overview", "Guided reading path" |
| US-2 | AC-6 | must | rtl | EC-6 | NFR-2, NFR-5 | design "Open"; existing GitHub file links in the studio |
| US-2 | AC-7 | must | rtl | EC-8, EC-16 | NFR-3, NFR-4, NFR-6, NFR-7 | design copy icons |
| US-3 | AC-8 | must | rtl | EC-14 | NFR-9 | ux-design-review empty state; existing "Generate onboarding tour" text |
| US-3 | AC-9 | must | rtl | EC-2, EC-3 | NFR-1, NFR-4, NFR-7 | design "Regenerate"; ux-design-review in-progress state |
| US-4 | AC-10 | must | rtl | EC-15 | — | user: skeleton with an honest status; Q-8 (user, 2026-12-22) |
| US-4 | AC-12 | must | e2e · 12-onboarding-tour, rtl | — | — | Q-3 (user, 2026-12-22); SPEC-05 AC-4 |
| US-4 | AC-13 | must | rtl | EC-15 | — | user: honest status; SPEC-06 AC-14 |
| US-4 | AC-14 | must | rtl | EC-11, EC-17 | NFR-4 | P-1 (user, 2026-12-22); SPEC-06 AC-15 |
| US-2 | AC-15 | must | rtl | EC-8, EC-12 | NFR-1, NFR-4, NFR-7 | design "Share link"; P-3 (user, 2026-12-22) |
| US-4 | AC-16 | must | rtl | EC-13, EC-17 | — | P-4 (user, 2026-12-22); SPEC-06 AC-16 |
| — | — | — | — | EC-9, EC-10 | NFR-8 | code reading 2026-12-22: `/onboarding` is the Add repository screen |
| (all) | — | — | rtl, manual | — | NFR-4 | ux-design-review WCAG 2.2 AA |

## Open questions
none. Q-1 to Q-10 and P-1 to P-4 were resolved by the user on 2026-12-22; the answers are
listed in SPEC-06.
