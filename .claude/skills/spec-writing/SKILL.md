---
name: spec-writing
description: "How DevDigest feature specs are written and read (Spec Driven Development): the spec template for <pkg>/specs/M<N>-<slug>.md, EARS acceptance criteria with IDs, priorities and [verify: …] tags, allowed system names, size limits, the DevDigest untrusted-input checklist and the NFR categories with DevDigest starting thresholds, the traceability matrix and the spec lint checklist. Use it when writing, finalizing or reviewing a spec, when turning an idea or design into acceptance criteria, or when planning or verifying work against a spec's AC-n IDs. Not for how to implement a feature (see onion-architecture, frontend-ui-architecture) or for UI state and accessibility review (see ux-design-review)."
metadata:
  version: "1.0.0"
  updated: "2026-12-18"
---

# Spec writing (DevDigest)

A spec says **what** the system must do and **why**, never **how**. It is the
input of `implementation-planner`, the checklist of `plan-verifier` (which traces
`AC-n` IDs) and the source of tests for `test-writer`. See `examples.md` for a
complete example spec and bad → good AC pairs.

## Template

File: `<pkg>/specs/M<N>-<slug>.md` (`pkg` ∈ server, client, reviewer-core, mcp;
`slug` kebab-case, the same in every package of one feature).

```markdown
# Spec: <feature name> (<package>)
Spec ID: SPEC-NN
Status: draft
Milestone: M<N>
Author: spec-creator | <person>
Supersedes: <SPEC-NN (path)> | none
Related: <SPEC-NN (path), …> | none
Depends on: <SPEC-NN / milestone / external API> | none

## Problem and user
<Who has the problem (studio user, contributor, MCP client, reviewer agent),
what hurts today, why now. 3–6 sentences.>

## Glossary
- **<term>**: <meaning in this feature>. (Only terms a reader could misread;
  reuse the wording of related specs.)

## Goals / Non-goals
**Goals**
- G-1 …
**Non-goals**
- NG-1 … (with the reason or the milestone that owns it)

## User stories
- US-1 (must) As a <user>, I want <capability>, so that <outcome>.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN <trigger>, the <system> shall <response>. [verify: route-inject]
- AC-2 (US-1, should, unwanted) IF <condition>, THEN the <system> shall <response>. [verify: rtl]

## Edge cases
- EC-1 <situation> → AC-n | open (Q-n)

## Non-functional requirements
- NFR-1 (<category>) <requirement with a measurable threshold>. [verify: <level> · <hint>]
  (Categories and DevDigest defaults: "Non-functional requirements" below.)

## Dependencies and rollout
<Specs or milestones this needs; feature flag (ties to EARS WHERE); what happens to
existing data and to users on the old version; "none" with the reason.>

## Affected e2e flows
- `e2e/specs/<NN>-<name>.flow.json`: <what changes for the user in that flow> | none

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
<Also: the design files, issues and docs this spec was derived from, with links.>

## Untrusted inputs
<Every input from outside the system and how it must be handled. Each rule as an
AC or NFR (by ID), or "none" with the reason. Use the checklist below.>

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | rtl | EC-1 | NFR-1 | design `<file>` frame "<name>" |
| US-1 | AC-2 | must | e2e · 04-pr-findings | — | — | Q-2 (user, 2026-12-18) |
| — | — | — | — | EC-2 | — | open Q-3 |
| (all) | — | — | rtl | — | NFR-2 | insight `client/INSIGHTS.md:12` |

## Open questions
- Q-n (blocking | non-blocking) <question> (raised <YYYY-MM-DD>) — options: … — recommended: …
```

Header rules:
- **Spec ID** is global across the four `specs/` folders: highest existing + 1,
  two digits minimum. Find it with
  `rg -o 'Spec ID: SPEC-[0-9]+' server/specs client/specs reviewer-core/specs mcp/specs | sort -t- -k3 -n | tail -1`.
  A multi-package feature takes consecutive IDs.
- **Status** lifecycle: `draft` (spec-creator) → `approved` (only when the user
  says so) → `implemented` (set by the main session after `plan-verifier` PASS,
  together with the index row). `approved` and `implemented` specs are frozen:
  a change is a new spec with `Supersedes:`.
- **Author: spec-creator** marks a draft the agent may keep editing. A draft with
  another author is edited only when the caller asks for it.
- **Legacy specs** (no `Spec ID:` line) are read-only context.

