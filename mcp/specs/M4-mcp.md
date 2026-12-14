# M4 — devdigest-mcp (mcp)

Server side: new endpoint `GET /repos/:id/pulls/:number` (see "API / contract changes").
Overview and setup: [`../README.md`](../README.md).

## Goal
Let an MCP client (Claude Code) review pull requests with DevDigest: a local stdio
MCP server `devdigest` with 5 tools, started on demand only (`claude --mcp-config mcp/claude-mcp.json`, MCP Inspector), not registered in a root `.mcp.json`, as a thin
adapter over the REST API.

## Scope / Non-goals
**In scope**
- Package `mcp/` (npm); 5 tools with input schemas, output schemas and annotations.
- REST-only HTTP client; responses parsed with the shared Zod schemas.
- `run_agent_on_pr` waits by polling `GET /pulls/:id/runs` (every 2 s, budget `DEVDIGEST_MCP_WAIT_MS`, default 90 000 ms, kept under Claude Code's 2-minute background threshold), then reads `GET /pulls/:id/reviews` by `run_id`. A timeout is not an error: it returns `status: "running"` with `run_id` and a hint.
- Repo resolved client-side via `GET /repos` (`full_name`, case-insensitive).
- `agent` is an id or an exact name. There is no enabled/disabled check in the MCP: the server does not enforce it for a single `agentId` either; `list_agents` only hides disabled agents by default.
- Concise output by default; `detailed` adds `rationale`, `suggestion`, `confidence`. Findings are filtered by `min_severity` and sorted CRITICAL → SUGGESTION, then file and line.
- Output schemas are built in `mcp/` (`.pick()` of the shared schemas); `BlastRadiusResponse` (M4 blast radius) is added to `@devdigest/shared`.

**Non-goals**
- `agent: "all"` (one call = one agent), progress notifications, cancelling a run when the MCP request is cancelled, HTTP transport, extracting conventions through MCP, changes to `client/`.

## API / contract changes
**Server.** New `GET /repos/:id/pulls/:number` → `PrMeta`. DB-only (no GitHub sync), workspace-scoped; `number` is a positive integer. Unknown repo or PR → 404 `not_found`; invalid `number` → 422 `validation_error`. DB schema is unchanged. `GET /pulls/:id/blast` (see `server/specs/M4-blast-radius.md`) backs `get_blast_radius`; an unknown PR returns the existing "PR unknown" error.

**Server name and instructions**
> Local DevDigest pull-request reviewer. Typical flow: list_agents → run_agent_on_pr(repo, pr, agent) → get_findings(repo, pr, run_id) if the run was still running. repo is "owner/name", pr is the PR number. get_conventions returns the repo's coding rules. Requires the DevDigest API (./scripts/dev.sh).

**Shared input fields** (flat primitives; the `repo` format is checked in the handler to return an actionable error)
```ts
const repo = z.string().min(3).describe('GitHub repository as "owner/name", e.g. "acme/api"');
const pr = z.number().int().positive().describe('Pull request number, e.g. 42');
const min_severity = Severity.default('SUGGESTION').describe('Lowest severity to include');
const limit = z.number().int().min(1).max(100).default(20).describe('Max findings to return');
const response_format = z.enum(['concise', 'detailed']).default('concise')
  .describe('concise: location + title; detailed: adds rationale, suggestion, confidence');
```

**Shared output `RunResult`** (`run_agent_on_pr`, `get_findings`)
```ts
const FindingBrief = Finding.pick({ severity, category, title, file, start_line, end_line })
  .extend({ rationale: z.string().optional(), suggestion: z.string().min(0).nullish(), confidence: z.number().optional() });
const RunResult = z.object({
  status: z.enum(['done', 'running']),
  run_id: z.string(), repo: z.string(), pr: z.number().int(), agent: z.string(),
  verdict: Verdict.nullable(), score: z.number().int().nullable(), summary: z.string().min(0).nullable(),
  cost_usd: z.number().finite().nullable(),
  counts: z.object({ critical: z.number().int(), warning: z.number().int(), suggestion: z.number().int() }),
  findings: z.array(FindingBrief),   // sorted CRITICAL → SUGGESTION, then file/line
  truncated: z.boolean(),
  hint: z.string().optional(),
});
```
Nullable primitives carry a no-op check (`.min(0)`, `.finite()`) so `zod-to-json-schema` emits `anyOf: [{type}, {type: "null"}]` instead of the less portable `type: ["string", "null"]`; no output schema may contain an array `type`.

`counts` always covers all findings of the review; `findings` is filtered and capped. For `status: "running"`, `verdict`/`score`/`summary` are `null`, `counts` are 0 and `findings` is empty.

**Tools**

| Tool | title | Input | Output | Annotations |
|---|---|---|---|---|
| `list_agents` | List reviewer agents | `{ include_disabled?: boolean = false }` | `{ agents: [{ id, name, description, model, enabled }] }` | readOnly ✓, openWorld ✗ |
| `run_agent_on_pr` | Run review on a PR | `{ repo, pr, agent: string, min_severity?, limit?, response_format? }` | `RunResult` | readOnly ✗, destructive ✗, idempotent ✗, openWorld ✓ |
| `get_findings` | Get review findings | `{ repo, pr, run_id?: string, min_severity?, limit?, response_format? }` | `RunResult` | readOnly ✓, openWorld ✗ |
| `get_conventions` | Get repo conventions | `{ repo, include_unaccepted?: boolean = false, limit?: int 1–100 = 30 }` | `{ repo, conventions: [{ rule, evidence_path, confidence, accepted }], total, truncated, hint? }` (sorted by confidence, desc) | readOnly ✓, openWorld ✗ |
| `get_blast_radius` | PR blast radius | `{ repo, pr }` | `{ repo, pr, ...BlastRadiusResponse }` (shared, `brief.ts`): changed symbols, downstream callers/endpoints/crons, `degraded`, `reason?` | readOnly ✓, openWorld ✗ |

**Descriptions (verbatim)**
- `list_agents`: "List the reviewer agents configured in DevDigest: id, name, model, enabled. Call this first to get a valid `agent` for run_agent_on_pr. Example: {} or {\"include_disabled\": true}."
- `run_agent_on_pr`: "Review a pull request with one DevDigest reviewer agent and return the finished result: verdict, score and findings sorted by severity. Each call starts a NEW run (costs LLM tokens) and waits up to ~90 s; if the run is still going it returns status \"running\" with run_id, then call get_findings. Example: {\"repo\": \"acme/api\", \"pr\": 42, \"agent\": \"General Reviewer\"}."
- `get_findings`: "Get the verdict and findings of an existing DevDigest review run on a pull request, without starting a new run. Omit run_id for the latest finished run. Example: {\"repo\": \"acme/api\", \"pr\": 42}."
- `get_conventions`: "Get the coding conventions DevDigest extracted for a repository: rule, evidence file, confidence. Use before writing or reviewing code in that repo. Returns accepted conventions only unless include_unaccepted is true. Example: {\"repo\": \"acme/api\"}."
- `get_blast_radius`: "Get a pull request's impact map from the repo index: changed symbols, their callers (file:line), affected HTTP endpoints and crons, plus degraded/reason when the index is incomplete. Call before changing or reviewing code that others depend on. Example: {\"repo\": \"acme/api\", \"pr\": 42}."

**Error texts** (`isError: true`)

| Case | Text |
|---|---|
| API down | `DevDigest API is not reachable at <url>. Start it with ./scripts/dev.sh, then retry.` |
| bad repo format | `repo must be "owner/name", e.g. "acme/api"; got "<value>".` |
| repo unknown | `Repository "<repo>" is not in DevDigest. Known: <full_name, …>. Add it in Studio (Repos), then retry.` |
| PR unknown | `PR #<n> not found in <repo> (only open and recently closed PRs are imported). Check the number.` |
| agent unknown / ambiguous | `Agent "<agent>" not found. Call list_agents and pass an id or exact name. Available: <names>.` / `… matches several agents: <id: name, …>. Pass the id.` |
| run failed / cancelled | `Run <run_id> <status>: <server error>. Fix the cause (e.g. API key / model in Settings) and call run_agent_on_pr again.` |
| no finished runs | `No finished review for <repo>#<n>. Call run_agent_on_pr to start one.` |
| run_id not in PR | `Run <run_id> does not belong to <repo>#<n>. Omit run_id to get the latest finished run.` |
| 429 | `Review rate limit reached (10 per minute). Wait a minute before calling run_agent_on_pr again; do not retry immediately.` |
| config_error / 5xx | `<server message>. Check Settings (API key, feature model) in Studio.` |
| no conventions (not an error) | `hint: "No conventions yet. Extract them in Studio (repo → Conventions)."` |

A 403 `forbidden_host` from the API is reported with a pointer to `API_ALLOWED_HOSTS`.

## Acceptance criteria
- [ ] `tools/list` returns exactly the 5 tools above with the annotations in the table; all 5 declare an `outputSchema` (4 built in `mcp/` from shared schemas, `get_blast_radius` uses `BlastRadiusResponse` + `repo`, `pr`).
- [ ] On success `structuredContent` validates against the `outputSchema` and equals the JSON text mirror in `content`.
- [ ] `run_agent_on_pr` on the dev stack returns `{status: "done", verdict, findings[]}`, or after the wait budget `{status: "running", run_id, hint}`; the review is POSTed exactly once per call.
- [ ] If the PR is not in the DB, `run_agent_on_pr` syncs `GET /repos/:id/pulls` once and retries; `get_findings` never syncs.
- [ ] Every expected failure in the error table returns `isError: true` with the next step; none surfaces as a protocol error.
- [ ] stdout carries JSON-RPC only (logs go to stderr); with an unreachable API, `initialize` and `tools/list` still work and `list_agents` returns the "API down" error.
- [ ] `npm test` in `mcp/` runs without the API, Docker or `server/node_modules`; the live lane is opt-in (`DEVDIGEST_API_URL_LIVE`, and `LIVE_RUN=1` for `run_agent_on_pr`).
- [ ] `GET /repos/:id/pulls/:number` has unit, integration and route-smoke tests; `pnpm lint:arch` baseline does not grow; migrations are unchanged.
