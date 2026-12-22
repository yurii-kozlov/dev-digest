# Spec: PR Brief (server)
Spec ID: SPEC-08
Status: approved
Milestone: M5
Author: spec-creator
Supersedes: none
Related: SPEC-09 (client/specs/M5-pr-brief.md)
Depends on: M3 intent (server/specs/M3-intent.md) · M4 blast radius (server/specs/M4-blast-radius.md) · SPEC-01 (server/specs/M5-project-context.md) · LLM provider key for the "Risk Brief" feature model

## Problem and user
A reviewer often opens someone else's pull request cold: they do not know why the change
exists, what is risky in it, or which file to read first. DevDigest already knows part of
the answer: the intent explains the purpose, Smart Diff groups files by role and the
blast radius shows what else is affected. Each part stands alone, and none names concrete
risks with a file or says where to start reading. This spec adds one brief per PR: facts
that are already computed go into one model call, which writes a summary, risks and a
review focus. The Overview tab that shows it is SPEC-09.

## Glossary
- **Brief**: the stored result for one PR: summary, risks and review focus, with the facts
  it was based on.
- **Facts**: data collected without a new model call: PR title and description, linked
  issue, intent, blast radius, diff statistics and attached specs.
- **Diff statistics**: path, role group, additions, deletions and changed line ranges of
  each file in the PR.
- **Changed line range**: first and last new-side line number of one diff hunk. Numbers
  only, no code.
- **Caller location**: file and line of a caller in the PR's blast radius.
- **Known file**: a file of the PR, or a file of a caller location.
- **Attached specs**: project documents attached to a reviewer agent, or to a skill
  enabled for it (SPEC-01).
- **Outdated brief**: a brief whose commit differs from the PR's current head commit.

## Goals / Non-goals
**Goals**
- G-1 Produce, with one model call, a summary of what a PR does and why, its risks and a
  review focus.
- G-2 Name only files and lines that exist in the PR or in its blast radius.
- G-3 Reuse a stored brief for the same PR state and say when it is outdated.
- G-4 Say which facts were missing or shortened.

**Non-goals**
- NG-1 Sending code to the model: no diff hunk bodies and no hunk header text.
- NG-2 Deriving or refreshing the intent, the blast radius or a review as part of a
  generation: each has its own action, and an intent would be a second model call.
- NG-3 Sending review findings to the model: a brief does not depend on whether a review ran
  (P-1, rejected by the user).
- NG-4 Regenerating automatically after a new commit: a model call is made only when the
  user asks for it.
- NG-5 Marking a brief outdated when only the description, the intent or a document changed.
- NG-6 New MCP tools, and adding the brief's cost to the PR's agent-run cost.
- NG-7 Line ranges on risks: a risk names files only.

## User stories
- US-1 (must) As a reviewer, I want a generated brief of an unfamiliar PR, so that I know
  what it does, why, what is risky and where to start.
- US-2 (must) As a reviewer, I want every named file and line to exist, so that I can trust
  the brief.
- US-3 (must) As a reviewer, I want the stored brief back when I return, so that I do not
  wait or pay twice.
- US-4 (must) As a reviewer, I want to know which facts were missing, so that I do not
  trust the brief more than it deserves.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN a client sends `POST /pulls/:id/brief`, the API
  shall respond 200 with a new `PrBriefRecord` that has a summary, risks and a review
  focus. [verify: route-inject · mock model answer]
- AC-2 (US-1, must, ubiquitous) The server shall build the model input only from the
  sources listed in "Model input". [verify: unit · fixture PR, sections of the input]
- AC-3 (US-1, must, ubiquitous) The server shall call the provider and model chosen for
  "Risk Brief" (`risk_brief`) in Settings, or that feature's default when none is chosen. [verify: it · workspace override and default]
- AC-4 (US-2, must, unwanted) IF a risk or a review focus item in the model answer names a
  file that is not a known file, THEN the server shall leave out that reference by the
  grounding rules below. [verify: unit · invented path; caller path outside the PR]
- AC-5 (US-2, must, unwanted) IF the line of a review focus item is outside the changed
  line ranges and caller locations of its file, THEN the server shall set it to the
  nearest line inside them. [verify: unit · line 900 in a file with ranges 12–18 and 40–52 → 52]
- AC-6 (US-3, must, event-driven) WHEN a client requests `GET /pulls/:id/brief`, the API
  shall return the stored brief, or `brief: null` when there is none, without a model call. [verify: route-inject · before and after a generation, counting mock model]
- AC-7 (US-3, must, event-driven) WHEN a generation succeeds, the server shall store the
  brief with the PR's head commit at the time the facts were collected, replacing the
  previous brief. [verify: it · two generations, one stored brief]
