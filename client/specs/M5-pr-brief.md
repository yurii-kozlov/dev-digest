# Spec: PR Brief on the Overview tab (client)
Spec ID: SPEC-09
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-08 (server/specs/M5-pr-brief.md)
Depends on: SPEC-08 · M3 intent card (client/specs/M3-intent-card.md) · M4 blast radius (client/specs/M4-blast-radius.md)

## Problem and user
A reviewer who opens someone else's pull request sees its intent and blast radius on the
Overview tab, but no short answer to "what does this do, what is risky and where do I
start?". They open Files changed and read from the top. This spec adds the PR Brief to the
Overview tab: a summary, risk areas and a review focus whose items lead straight to the
line in Files changed. The brief itself is produced by SPEC-08.

## Glossary
- **Brief**, **outdated brief**, **attached specs**: as defined in SPEC-08.
- **Risk areas**: the brief's risks. Until now the Intent card uses the same label for
  short phrases of the intent, without files.
- **Review focus**: the brief's ordered list of places to read first.
- **Latest review**: the newest review of the PR by any agent; its score is the one shown
  in the pull request list.

## Goals / Non-goals
**Goals**
- G-1 Show the PR's brief on Overview, together with Intent and Blast radius.
- G-2 Get from a review focus item or a risk to its place in Files changed in one click.
- G-3 Say what the brief is based on, what was missing and whether it is outdated.

**Non-goals**
- NG-1 Other parts of the mockup: "Compose review" and further navigation entries.
- NG-2 Changing how Intent, Blast radius or prior PRs are loaded or generated.
- NG-3 Generating a brief without a user action.
- NG-4 Line ranges on risks, as drawn in the mockup: a risk names files only (SPEC-08 NG-7).
- NG-5 Showing code of files that are not in the PR.

## User stories
- US-1 (must) As a reviewer, I want to generate a PR's brief and read it on Overview, so
  that I understand the PR before I open the code.
- US-2 (must) As a reviewer, I want to see each risk with its file, so that I know what can
  go wrong and where.
- US-3 (must) As a reviewer, I want to open a review focus item in Files changed, so that I
  start reading at the right place.
- US-4 (must) As a reviewer, I want the brief to be there after a reload and to refresh it
  myself, so that I control when a model is called.
- US-5 (must) As a reviewer, I want to see missing data and an outdated brief marked, so
  that I know how far to trust it.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, state-driven) WHILE the PR has no brief, the Overview tab shall show a
  PR Brief block that says what a brief contains and offers "Generate brief". [verify: e2e · 14-pr-brief; rtl · `brief: null`]
- AC-2 (US-1, must, event-driven) WHEN a generation finishes, the Overview tab shall show
  the brief's summary, Risk areas and Review focus without a page reload, together with
  the Intent and Blast radius cards. [verify: rtl · successful generation]
- AC-3 (US-5, must, state-driven) WHILE the brief is `stale`, the studio shall mark it as
  outdated next to the refresh control, with the reason that the PR has new commits. [verify: rtl · `stale: true`]
- AC-4 (US-2, must, state-driven) WHILE the PR has a brief, the Intent card shall show the
  brief's risks under "Risk areas" in place of the intent's risk phrases, each with its
  title, its severity as text and its files. [verify: rtl · 3 risks, one with 2 files, intent with phrases]
- AC-5 (US-2, must, state-driven) WHILE the PR has no brief, the Intent card shall show the
  intent's own risk phrases under "Risk areas", as it does today. [verify: rtl · intent without a brief]
- AC-6 (US-2, could, event-driven) WHEN the user expands a risk, the studio shall show its
  explanation. [verify: rtl · `aria-expanded`]
- AC-7 (US-3, must, ubiquitous) The Overview tab shall show "Review focus — read these
  first" with the number of items and, for each item in the brief's order, its
  `file:line` and reason. [verify: rtl · 4 items]
- AC-8 (US-3, must, event-driven) WHEN the user activates a review focus item, the studio
  shall open the Files changed tab with that item's file expanded and in view. [verify: rtl · file in a collapsed role group; file with more than 200 changed lines]
