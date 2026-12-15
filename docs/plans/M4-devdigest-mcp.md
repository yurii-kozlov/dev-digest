# Development Plan: локальний `devdigest-mcp` (M4)

Статус: узгоджено (2026-12-12). Q1–Q5 вирішені — див. «Resolved decisions». Автор: planner agent.

## Goal & scope
- stdio MCP-сервер `devdigest` у `/.mcp.json`, 5 tools, тонкий адаптер над REST API (`./scripts/dev.sh`, :3001).
- In scope: пакет `mcp/` (npm); 5 tools з input/output schemas та annotations; HTTP-клієнт; polling run; новий endpoint `GET /repos/:id/pulls/:number`; тести; `.mcp.json`; CI + verify-all; docs.
- Out of scope: реалізація Blast Radius; progress notifications; cancel run при cancel MCP-запиту; `all:true`; HTTP transport; extract conventions через MCP; зміни `@devdigest/shared` і `client/`; e2e.

## Decisions
- D1 Новий top-level пакет `mcp/` (npm), за моделлю reviewer-core; shared + zod через tsconfig/vitest alias.
- D2 Тільки REST, без DB і DI; на старті API не викликається.
- D3 Очікування: polling `GET /pulls/:id/runs` (2 s, бюджет `DEVDIGEST_MCP_WAIT_MS`=90 000), потім `GET /pulls/:id/reviews` за `run_id`. Не SSE: RunBus in-memory, DB — source of truth (review вставляється до `done`, run-executor.ts:308/333). Бюджет < 2 хв (поріг background у Claude Code).
- D4 Таймаут → не isError, а `{status:'running', run_id, hint}`.
- D5 `get_findings(repo, pr, run_id?)`; без run_id — найновіший done-run.
- D6 Новий DB-only `GET /repos/:id/pulls/:number` (без GitHub sync); `run_agent_on_pr` при 404 один раз синкає `GET /repos/:id/pulls` і повторює.
- D7 Repo резолвиться client-side через `GET /repos` (`full_name`, case-insensitive).
- D8 `agent` = id або name; неоднозначно/немає → isError + «call list_agents». Перевірки enabled/disabled у MCP НЕМАЄ: це бізнес-правило, і сервер його зараз не застосовує для одиночного `agentId` (reviews/service.ts:46-56). `list_agents` лише показує поле `enabled` (за замовчуванням ховає вимкнених — фільтр відображення).
- D9 Concise за замовчуванням: `{severity, category, title, file, start_line, end_line}`; detailed додає `rationale, suggestion, confidence`; `min_severity` (default SUGGESTION), `limit` (20, max 100); сортування CRITICAL→SUGGESTION; `truncated` + `hint`.
- D10 Output schemas у `mcp/` з `.pick()` shared-схем; shared не змінюється.
- D11 `agent: "all"` не підтримується: один виклик = один агент.
- D12 `get_blast_radius` вже зараз має `outputSchema` = shared `BlastRadius` (brief.ts:39); homework змінює лише handler.

## Constraints
- C1 stdout = тільки JSON-RPC; логи в stderr; eslint `no-console` (allow error/warn).
- C2 Помилки виконання: `isError:true` + наступний крок.
- C3 Пласкі примітивні аргументи.
- C4 Відповіді API парсяться Zod на межі (HTTP-клієнт).
- C5 Server: onion, Drizzle лише в repository, `pnpm lint:arch` без росту baseline.
- C6 Міграції та `server/src/vendor/shared` не чіпати.
- C7 `DEVDIGEST_API_URL` (default `http://127.0.0.1:3001`), лише http/https.
- C8 Текст із repo/PR/findings — недовірені дані, не інтерполюється в instructions/descriptions.
- C9 Жодного `docker compose down -v`.

## Steps
### S1 — Каркас `mcp/` (depends: —)
package.json, package-lock, tsconfig (paths як у reviewer-core), vitest.config (alias), eslint.config, .gitignore. Deps: `@modelcontextprotocol/sdk` (версія — Q4), `zod@^3.25.76`; dev: tsx, typescript, vitest@^2, eslint, typescript-eslint, @types/node. Scripts: start, typecheck, lint, test (без `*.live.test.ts`), test:live. Node ≥22.
Також (ex-Q4): вибрати й запінити версію `@modelcontextprotocol/sdk`, сумісну з zod 3.25 (`registerTool`, `outputSchema`, `InMemoryTransport`).
Done: `npm ci && npm run typecheck && npm run lint` зелені; `npx tsx` з імпортом `@devdigest/shared` працює без `server/node_modules` (інакше fallback R1).