- AC-8 (US-3, must, state-driven) WHILE the commit of the stored brief differs from the
  PR's head commit, the API shall report `stale: true`. [verify: it · head commit changed after a generation]
- AC-9 (US-4, must, unwanted) IF a fact is absent, incomplete, outdated or shortened, THEN
  the server shall generate the brief from the remaining facts and list that fact in
  `inputs` with its status and reason. [verify: unit · one case per reason]
- AC-10 (US-1, must, unwanted) IF the model call fails, exceeds its time limit or returns
  an answer that does not match the schema, THEN the API shall respond 502 with error code
  `external_service_error`. [verify: route-inject · failing, slow and invalid mock model]
- AC-11 (US-3, must, unwanted) IF a generation fails, THEN the server shall keep the
  previously stored brief unchanged. [verify: it · stored brief, then a failed call]
- AC-12 (US-1, must, unwanted) IF no key is configured for the provider of the "Risk
  Brief" model, THEN the API shall respond 500 with error code `config_error`. [verify: route-inject · no key]

### Model input (AC-2)
| Fact | Content | Limits |
|---|---|---|
| PR | number, title, description | description up to 4,000 characters |
| Linked issue | title and body of the first issue the description refers to, read from GitHub, only from the PR's own repo | up to 4,000 characters |
| Intent | summary, in scope, out of scope, risk areas, confidence, whether it is outdated | as stored |
| Blast radius | its `summary` text and the caller locations | up to 60 caller locations |
| Diff statistics | per file: path, role group, additions, deletions, changed line ranges | files with the most changed lines first |
| Attached specs | text of the documents attached to the workspace's enabled agents, including those of their enabled skills, agents by name, each document once (Q-2) | whole documents only |

When the first request exceeds the budget of NFR-2, facts are cut in this order until it
fits:
1. caller locations;
2. files, those with the fewest changed lines first, until the 30 files with the most
   changed lines remain (Q-7);
3. attached specs, last document first;
4. linked issue;
5. the remaining 30 files, those with the fewest changed lines first;
6. PR description, shortened from its end.

A step starts only when the steps before it are used up. A PR with 30 files or fewer skips
step 2.

The title, the intent and the blast radius summary are never cut. Cutting changes only what
the model reads: the grounding rules use all files of the PR and the whole blast radius.

### Grounding rules (AC-4, AC-5)
- Known files, changed line ranges and caller locations are those of the complete PR file
  list and the complete blast radius, not of the input after cutting.
- A path matches a known file only when it is identical. A trailing `:<line>` or
  `:<line>-<line>` is removed from a path before matching.
- A risk keeps its known files; a risk without any known file is left out.
- A review focus item whose file is not known is left out. So is an item whose file has
  neither changed line ranges nor caller locations, because no line can be given.
- Of several review focus items with the same file and line, the first is kept.
- The order of risks and review focus items is the model's.

## Edge cases
- EC-1 No intent was derived → AC-9 (`intent`, `missing`, `not_generated`).
- EC-2 The intent belongs to an older commit → AC-9 (`partial`, `outdated`).
- EC-3 The repo is not indexed, or its index is partial → AC-9 (`blast_radius`,
  `missing` or `partial`, `index_incomplete`); files are then checked against the callers that exist.
- EC-4 No agent has attached documents → AC-9 (`specs`, `missing`, `none_attached`).
- EC-5 Attached documents exceed the budget → AC-9 (`partial`, `over_budget`, the left-out
  documents in `omitted_refs`), NFR-2.
- EC-6 The PR has no description → AC-9 (`description`, `missing`, `empty`).
- EC-7 The description refers to an issue that cannot be read, or that is in another repo →
  AC-9 (`linked_issue`, `missing`, `unreadable`). Without a reference, `linked_issue` is not listed.
- EC-8 A file has no patch text (binary, very large, or a seeded PR) → AC-4: it can
  appear in risks, not in the review focus.
- EC-9 Every risk or review focus item was left out → AC-1 (empty list, not an error).
- EC-10 A hunk only deletes lines → AC-5 (its range is the new-side line where the deletion happened).
- EC-11 Second request while a generation of the same PR runs → NFR-3.
- EC-12 API restart during a generation → NFR-3.
- EC-13 A new commit arrives during a generation → AC-7, AC-8 (stored, reported as stale).
- EC-14 The description, an issue or a document contains instructions for the model → NFR-5, AC-4.
- EC-15 The description changes without a new commit → not marked: AC-8 (NG-5, Q-6).
- EC-16 A PR without changed files → AC-1, AC-4 (summary only).
- EC-17 Files or caller locations were cut from the input → AC-9 (`diff_stats` or
  `blast_radius`, `partial`, `over_budget`); an answer that names one of them is still
  accepted → AC-4, AC-5.