## Acceptance criteria

Each AC line: `AC-n (<US-n>, <priority>, <pattern>) <EARS sentence> [verify: <level> · <hint>]`.
The hint is optional and short.

### EARS patterns (exactly one per AC, keyword in capitals)

| Pattern | Form |
|---|---|
| Ubiquitous | The <system> shall <response>. |
| Event-driven | WHEN <trigger>, the <system> shall <response>. |
| State-driven | WHILE <state>, the <system> shall <response>. |
| Unwanted behaviour | IF <condition>, THEN the <system> shall <response>. |
| Optional feature | WHERE <feature is enabled>, the <system> shall <response>. |

Combinations only in this order: WHERE → WHILE → WHEN/IF.

### `<system>`: use one of these names

| Name | Means |
|---|---|
| the studio | the Next.js client as the user sees it (or a named screen: "the PR detail page") |
| the API | the Fastify server's HTTP interface |
| the server | server-side behaviour not visible as one HTTP call (jobs, schedulers) |
| repo-intel | the indexing / blast-radius service inside the server |
| reviewer-core | the pure review engine (diff → prompt → LLM → findings) |
| the MCP server | the `devdigest` stdio MCP server |

Not "the system" and no synonyms ("frontend", "backend", "app") once a name exists.

### Priority

`must` (the feature is not done without it) · `should` (expected, can move to a
follow-up spec) · `could` (nice to have). User stories carry one too. The planner
cuts increments along this line.

### `[verify: …]`: how the AC will be proven, not how it is built

| Tag | Proof |
|---|---|
| `unit` | pure function / domain test (server, reviewer-core, client helper) |
| `it` | server `*.it.test.ts` against Postgres |
| `route-inject` | Fastify `inject` on the HTTP contract |
| `rtl` | React Testing Library component/hook test |
| `e2e` | an `e2e/specs/*.flow.json` flow (name it in **Affected e2e flows**) |
| `mcp` | MCP tool call test |
| `manual` | only when no automated proof is reasonable; say why in the AC |

Pick the cheapest level that observes the behaviour. An AC you cannot tag is not
testable: rewrite it.

**Verification hint** (after `·`, optional, ≤ 10 words): the observable or the
test condition that proves the AC, never the implementation. Good:
`[verify: rtl · empty findings response]`, `[verify: e2e · 04-pr-findings]`,
`[verify: route-inject · 404 for another workspace's PR]`,
`[verify: unit · 5 001-line diff fixture]`,
`[verify: manual · screen reader announces result; no axe rule covers it]`.
Bad: `[verify: rtl · mock useFindings hook]` (names the implementation).

### Rules

- **Testable:** observable result; numbers with units ("within 2 s", "at most 50
  items"); no vague words (fast, user-friendly, robust, properly, as appropriate,
  intuitive, seamless, support without saying what).
- **One `shall` per AC.** Split "and" into two ACs.
- **No implementation:** no table, column, component, hook, file or library names,
  unless part of a public contract (endpoint path, Zod schema name, MCP tool name,
  error code).
- **Traceability:** every US has ≥ 1 AC; every EC points to an AC or a Q; every
  `must` US has ≥ 1 `must` AC.
- **Stable IDs:** never renumber in an existing draft; retire as
  `AC-n (removed: <reason>)`. New ones take the next free number.

### Size limits

One spec per package per feature. Split the feature (new slug or follow-up
milestone) when a spec passes **15 ACs** or **5 user stories**: a spec that big
is several features.

## Non-functional requirements

Consider **every** category for every feature. Write an NFR where it applies;
where it does not, the agent reports `n/a: <reason>` (not in the spec). Every
NFR has a number with a unit, a scope (which action, which data size) and a
`[verify: …]` tag. Defaults below are starting points: use them only if the
user or a design does not give a different number, and say so in the report.

