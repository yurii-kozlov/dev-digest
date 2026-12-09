# M3 — Intent card (client)

Server side: [`server/specs/M3-intent.md`](../../server/specs/M3-intent.md).

## Goal
Show the PR's derived intent on the PR page before the review results, with the signals a
reviewer needs to trust it (confidence, staleness, missing context, sources).

## Scope / Non-goals
**In scope**
- `IntentCard` at the top of the Overview tab (the default tab, before any review result), in the
  Overview card grid that later cards such as Blast Radius (M4) join: summary, in/out of scope, risk areas, badges
  (Stale, Low confidence, Missing context N), sources with status chips, model name, Re-classify.
- States: loading skeleton, empty (Classify), pending ("Classifying…", aria-live), error + retry.
- Hook `src/lib/hooks/intent.ts` (`usePrIntent`, `useClassifyIntent`); finishing a run
  invalidates the intent query (a review may have derived it).
- Trace drawer shows the injected intent block; `out_of_scope` findings get a badge.
- Strings in `messages/en/intent.json`.

**Non-goals**
- Editing the intent by hand, auto re-classification.

## API / contract changes
Uses `GET /pulls/:id/intent` and `POST /pulls/:id/intent/classify`; `review_intent` default and label
mirrored in `src/lib/feature-models.ts`.

## Acceptance criteria
- Component → hook → `api.ts`; no fetch in components; shared types via `import type` only.
- Card is the first thing on the Overview tab and is not repeated on the Findings tab.