### S2 — Server: `GET /repos/:id/pulls/:number` (depends: Q2)
`PullStore.findByNumber` → `PrMeta`; `PullRepository.findByNumber` (workspace-scoped); `PullSyncService.getByNumber` (NotFound для repo/PR); route без GitHub і без Drizzle (на відміну від наявних хендлерів pulls/routes.ts, що вже в baseline dependency-cruiser); мапер row → PrMeta живе в repository.ts; params `IdParams.extend({number: z.coerce.number().int().positive()})`.
Tests: pulls-sync.test.ts (unit, fake store), pulls-repository.it.test.ts (знайдено / чужий workspace), routes-smoke.test.ts (невалідний number → 4xx).
Done: typecheck, lint, lint:arch зелені; baseline без змін.

### S3 — Config, logger, HTTP-клієнт (depends: S1)
`config.ts` (zod env), `log.ts`, `api/client.ts` (listRepos, getPullByNumber, syncPulls, listAgents, startReview, listRuns, listReviews, listConventions; injected fetch; timeout 10 s; safeParse shared-схемами), `api/errors.ts` (`ApiError.kind`: unreachable|not_found|rate_limited|validation|server|bad_response). Unreachable → «DevDigest API not reachable at <url>. Start it with ./scripts/dev.sh»; 403 forbidden_host → підказка про API_ALLOWED_HOSTS.
Tests: api-client.test.ts (класифікація помилок, URL, body `{agentId}`).

### S4 — Pure domain (depends: S3)
`resolve.ts` (parseRepoSlug, matchRepo, matchAgent, pickRun), `findings.ts` (toRunResult, фільтри, truncation), `wait.ts` (waitForRun з injected clock/sleep).
Tests: domain-resolve, domain-findings, domain-wait. Done: domain не імпортує SDK/api — enforced через eslint `no-restricted-imports` для `src/domain/**` (заборонено `@modelcontextprotocol/*`, `../api/*`, `../tools/*`).

### S5 — MCP server + 4 read-only tools (depends: S4)
`server.ts` (`name:'devdigest'`, instructions 3–5 рядків), `result.ts` (ok → structuredContent + text mirror; toolError), `schemas.ts`, tools:
- `list_agents({include_disabled?})` → `{agents:[{id,name,description,model,enabled}]}`
- `get_findings({repo, pr, run_id?, min_severity?, limit?, response_format?})` → RunResult `{status, run_id, repo, pr, agent, verdict, score, summary, counts, findings[], truncated, hint?}`
- `get_conventions({repo, include_unaccepted?, limit?=30})` → `{repo, conventions:[{rule, evidence_path, confidence, accepted}], total, truncated, hint?}`
- `get_blast_radius({repo, pr})`, outputSchema = `BlastRadius` (D12) → поки завжди isError «Not implemented yet» + підказка. Contract-тест: SDK не валідує outputSchema для isError-відповіді (якщо валідує — записати в INSIGHTS і обрати обхід).
- Annotations: readOnlyHint true, openWorldHint false.
Tests: tools.contract.test.ts (Client + InMemoryTransport + fake api): рівно 5 tools, annotations, outputSchema, structuredContent валідний і = text; error-кейси з наступним кроком.

### S6 — `run_agent_on_pr` (depends: S5, S2)
Input `{repo, pr, agent, min_severity?, limit?, response_format?}`. resolve repo → PR (404 → sync один раз → retry) → agent → POST review → waitForRun → reviews за run_id → RunResult. Timeout → D4. 429 → «rate limited, retry in a minute». config_error/5xx → повідомлення сервера + «check Settings». Annotations: readOnly false, destructive false, idempotent false, openWorld true.
Tests: happy path, timeout, agent not found / ambiguous, PR import fallback, failed run, 429; POST рівно один раз.