| Category | Ask | DevDigest starting point | Typical verify |
|---|---|---|---|
| Performance | latency of the user-visible action at a stated data size | API read p95 ≤ 300 ms on the seeded dev DB; studio shows feedback ≤ 100 ms after a click | `it`, `e2e` |
| LLM cost and latency | tokens / $ per run, timeout, what the user sees while waiting | cost shown per run (M1 cost badge); a run that exceeds its timeout ends as failed, not hanging | `unit`, `it` |
| Reliability | timeouts, retries, partial failure, idempotency, restart | double submit creates one result; a job survives an API restart or ends as failed | `it`, `route-inject` |
| Security | untrusted inputs, authz between workspaces, secrets | see "Untrusted inputs checklist"; another workspace's data → 404 | `route-inject`, `unit` |
| Privacy | what leaves the machine (LLM, GitHub, web) | only the diff and the prompt go to the LLM provider; no secrets in prompts or logs | `unit`, `manual` |
| Accessibility | WCAG 2.2 AA criteria by number (see ux-design-review) | keyboard operable, accessible names, contrast ≥ 4.5:1 | `rtl`, `manual` |
| Observability | what is logged or shown when it fails | failures logged with run/PR id and cause; no payload bodies in logs | `it` |
| Compatibility | existing data, old clients, MCP consumers, shared contract | existing rows readable without manual migration; additive contract changes | `it`, `mcp` |
| Limits and scale | max items, sizes, pagination | stated max with unit and the behaviour above it (truncate + tell the user) | `unit`, `rtl` |

## Traceability

`## Traceability` comes right before `## Open questions`, is written after the ACs and kept
in sync on every edit. It lets the planner, test-writer and plan-verifier follow
each requirement in both directions:

- **forward**: US → AC → verify level (→ e2e flow); EC → AC or Q;
- **backward**: every AC and NFR → a source (design frame, issue, insight line,
  research `RR-n`, user answer `Q-n` / `P-n`, related spec).

Rules: one row per AC; edge cases without an AC get their own row pointing to
the open Q; NFRs that apply to the whole feature use `(all)` as US. A row
without a source means the requirement was invented: find the source or raise
a question. The table never adds requirements: it only indexes the sections
above it.

## Cross-package features

One spec per affected package, the same `M<N>-<slug>`, consecutive Spec IDs,
`Related:` both ways. The shared contract (endpoint, request/response shape,
error codes, Zod schema name) is described in **the same words** in every spec
that uses it; copy the paragraph, do not paraphrase. A change to
`@devdigest/shared` is a contract change in both the server and client spec.

## Untrusted inputs checklist (DevDigest)

For each source the feature touches, write the handling rule as an AC or NFR:

| Source | Typical risk | Typical rule |
|---|---|---|
| PR title, body, comments, branch names | XSS in the studio, prompt injection | rendered as text or sanitized markdown; passed to the LLM as delimited data, never as instructions |
| Diffs and repo files | prompt injection, huge payloads, binary/unicode | size cap with unit (lines / KB), truncation is reported to the user, never executed |
| LLM output (findings, summaries) | invented file:line, markdown/HTML injection, invalid JSON | validated against a Zod schema; findings without a grounded location are dropped or flagged; escaped in UI |
| Imported skills, archives, conventions | path traversal, oversize, instructions to the agent | size and file-count caps, path normalised, content treated as data |
| GitHub API / webhooks | rate limits, partial data, token scope | rate-limit and 4xx/5xx behaviour as IF/THEN ACs; token never logged or returned |
| User-entered text (settings, prompts, names) | length, unicode, injection | length limits, trimmed, escaped |
| Web content, URLs | SSRF, tracking | allowlisted hosts or no server-side fetch |
| Secrets (API keys, tokens) | leaks to logs, responses, LLM prompts | NFR: never in logs, responses or prompts; masked in UI |

"none" is allowed only with the reason (e.g. "reads only server-computed data").

## Lint checklist (run before returning or approving)

- [ ] Header complete; Spec ID unique across all four `specs/` folders.
- [ ] Every AC: one pattern, one `shall`, a priority, a `[verify: …]` tag, a
      concrete `<system>`, no vague words, no implementation names.
- [ ] Every US has an AC; every EC maps to an AC or a Q; IDs never renumbered.
- [ ] Every NFR has a number with a unit.
- [ ] Every external input appears in **Untrusted inputs** with a rule by ID.
- [ ] `e2e` tags appear in **Affected e2e flows**.
- [ ] Size within limits, or a split is proposed as a question.
- [ ] Multi-package: `Related:` both ways; shared contract text identical.
- [ ] Every NFR category considered (NFR or `n/a: reason` in the report).
- [ ] `[verify: …]` hints name an observable, not an implementation.
- [ ] `## Traceability`: one row per AC, every EC and NFR present, every row has
      a source, IDs match the sections above.
- [ ] Open questions are tagged blocking / non-blocking; no `pending RR-n` left
      when the research came back.
