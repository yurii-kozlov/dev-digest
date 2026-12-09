# M3 — Intent-aware review (reviewer-core)

Server side: [`server/specs/M3-intent.md`](../../server/specs/M3-intent.md).

## Goal
Use the PR's derived intent to keep reviews on scope: the model tags each finding
`in_scope` / `out_of_scope`, and a deterministic filter after grounding suppresses out-of-scope
noise while keeping one serious signal.

## Scope / Non-goals
**In scope**
- `ReviewInput.intent?` (`IntentContext`): rendered after `## PR description` as
  `## Stated intent (derived — verify against the diff)` wrapped with `wrapUntrusted('intent', …)`,
  plus a trusted `## Scope rules` paragraph. No intent: prompt is byte-identical to before.
- `src/review/scope-filter.ts`, applied after `groundFindings` on every strategy.
  Modes: `enforce` (confidence high/medium and intent not stale), `hint` (low confidence or stale:
  nothing dropped), `off` (no intent).
- Serious = severity CRITICAL, or category `security` with severity >= WARNING.
- In `enforce`: out-of-scope non-serious findings are dropped; all serious out-of-scope findings are
  collapsed into exactly ONE finding of kind `out_of_scope` (highest severity, then confidence).
- Untagged findings are never dropped. Score is recomputed from the post-filter findings.

**Non-goals**
- Keyword denylists; the grounding gate and `INJECTION_GUARD` stay the defence.

## API / contract changes
`ReviewOutcome.scope { mode, suppressed, collapsed }`; `PromptAssembly.intent`; exports in `index.ts`.

## Acceptance criteria
- Grounding still runs first; the filter never un-drops a finding.
- `hint`/`off` return the findings unchanged.
- Works for single-pass and map-reduce.