### S7 — stdio entry + реєстрація (depends: S6)
`mcp/src/index.ts`, `mcp/bin/devdigest-mcp` (sh → tsx), `/.mcp.json` (`devdigest`, stdio, `DEVDIGEST_API_URL`).
Tests: stdio.smoke.test.ts — спавн з мертвим URL: initialize + 5 tools + list_agents → isError з «./scripts/dev.sh» (заодно перевіряє чистий stdout).
Done: smoke зелений у CI без API; `claude mcp list` показує devdigest (ручна перевірка).

### S8 — Live-тест (depends: S7)
`live.live.test.ts`, `skipIf(!DEVDIGEST_API_URL_LIVE)`; run_agent_on_pr лише з `LIVE_RUN=1`.

### S9 — CI, verify-all, docs (depends: S2–S8)
`.github/workflows/mcp.yml` (копія reviewer-core.yml; paths `mcp/**`, `server/src/vendor/shared/**`), `scripts/verify-all.sh` (+mcp), `mcp/{CLAUDE,README,INSIGHTS}.md`, `mcp/specs/M4-mcp.md`; root CLAUDE.md (Map + 1 рядок Read when), README (M4 link, testing), TESTING.md, server/README.md (новий endpoint).
Done: `./scripts/verify-all.sh mcp server` зелений; ≤2 рядки про mcp у CLAUDE.md.

## API changes
- New: `GET /repos/:id/pulls/:number` → PrMeta; 404 not_found; 422 validation.
- Shared contracts: без змін. DB: без змін.

## Assumptions
- A1 Auth = LocalNoAuth, токени не потрібні.
- A2 Один run = один агент = один review з run_id.
- A3 `GET /pulls/:id/runs` — newest first (SQL не перевірено).
- A4 Claude Code запускає stdio-сервер з cwd = корінь проєкту (не перевірено).
- A5 MCP SDK приймає zod v3 shapes (не перевірено).

## Dependencies
- `@modelcontextprotocol/sdk`, zod ^3.25.76, tsx, vitest ^2, eslint stack.
- Runtime: запущений API, налаштований LLM key / feature model.

## Verification
| Package | Command |
|---|---|
| mcp | `npm run typecheck && npm run lint && npm test` |
| mcp live | `DEVDIGEST_API_URL_LIVE=http://127.0.0.1:3001 npm run test:live` |
| server | `pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server (Docker) | `TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` |
| root | `./scripts/verify-all.sh mcp server` |

## Definition of Done
- 5 tools, правильні annotations, усі 5 з outputSchema (get_blast_radius — BlastRadius, D12); structuredContent = схема = text mirror.
- `run_agent_on_pr` на dev-стеку → `{status:'done', verdict, findings[]}` або після ~90 s `{status:'running', run_id, hint}`.
- Усі очікувані помилки → isError з наступним кроком.
- Чистий stdout; `npm test` у mcp без API/Docker/server deps.
- Новий endpoint з тестами; lint:arch без росту; міграції не змінені; shared in sync.
- CI mcp.yml і verify-all зелені; docs оновлені.

## Risks
- R1 Резолв zod/shared під tsx у runtime → fallback: esbuild-бандл.
- R2 cwd для `.mcp.json` command → абсолютний шлях або `${CLAUDE_PROJECT_DIR}`.
- R3 Polling до 45 GET за виклик → перевірити глобальний rate limit.
- R4 `MCP_TOOL_TIMEOUT` < 90 s → зменшити `DEVDIGEST_MCP_WAIT_MS`.

## Resolved decisions
- 2026-12-12: сервер opt-in — root `/.mcp.json` прибрано, конфіг перенесено в `mcp/claude-mcp.json` (запуск: `claude --mcp-config mcp/claude-mcp.json`), додано `npm run inspect`. Причина: MCP не має стартувати разом з основним застосунком чи кожною сесією Claude Code.
- Q1 → (a) `get_findings(repo, pr, run_id?)`, без нових endpoint-ів; без run_id — останній done-run (D5).
- Q2 → (a) новий DB-only `GET /repos/:id/pulls/:number`; read-only tools не ходять у GitHub (D6).
- Q3 → ні, `agent: "all"` out of scope (D11).
- Q4 → технічне, вирішується в S1.
- Q5 → так, outputSchema = `BlastRadius` зараз (D12).

## Appendix A — Tool contracts (canonical for S5/S6)

Server: `name: "devdigest"`. `instructions`:
> Local DevDigest pull-request reviewer. Typical flow: list_agents → run_agent_on_pr(repo, pr, agent) → get_findings(repo, pr, run_id) if the run was still running. repo is "owner/name", pr is the PR number. get_conventions returns the repo's coding rules. Requires the DevDigest API (./scripts/dev.sh).

Shared input fields (flat primitives; `repo` format checked in the handler to return an actionable error):
```ts
const repo = z.string().min(3).describe('GitHub repository as "owner/name", e.g. "acme/api"');
const pr = z.number().int().positive().describe('Pull request number, e.g. 42');
const min_severity = Severity.default('SUGGESTION').describe('Lowest severity to include');
const limit = z.number().int().min(1).max(100).default(20).describe('Max findings to return');
const response_format = z.enum(['concise', 'detailed']).default('concise')
  .describe('concise: location + title; detailed: adds rationale, suggestion, confidence');
