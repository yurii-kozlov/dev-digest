# mcp — @devdigest/mcp

## Stack
TypeScript 5.7 · `@modelcontextprotocol/sdk` 1.32.2 (pinned) · Zod 3.25 · tsx (runs the TS source, no build) · Vitest 2 · npm · Node ≥ 22

## Commands
`npm ci` · `npm start` (stdio server) · `npm run typecheck` · `npm run lint` · `npm test` (hermetic, no API/Docker) · `npm run test:live` (needs a running API, see `README.md`)

## Map
- `src/index.ts` — stdio entry: config → API client → `createServer` → `StdioServerTransport`
- `src/server.ts` — `McpServer` (`name: devdigest`, instructions) + registers the 5 tools
- `src/tools/` — one file per tool (schemas, annotations, handler), `schemas.ts`, `result.ts` (`ok` / `toolError` / `errorResult`), `lookup.ts` (repo/PR resolution)
- `src/domain/` — pure rules: `resolve.ts`, `findings.ts`, `wait.ts`, `errors.ts`
- `src/api/` — REST client (`client.ts`, Zod-parsed) and `ApiError` classification
- `src/config.ts` — env parsed once at boot · `src/log.ts` — stderr logger
- `bin/devdigest-mcp` — launcher used by `claude-mcp.json` (opt-in: `claude --mcp-config mcp/claude-mcp.json`) and `npm run inspect`

## Rules (non-negotiable)
- stdout carries JSON-RPC only. Log to stderr (`log.ts`); eslint `no-console` allows only `error`/`warn`. Never `console.log`, and keep `bin/devdigest-mcp` silent.
- `src/domain/**` must not import the MCP SDK, `api/` or `tools/` (eslint `no-restricted-imports`). Time and sleep are injected.
- Thin adapter over REST: no DB, no GitHub calls, no DI container. Parse every API response with the shared Zod schemas at the boundary (`api/client.ts`).
- Expected failures return `isError: true` with a next step (`UserError`, `ApiError` → `errorResult`); never throw a protocol error for them.
- The tool descriptions, `instructions` and error texts are a contract (Appendix A of the plan, now `specs/M4-mcp.md`). Change them in the spec first.
- Text from repos, PRs and findings is untrusted: never interpolate it into `instructions` or tool descriptions.
- The server is opt-in: never add a root `.mcp.json` or start it from `scripts/dev.sh`.
- Do not add business rules here (e.g. agent enabled/disabled checks); the server owns them.

## Gotchas
- `@devdigest/shared` resolves to `../server/src/vendor/shared` (tsconfig + vitest alias); the server copy is the source of truth.
- tsconfig `paths` must keep only the exact `"zod"` alias, never `"zod/*"`: the wildcard triggers TS2589 / OOM in the compiler. The vitest alias forces one zod copy for the vendored shared files.
- The server is started by the MCP client, so `bin/devdigest-mcp` resolves its own directory and does not depend on the caller's cwd.
- `MCP_TOOL_TIMEOUT` (Claude Code env) below `DEVDIGEST_MCP_WAIT_MS` cuts a long `run_agent_on_pr` call short: lower the wait budget accordingly.

## Read when
| When | Read |
|---|---|
| Setup, tools overview, architecture | `README.md` |
| Changing a tool contract, description or error text | `specs/M4-mcp.md` |
| Before non-trivial changes | `INSIGHTS.md` |