- AC-9 (US-3, should, event-driven) WHEN Files changed opens for a review focus item whose
  line is in the shown diff, the studio shall bring that line into view and highlight it. [verify: rtl · target line]
- AC-10 (US-2, could, event-driven) WHEN the user activates the file of a risk, the studio
  shall open the Files changed tab with that file expanded and in view. [verify: rtl]
- AC-11 (US-3, could, unwanted) IF the target file is not in the PR's diff, THEN the Files
  changed tab shall show the message "File not in this PR's diff" with the file's path. [verify: rtl · blast radius caller outside the PR]
- AC-12 (US-4, must, event-driven) WHEN the user activates the refresh control of a brief,
  the studio shall request a new brief and keep the current one visible until the new one
  arrives. [verify: rtl · second generation]
- AC-13 (US-1, must, unwanted) IF loading or generating a brief fails, THEN the studio
  shall show the cause in the PR Brief block with one next action: Settings for
  `config_error`, otherwise Retry. [verify: rtl · 500 and 502, with and without a stored brief]
- AC-14 (US-5, must, state-driven) WHILE the brief lists inputs as `missing` or `partial`,
  the studio shall name each of them with its reason in plain words and its left-out
  documents. [verify: rtl · one case per reason; 2 documents in `omitted_refs`]
- AC-15 (US-1, could, state-driven) WHILE the PR has a review, the PR Brief block shall
  show the latest review's verdict, finding and blocker counts, agent name and PR score,
  marked as coming from that review and without the review's own text. [verify: rtl · with and without a review]

