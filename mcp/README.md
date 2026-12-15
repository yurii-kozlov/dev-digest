# devdigest-mcp — `@devdigest/mcp`

A local **stdio MCP server** that lets an MCP client (Claude Code) use DevDigest
as a tool: list reviewer agents, run a review on a pull request, read findings
and repo conventions. It is a thin adapter over the DevDigest REST API: no
database, no GitHub access, no business rules of its own.

Requires the API to be running (`./scripts/dev.sh`, API on `:3001`).

## Setup

```sh
./scripts/dev.sh            # from the repo root: Postgres + API (+ web)
cd mcp && npm ci            # one-off
```

The server is **opt-in**: nothing starts it automatically — not `./scripts/dev.sh`,
and not Claude Code (there is deliberately no root `.mcp.json`). Start it only when
you need it:

| Client | Command (from the repo root) |
|---|---|
| Claude Code | `claude --mcp-config mcp/claude-mcp.json` — loads server `devdigest` for that session only |
| MCP Inspector (web UI) | `cd mcp && npm run inspect` |
| MCP Inspector (CLI) | `npx -y @modelcontextprotocol/inspector --cli ./mcp/bin/devdigest-mcp --method tools/list` |
| By hand | `cd mcp && npm start` (speaks JSON-RPC on stdin/stdout) |

[`claude-mcp.json`](claude-mcp.json) uses the relative command `./mcp/bin/devdigest-mcp`,
so start `claude` from the repo root. The launcher itself resolves its own directory.

## Tools

| Tool | What it does | Read-only |
|---|---|---|
| `list_agents` | Reviewer agents (id, name, model, enabled); disabled ones hidden unless `include_disabled` | yes |
| `run_agent_on_pr` | Starts a **new** review run with one agent, waits for it, returns verdict + findings | no |
| `get_findings` | Findings of an existing run (latest finished run when `run_id` is omitted) | yes |
| `get_conventions` | Repo coding conventions (accepted only unless `include_unaccepted`) | yes |
| `get_blast_radius` | PR impact map from the repo index: changed symbols, callers (file:line), affected endpoints and crons, degraded/reason | yes |

`repo` is `"owner/name"` (case-insensitive, must already be imported in Studio),
`pr` is the PR number. Findings are concise by default and capped by `limit`;
`response_format: "detailed"` adds rationale, suggestion and confidence.
Exact input/output schemas, descriptions and error texts:
[`specs/M4-mcp.md`](specs/M4-mcp.md).

If a review is still running when the wait budget ends, `run_agent_on_pr`
returns `status: "running"` with a `run_id` (not an error); call `get_findings`
with that `run_id` later.

## Configuration

| Env var | Default | Meaning |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | API base URL; http/https only. A non-local host must be allowed by the server's `API_ALLOWED_HOSTS` |
| `DEVDIGEST_MCP_WAIT_MS` | `90000` | How long `run_agent_on_pr` polls for the run (0–600000 ms) |

Invalid values stop the server at boot with a message on stderr.

> **`MCP_TOOL_TIMEOUT` caveat.** Claude Code aborts a tool call after
> `MCP_TOOL_TIMEOUT`. If you set it below `DEVDIGEST_MCP_WAIT_MS`, lower the wait
> budget too, or long reviews will be cut off by the client instead of returning
> `running`.

## Architecture

```mermaid
flowchart LR
  client["MCP client<br/>(Claude Code)"] -- "JSON-RPC over stdio" --> tools
  subgraph mcp["mcp/src"]
    tools["tools/<br/>schemas · handlers"]
    domain["domain/<br/>resolve · findings · wait"]
    api["api/<br/>REST client · ApiError"]
    tools -- "pure rules" --> domain
    tools -- "HTTP calls" --> api
  end
  api -- "REST + Zod parse" --> server["server API :3001"]
```

Dependencies point one way: `tools → domain` and `tools → api`; `domain` imports
neither (enforced by eslint). Rules and gotchas: [`CLAUDE.md`](CLAUDE.md).

How `run_agent_on_pr` works: resolve the repo via `GET /repos`, the PR via
`GET /repos/:id/pulls/:number` (on 404 it syncs `GET /repos/:id/pulls` once and
retries), the agent by id or exact name; `POST /pulls/:id/review`; then poll
`GET /pulls/:id/runs` every 2 s until the run is `done`/`failed`/`cancelled` or
the budget runs out; finally read the review from `GET /pulls/:id/reviews` by
`run_id`. Polling is used instead of SSE because the DB is the source of truth.

## Testing

```sh
npm run typecheck && npm run lint
npm test                     # hermetic: no API, Docker or server deps

# live lane (opt-in, needs ./scripts/dev.sh running)
DEVDIGEST_API_URL_LIVE=http://127.0.0.1:3001 npm run test:live
LIVE_RUN=1 DEVDIGEST_API_URL_LIVE=http://127.0.0.1:3001 npm run test:live   # also runs a real review (costs LLM tokens)
```

Suite map and CI: [`TESTING.md`](../TESTING.md).

## See also
[`specs/M4-mcp.md`](specs/M4-mcp.md) · [`CLAUDE.md`](CLAUDE.md) · [`INSIGHTS.md`](INSIGHTS.md)