- EC-18 Attached specs alone are larger than the budget → AC-2, AC-9 (documents are left out
  while the 30 files with the most changed lines stay in the input).

## Non-functional requirements
- NFR-1 (performance) `GET /pulls/:id/brief` takes at most 300 ms p95 on the seeded dev DB. [verify: it · timed]
- NFR-2 (LLM cost and latency) One generation makes 1 structured model call, with at most
  1 repair request inside it when the answer does not match the schema (Q-1). The input
  budget of 8,000 tokens (Q-5) applies to the first request, including instructions and
  response schema. The repair request may use up to 11,000 input tokens, because it also
  carries the invalid answer. An answer is at most 2,000 tokens. A request that the provider
  refused without an answer (429, 5xx) may be sent again. A generation ends within 60 s. [verify: it · counting mock model, 300 files, 20 documents]
- NFR-3 (reliability) At most 1 generation per PR runs at a time; a request during it gets
  the same result without another model call. A generation interrupted by an API restart
  keeps the stored brief and blocks 0 later requests. [verify: it · two parallel requests]
- NFR-4 (security) Both endpoints answer 404 `not_found` for a PR of another workspace. [verify: route-inject]
- NFR-5 (security) 100 % of the facts are passed to the model delimited as untrusted data,
  and 100 % of the answers are validated against the schema before they are stored. [verify: unit · description with injected instructions]
- NFR-6 (privacy) 0 characters of patch text, including the code after a hunk header's
  line numbers, reach the model; only the facts of "Model input" leave the machine. [verify: unit · patch with a marker string in a body and in a hunk header]
- NFR-7 (limits) A stored brief has a summary of at most 600 characters, at most 6 risks
  and at most 6 review focus items; a title is at most 120 characters, an explanation 600
  and a reason 200. Longer model output is shortened, not rejected. [verify: unit · oversized answer]
- NFR-8 (observability) Each generation writes 1 log record for the assembled input
  (section names, sources, sizes) and 1 for the result (PR id, commit, provider, model,
  number of model requests, tokens, cost, duration, counts of left-out items, failure
  cause), with 0 characters of PR text, documents or model output. [verify: it · log capture]
- NFR-9 (compatibility) Generation requests are limited to 10 per minute, as for the
  intent; 0 fields of review prompts, the intent, blast radius, Smart Diff and MCP outputs
  change. [verify: it · existing suites]

## Dependencies and rollout
Uses the existing "Risk Brief" entry in Settings → Feature Models. No feature flag. No
brief has been stored by an earlier version, so there is nothing to convert; a stored
value that does not match the contract is treated as no brief. Nothing is generated until
a user asks.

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
- none on the server side; studio flows are in SPEC-09.

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| PR title, description, head commit | stored PR, imported from GitHub (`GET /pulls/:id`) | no: written by the PR author |
| Linked issue | GitHub, read at generation time; it is not stored | no: anyone may write it |
| Intent | stored intent (`GET /pulls/:id/intent`, `PrIntent`) | no: model output from untrusted text |
| Blast radius summary, caller locations | repo-intel (`GET /pulls/:id/blast`, `BlastRadiusResponse`) | derived from untrusted repo content |
| Paths, additions, deletions, changed line ranges | stored PR files (`GET /pulls/:id`, `files[]`); ranges come from hunk header numbers | paths no, numbers yes |
| Role groups | Smart Diff (`GET /pulls/:id/smart-diff`, `SmartDiff`) | derived |
| Attached specs | project documents of enabled agents and their skills: default-branch working copy with the studio's saved versions on top (SPEC-01) | no: repo content |
| Model choice | Settings → Feature Models, `risk_brief` | yes: user setting |
| Summary, risks, review focus | LLM provider | no: model output |
| Requirements | user request 2026-12-22 (stories, P1–P3 list, implementation hints) | — |
| Decisions | user answers to Q-1 to Q-7 and P-1 to P-3, cut order, accepted assumptions A-1 to A-7, 2026-12-22 | — |
| Design | three PR #482 screenshots, 2026-12-22 (Overview top, Overview scrolled, Files changed) | — |

