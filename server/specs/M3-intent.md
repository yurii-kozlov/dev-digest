# M3 — Intent layer (server)

Reviewer side: [`reviewer-core/specs/M3-intent-scope.md`](../../reviewer-core/specs/M3-intent-scope.md).
UI side: [`client/specs/M3-intent-card.md`](../../client/specs/M3-intent-card.md).

## Goal
Before a review, turn the PR's title, description, linked issues/specs/plans and its changed-file
list into a structured **intent** (summary, in scope, out of scope, risk areas, confidence,
missing context). The intent is stored per PR tied to the head SHA, shown on the PR page and
injected into the reviewer prompt so out-of-scope findings can be suppressed.

## Scope / Non-goals
**In scope**
- Module `src/modules/intent/` (domain / application / infrastructure / http / index), onion layout.
- One cheap structured LLM call (`schemaName: 'IntentClassification'`) with the workspace's
  `review_intent` feature model (default `openrouter` / `google/gemini-3.1-flash-lite`).
- Input: title, description (4000 chars), linked sources (max 5, 8000 chars each) and the changed
  files with hunk headers only (no diff bodies). Every block is wrapped as untrusted.
- Links are parsed in pure code into typed refs. Only GitHub refs are resolved, through the
  authenticated `GitHubClient` port (`getIssue`, new `getFileContent`). Any other URL is recorded as
  `unsupported`; fetch failures as `unreachable`; both go to `missing_context`. Nothing is invented.
- Staleness: `stale = intent.head_sha !== pull.headSha`, computed on read.
- A review derives the intent automatically when none is stored (best-effort: a failure lets the
  review continue without intent). A stored intent is never silently overwritten.
- Logs carry section names, sizes, token estimates, model and statuses only, never content.

**Non-goals**
- Auto re-classification on head move (only a stale badge), Jira/Linear/Notion/gist or any
  non-GitHub fetching, a generic HTTP fetcher, manual editing of the intent.
- Removing the legacy `Intent` / `PrIntentRecord` contracts.

## API / contract changes
`@devdigest/shared`: new `contracts/intent.ts` (`IntentClassification`, `PrIntent`, `IntentSource`,
`PrIntentResponse`); `Finding.scope`, `FindingKind` += `out_of_scope`; `PromptAssembly.intent`;
`FeatureModelId` `review_intent` default changed. `GitHubClient.getFileContent(repo, path, ref)`.

| Route | Result |
|---|---|
| `GET /pulls/:id/intent` | `{ intent: PrIntent \| null }` (with `stale`); 404 unknown PR |
| `POST /pulls/:id/intent/classify` | `PrIntent`; 404 unknown PR; 429 over 10/min |

DB: migration `0013_*` adds columns to `pr_intent` (risk_areas, confidence, missing_context,
sources, head_sha, provider, model, tokens, cost, created_at).

## Acceptance criteria
- No diff body reaches the intent call; each block is `wrapUntrusted`.
- Only GitHub issue/PR/blob/raw refs are fetched; lookalike hosts, userinfo, ports, IP literals and
  non-https are `unsupported`.
- Empty description caps confidence at medium (low without fetched sources); unreachable or
  unsupported sources cap it at medium.
- Every query is workspace-scoped; `pnpm lint:arch` passes with no new violations.