## Edge cases
- EC-1 No risks, or no review focus items → AC-4, AC-7 (the heading with "No notable risks
  flagged." or "No specific lines to start with.").
- EC-2 A brief exists but no intent → AC-4 (Risk areas is shown below the Intent card's
  empty state).
- EC-3 The PR has no review → AC-15 (no verdict and no score; the brief is still shown).
- EC-4 The latest review has 0 findings while an older one has blockers → AC-15 (the agent
  name shows whose verdict it is).
- EC-5 Double click on Generate brief or refresh → NFR-3.
- EC-6 The user leaves Overview during a generation → NFR-3.
- EC-7 The target file is in a collapsed group, or the "Original" order is used → AC-8.
- EC-8 The target line is not in the shown diff, or the file has no diff text → AC-8 (the
  file is shown without a highlighted line).
- EC-9 Long path, long reason or unicode → NFR-5.
- EC-10 Model text with HTML, markdown or a link → NFR-4.
- EC-11 A link to a file in Files changed is reloaded or shared → NFR-6.
- EC-12 The refresh fails while a brief is shown → AC-12, AC-13 (the old brief stays).
- EC-13 A new commit arrives → AC-3.
- EC-14 The brief is outdated and also has missing inputs → AC-3, AC-14 (both are shown).
- EC-15 The user opens a review focus item and then uses browser Back → NFR-6.

## Non-functional requirements
- NFR-1 (performance) A stored brief appears on Overview with 0 generation requests, and
  Generate brief, refresh and every link show visible feedback within 100 ms; while a
  first brief is generated, 100 % of its missing parts are shown as placeholders (could). [verify: rtl · no POST on load, pending request]
- NFR-2 (LLM cost and latency) The brief shows its own model, cost and tokens (in → out),
  labelled as the brief's and not the review's, or "—" when the cost is unknown; after
  10 s of waiting the studio says that generation can take up to 60 s. [verify: rtl · cost null, fake timers]
- NFR-3 (reliability) Generate brief and refresh send 1 request while a generation runs;
  leaving Overview cancels 0 generations. [verify: rtl · double click]
- NFR-4 (security) Summary, titles, explanations, reasons and paths are shown as plain
  text: 0 HTML elements, scripts or links come from model text. [verify: rtl · `<script>` and markdown link fixtures]
- NFR-5 (accessibility, WCAG 1.4.10 / 1.4.3) Paths of up to 512 characters stay inside
  their card at 320 CSS px with the full path available; text contrast is at least 4.5:1
  in both themes. [verify: rtl · 512-character path; manual · contrast and reflow need a browser]
- NFR-6 (compatibility) The address of Files changed names the tab, file and line, so that
  a reload shows the same place. After a review focus item or a risk's file was opened, 1
  browser Back returns to Overview with the brief; switching tabs by hand and `?tab=diff`
  without a file behave as before. [verify: rtl · target from the address, 1 new history entry; e2e · 05-pr-diff]
- NFR-7 (accessibility, WCAG 2.1.1 / 2.4.7 / 2.5.8 / 4.1.2 / 1.4.1) 100 % of the brief's
  actions work by keyboard with a visible focus indicator and a target of at least
  24 × 24 CSS px; icon-only controls have names; severity is not shown by colour or icon
  alone. [verify: rtl · roles and names; manual · focus ring needs a browser]
- NFR-8 (accessibility, WCAG 4.1.3 / 2.4.3) The end or failure of a generation is announced
  without moving focus; opening a file from the brief moves focus to that file. [verify: rtl · role=status, focused element]
- NFR-9 (localisation) 100 % of the labels of the PR Brief, Risk areas and Review focus
  come from the studio's `brief` messages. [verify: rtl · replaced message values]

## Dependencies and rollout
Needs SPEC-08. No feature flag. Existing PRs show "Generate brief". The unused messages
"Brief not available yet." and "Run a review or open the PR to compute it." describe a
brief that computes itself; the text of AC-1 replaces them.

### Shared contract (identical in SPEC-08, SPEC-09)
Changes to `@devdigest/shared` (both copies). `PrBrief` has no producer or consumer today,
so relaxing its fields breaks nobody:
- `ReviewFocusItem` = `{ file: string (repo-relative), line: int ≥ 1 (new side), reason: string }`.
- `PrBrief` gains `summary: string` and `review_focus: ReviewFocusItem[]`. Its `risks` stays `{ risks: Risk[] }` with `Risk` = `{ kind, title, explanation, severity: "high" | "medium" | "low", file_refs: string[] (repo-relative paths, at least 1 in a stored brief) }`. Its `intent`, `blast` and `history` become nullable: `intent` and `blast` hold the facts the brief was based on, or null when missing; `history` is null in this version.
- `BriefInput` = `{ input: "description" | "linked_issue" | "intent" | "blast_radius" | "diff_stats" | "specs", status: "included" | "partial" | "missing", reason: "not_generated" | "outdated" | "index_incomplete" | "none_attached" | "over_budget" | "empty" | "unreadable" | null, refs: string[] (documents or issue used, may be empty), omitted_refs: string[] (documents or issue left out, may be empty) }`.
- `PrBriefRecord` = `PrBrief` plus `{ pr_id: string, head_sha: string, generated_at: string (ISO 8601), stale: boolean, inputs: BriefInput[], provider: string, model: string, tokens_in: int, tokens_out: int, cost_usd: number | null }`.
- Endpoints: `GET /pulls/:id/brief` → `{ brief: PrBriefRecord | null }` · `POST /pulls/:id/brief` (no body) → 200 `PrBriefRecord`, sent when the generation has finished.
- Errors (`{ error: { code, message, details } }`): 404 `not_found`, 500 `config_error` (no provider key), 502 `external_service_error` (model failed, timed out or gave an invalid answer), 429 above 10 generation requests per minute.

## Affected e2e flows
- `e2e/specs/14-pr-brief.flow.json` (new): open PR #482 of the seeded repo and see the PR
  Brief block with "Generate brief" on Overview (AC-1). Read-only: it does not generate.
- `e2e/specs/05-pr-diff.flow.json`: unchanged; it guards Files changed without a target (NFR-6).

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Brief, inputs, `stale`, cost | SPEC-08 endpoints | no: model output and repo paths are rendered |
| Intent card, Blast radius card | existing `GET /pulls/:id/intent` and `GET /pulls/:id/blast`, live and not the brief's copy | no: model output, repo content |
| Verdict, findings, blockers, score | latest review, `GET /pulls/:id/reviews` | no: model output |
| Diff, changed files | `GET /pulls/:id`, `files[]` | no: PR content |
| File and line in the page address | URL | no: user input |
| Requirements | user request 2026-12-22 (stories, P1–P3 list) | — |
| Decisions | user answers to Q-1 to Q-6 and P-1 to P-3, accepted assumptions A-1 to A-7, 2026-12-22 | — |
| Design | three PR #482 screenshots, 2026-12-22: Overview top (PR Brief, Intent, Blast radius), Overview scrolled (Risk areas, Review focus), Files changed (target file outlined). Empty, loading, error, outdated and missing-data states are not designed | — |

## Untrusted inputs
- Model text and paths in the brief → NFR-4, NFR-5.
- File and line in the page address: a file that is not in the diff → AC-11; a line that is not shown → EC-8 (AC-8); shown as plain text → NFR-4.
- No secrets are handled: `config_error` leads to Settings and shows no key (AC-13).

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | e2e · 14-pr-brief, rtl | — | NFR-1, NFR-9 | user story 1; P1 "Generate brief button is visible" |
| US-1 | AC-2 | must | rtl | — | NFR-2 | user story 2; design "PR Brief", "Intent", "Blast radius"; P-2 (user, 2026-12-22) |
| US-5 | AC-3 | must | rtl | EC-13, EC-14 | — | P2 "marked stale or regenerated"; SPEC-08 AC-8 |
| US-2 | AC-4 | must | rtl | EC-1, EC-2, EC-9, EC-10 | NFR-4, NFR-7 | user story 3; design "Risk areas"; Q-3 (user, 2026-12-22) |
| US-2 | AC-5 | must | rtl | — | — | current Intent card; Q-3 (user, 2026-12-22) |
| US-2 | AC-6 | could | rtl | — | NFR-7 | P3 "a risk expands"; design chevrons |
| US-3 | AC-7 | must | rtl | EC-1, EC-9, EC-10 | NFR-4 | user story 4; design "Review focus — read these first" |
| US-3 | AC-8 | must | rtl | EC-7, EC-8, EC-11, EC-15 | NFR-6, NFR-8 | user story 4; P1; design Files changed; P-3 (user, 2026-12-22) |
| US-3 | AC-9 | should | rtl | EC-8 | — | P2 "scrolls the diff to the exact line" |
| US-2 | AC-10 | could | rtl | EC-7 | NFR-8 | P3 "clicking a risk also leads to the file" |
| US-3 | AC-11 | could | rtl | EC-11 | NFR-4 | P3 "File not in this PR's diff" |
| US-4 | AC-12 | must | rtl | EC-5, EC-6, EC-12 | NFR-1, NFR-3 | user stories 5 and 6; design refresh icon |
| US-1 | AC-13 | must | rtl | EC-12 | NFR-8 | ux-design-review error and missing-config states; insight `client/INSIGHTS.md` 2026-12-22 (failed refetch keeps old data) |
| US-5 | AC-14 | must | rtl | EC-14 | — | P1 "says explicitly which data is missing"; Q-2 (user, 2026-12-22); SPEC-08 AC-9 |
| US-1 | AC-15 | could | rtl | EC-3, EC-4 | NFR-2 | P3 "banner with the verdict and PR score"; design banner; P-2 (user, 2026-12-22); insight `server/INSIGHTS.md` 2026-12-09 (newest review only) |
| (all) | — | — | rtl, manual | — | NFR-5, NFR-7, NFR-8 | ux-design-review WCAG 2.2 AA |
| (all) | — | — | rtl | — | NFR-9 | P3 "block labels come from brief.json" |
| (all) | — | — | rtl | — | NFR-1 | user story 5; P3 "skeleton instead of an empty area" |

## Open questions
none for this spec. IDs are shared with SPEC-08, which lists the user's answers to Q-1 to Q-6
and P-1 to P-3 (2026-12-22) and the accepted assumptions A-1 to A-5.

Assumptions of this spec (made by spec-creator, shown to the user in summary and accepted with the approval of 2026-12-22):
- A-6 Browser Back returns to Overview from a risk's file too, not only from a review focus item (NFR-6).
- A-7 The hint about a long wait appears after 10 s (NFR-2).