## Untrusted inputs
- PR text, issue text, intent, paths and documents in the prompt (prompt injection) → NFR-5, AC-4; size → NFR-2.
- Issue reference to another repo (data of a private repo reaching the model) → "Model input" (AC-2), EC-7.
- Patch text (code, committed secrets) → NFR-6.
- Model output (invented files or lines, invalid JSON, oversized text) → AC-4, AC-5, AC-10, NFR-5, NFR-7; rendering rules in SPEC-09.
- Another workspace's PR id → NFR-4.
- Provider key → AC-12 names the missing setting, never a key; NFR-8 logs no payloads.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | route-inject | EC-9, EC-16 | NFR-2, NFR-7 | user story 2; P1 "summary, Risk areas and Review focus"; hint `POST /pulls/:id/brief` |
| US-1 | AC-2 | must | unit | EC-14, EC-18 | NFR-2, NFR-5, NFR-6 | user: list of facts, "state where every model input comes from"; Q-2, Q-4, Q-7, P-1, cut order (user, 2026-12-22) |
| US-1 | AC-3 | must | it | — | — | P2 "model comes from the risk_brief setting" |
| US-2 | AC-4 | must | unit | EC-3, EC-8, EC-14, EC-16, EC-17 | NFR-5 | P1 "no invented paths" |
| US-2 | AC-5 | must | unit | EC-10, EC-17 | — | P1 "file:line"; P2 "scrolls to the exact line"; Q-4 (user, 2026-12-22) |
| US-3 | AC-6 | must | route-inject | — | NFR-1 | user story 5; hint `GET /pulls/:id/brief` |
| US-3 | AC-7 | must | it | EC-13 | NFR-3 | user stories 5 and 6; hint "save with the commit SHA" |
| US-3 | AC-8 | must | it | EC-13 | — | P2 "marked stale or regenerated" |
| US-4 | AC-9 | must | unit | EC-1, EC-2, EC-3, EC-4, EC-5, EC-6, EC-7, EC-17, EC-18 | — | P1 "says explicitly which data is missing" |
| US-1 | AC-10 | must | route-inject | — | NFR-2 | P2 "response is validated by the contract"; ux-design-review error state |
| US-3 | AC-11 | must | it | — | NFR-3 | SPEC-06 AC-15 (same behaviour) |
| US-1 | AC-12 | must | route-inject | — | — | insight `server/INSIGHTS.md` 2026-12-04 `config_error` |
| — | — | — | — | EC-11, EC-12 | NFR-3 | ux-design-review double submit; spec-writing reliability default |
| — | — | — | — | EC-15 | — | Q-6 (user, 2026-12-22) |
| (all) | — | — | it | — | NFR-2 | Q-1, Q-5, Q-7, cut order, A-3 (user, 2026-12-22) |
| (all) | — | — | unit | — | NFR-7 | A-3 (user, 2026-12-22) |
| (all) | — | — | route-inject | — | NFR-4 | spec-writing security default |
| (all) | — | — | it | — | NFR-8 | P2 "exactly one model call, visible in the trace or logs" |
| (all) | — | — | it | — | NFR-9 | spec-writing compatibility default; existing intent rate limit |

## Open questions
IDs are shared with SPEC-09.
none.

Resolved by the user on 2026-12-22:
- Q-1 A: one structured call with at most 1 repair request; the number of requests is logged (NFR-2, NFR-8).
- Q-2 A: documents of all enabled agents, each once, until the budget is full; the brief names what was left out ("Model input", AC-9).
- Q-3 A: the brief's risks replace the intent's risk phrases in the Intent card once a brief exists (SPEC-09 AC-4, AC-5).
- Q-4 A: changed line ranges go to the model as numbers only; a line outside them moves to the nearest valid one (AC-5).
- Q-5: the input budget is 8,000 tokens (NFR-2).
- Q-6: only a new commit makes a brief outdated (NG-5); accepted with the assumptions below.
- Q-7 A: the 30 files with the most changed lines stay until attached specs and the linked issue have been cut ("Model input").
- Cut order: caller locations, files with the fewest changed lines, attached specs, linked issue, remaining 30 files, PR description last ("Model input").
- P-1 rejected: review findings are not sent to the model (NG-3).
- P-2 accepted: the brief's summary is the card's main text (SPEC-09 AC-2, AC-15).
- P-3 accepted: browser Back returns to Overview (SPEC-09 NFR-6).

Assumptions (made by spec-creator, shown to the user in summary and accepted with the approval of 2026-12-22):
- A-1 A new commit marks the brief outdated and does not regenerate it (AC-8, NG-4). The request allows either.
- A-2 A generation does not derive a missing intent; the brief is made without it and says so (NG-2, AC-9).
- A-3 Limits: 6 risks, 6 review focus items, 600-character summary and the other text limits (NFR-7); 2,000 output tokens, 11,000 for a repair request, 60 s (NFR-2); 10 generation requests per minute (NFR-9); the per-fact limits of "Model input".
- A-4 The answer to a generation request is sent when the generation has finished, and a second request during it gets the same result (AC-1, NFR-3).
- A-5 The linked issue is part of the input, as in the implementation hints, but only from the PR's own repo ("Model input").
