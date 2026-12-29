# Spec: Origin of a review's cost (reviewer-core)
Spec ID: SPEC-12
Status: approved
Milestone: M8
Author: spec-creator
Supersedes: none
Related: SPEC-10 (server/specs/M8-agent-performance.md), SPEC-11 (client/specs/M8-agent-performance.md)
Depends on: M1 run cost (server/specs/M1-cost-badge.md)

## Problem and user
A studio user wants to know which costs are DevDigest estimates and which are amounts from
the provider. The review engine is the only place that knows this: OpenRouter usually
returns a cost with its answer, and otherwise the engine falls back to a price table. Today
both cases end in the same number and the difference is lost. This spec makes the engine
report the origin together with the cost, so that SPEC-10 can store it.

## Glossary
- **Billed**: the amount the LLM provider reported for the requests. It is not compared with
  an invoice.
- **Estimated**: computed by DevDigest from token counts and a price table.
- **Call**: one structured model call of a review, including its repair requests; a review of
  a large diff makes several calls.

## Goals / Non-goals
**Goals**
- G-1 Every known review cost carries its origin.

**Non-goals**
- NG-1 Changing how a cost amount is computed or summed.
- NG-2 More or other model calls, or a provider billing API.
- NG-3 Reporting costs of failed or cancelled reviews.

## User stories
- US-1 (must) As a studio user, I want the origin of a cost to be recorded when the review
  runs, so that estimates and billed amounts can be told apart later.

## Acceptance criteria (EARS)
- AC-1 (US-1, must, event-driven) WHEN the provider reports a cost for every request of a
  call, reviewer-core shall return the origin `billed` with the cost of that call. [verify: unit]
- AC-2 (US-1, must, unwanted) IF the provider reports no cost for at least one request of a
  call and the cost is known, THEN reviewer-core shall return the origin `estimated` for that
  call. [verify: unit · price table only; reported cost on 1 of 2 requests]
- AC-3 (US-1, must, unwanted) IF the provider reports a cost that is not a finite number of at
  least 0, THEN reviewer-core shall treat it as not reported. [verify: unit · -1, NaN, text]
- AC-4 (US-1, must, event-driven) WHEN a review with a known cost finishes, reviewer-core shall
  return the origin `billed` if all its calls are billed and `estimated` otherwise. [verify: unit · 2 billed calls; 1 billed and 1 estimated]
- AC-5 (US-1, must, unwanted) IF the cost of a review is unknown, THEN reviewer-core shall
  return `null` as its origin. [verify: unit · one call without a known price]

## Edge cases
- EC-1 The provider reports a cost of 0 (free model) → AC-1 (billed, $0).
- EC-2 A provider returns a cost without an origin → AC-4 (counts as `estimated`, never as billed).
- EC-3 The user's own provider key is stored at OpenRouter → AC-1 (billed is what OpenRouter
  reported; a charge made directly by the other provider may not be part of it).

## Non-functional requirements
- NFR-1 (LLM cost) The number of model requests per review and the cost amounts are unchanged
  for 100 % of valid reported costs. [verify: unit · existing cost tests]
- NFR-2 (compatibility) Existing providers that return no origin need 0 changes to keep
  working. [verify: unit · provider without an origin]

## Dependencies and rollout
Comes before SPEC-10 AC-15. No feature flag and no data change.

### Contract
Additive changes to `@devdigest/shared` (both copies) and to the engine's public result:
- `CostOrigin` = `"billed" | "estimated"`.
- `StructuredResult` gains optional `costOrigin: CostOrigin | null`.
- `ReviewOutcome` gains `costOrigin: CostOrigin | null`.

## Affected e2e flows
none (e2e flows make no model calls).

## Inputs and provenance
| Input | Comes from (module, endpoint, contract, design) | Trusted? |
|---|---|---|
| Reported cost | LLM provider response; OpenRouter documents it as "the total amount charged to your account" (https://openrouter.ai/docs/use-cases/usage-accounting, read 2026-12-26) | no |
| Token counts and price table | provider response, DevDigest | estimate only |
| Requirements | user request 2026-12-26; Q-1 (user, 2026-12-26) | — |

## Untrusted inputs
- Cost reported by the provider → AC-3.
- No other new input: prompts, diffs and findings are handled as before.

## Traceability
| US | AC | Priority | Verify | Edge cases | NFR | Source |
|---|---|---|---|---|---|---|
| US-1 | AC-1 | must | unit | EC-1, EC-3 | NFR-1 | Q-1 (user, 2026-12-26) |
| US-1 | AC-2 | must | unit | — | NFR-1 | Q-1 (user, 2026-12-26) |
| US-1 | AC-3 | must | unit | — | — | untrusted inputs checklist (LLM provider data) |
| US-1 | AC-4 | must | unit | EC-2 | NFR-2 | Q-1 (user, 2026-12-26); large diffs use several calls |
| US-1 | AC-5 | must | unit | — | — | M1 run cost: an unknown cost stays `null` |

## Open questions
none.