```

Shared output `RunResult` (run_agent_on_pr, get_findings):
```ts
const FindingBrief = Finding.pick({ severity, category, title, file, start_line, end_line })
  .extend({ rationale: z.string().optional(), suggestion: z.string().nullish(), confidence: z.number().optional() });
const RunResult = z.object({
  status: z.enum(['done', 'running']),
  run_id: z.string(), repo: z.string(), pr: z.number().int(), agent: z.string(),
  verdict: Verdict.nullable(), score: z.number().int().nullable(), summary: z.string().nullable(),
  cost_usd: z.number().nullable(),
  counts: z.object({ critical: z.number().int(), warning: z.number().int(), suggestion: z.number().int() }),
  findings: z.array(FindingBrief),   // sorted CRITICAL → SUGGESTION, then file/line
  truncated: z.boolean(),
  hint: z.string().optional(),
});
```

| Tool | title | Input | Output | Annotations |
|---|---|---|---|---|
| `list_agents` | List reviewer agents | `{ include_disabled?: boolean = false }` | `{ agents: [{ id, name, description, model, enabled }] }` | readOnly ✓, openWorld ✗ |
| `run_agent_on_pr` | Run review on a PR | `{ repo, pr, agent: string, min_severity?, limit?, response_format? }` | `RunResult` | readOnly ✗, destructive ✗, idempotent ✗, openWorld ✓ |
| `get_findings` | Get review findings | `{ repo, pr, run_id?: string, min_severity?, limit?, response_format? }` | `RunResult` | readOnly ✓, openWorld ✗ |
| `get_conventions` | Get repo conventions | `{ repo, include_unaccepted?: boolean = false, limit?: int 1–100 = 30 }` | `{ repo, conventions: [{ rule, evidence_path, confidence, accepted }], total, truncated, hint? }` | readOnly ✓, openWorld ✗ |
| `get_blast_radius` | PR blast radius (not implemented) | `{ repo, pr }` | `BlastRadius` (shared, brief.ts) | readOnly ✓, openWorld ✗ |

Descriptions (verbatim):
- list_agents: "List the reviewer agents configured in DevDigest: id, name, model, enabled. Call this first to get a valid `agent` for run_agent_on_pr. Example: {} or {\"include_disabled\": true}."
- run_agent_on_pr: "Review a pull request with one DevDigest reviewer agent and return the finished result: verdict, score and findings sorted by severity. Each call starts a NEW run (costs LLM tokens) and waits up to ~90 s; if the run is still going it returns status \"running\" with run_id, then call get_findings. Example: {\"repo\": \"acme/api\", \"pr\": 42, \"agent\": \"General Reviewer\"}."
- get_findings: "Get the verdict and findings of an existing DevDigest review run on a pull request, without starting a new run. Omit run_id for the latest finished run. Example: {\"repo\": \"acme/api\", \"pr\": 42}."
- get_conventions: "Get the coding conventions DevDigest extracted for a repository: rule, evidence file, confidence. Use before writing or reviewing code in that repo. Returns accepted conventions only unless include_unaccepted is true. Example: {\"repo\": \"acme/api\"}."
- get_blast_radius: "Not implemented yet. Will return a pull request's impact map from repo-intel: changed symbols, their callers, affected endpoints and crons. Example: {\"repo\": \"acme/api\", \"pr\": 42}."

Error texts (isError: true):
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
| blast stub | `get_blast_radius is not implemented yet. Use get_findings for review results of this PR.` |
