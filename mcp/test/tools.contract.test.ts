import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { z } from 'zod';
import type { Api } from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import { silentLogger } from '../src/log.js';
import { createServer } from '../src/server.js';
import { AgentsResult, BlastRadiusResult, ConventionsResult, RunResult } from '../src/tools/schemas.js';
import { agent, blast, convention, finding, pr, repo, review, run } from './fixtures.js';

type FakeApi = { [K in keyof Api]: Api[K] extends (...a: never[]) => unknown ? ReturnType<typeof vi.fn<Api[K]>> : Api[K] };

function fakeApi(): FakeApi {
  return {
    baseUrl: 'http://api.test',
    listRepos: vi.fn<Api['listRepos']>(async () => [repo()]),
    getPullByNumber: vi.fn<Api['getPullByNumber']>(async () => pr()),
    syncPulls: vi.fn<Api['syncPulls']>(async () => [pr()]),
    listAgents: vi.fn<Api['listAgents']>(async () => [agent()]),
    startReview: vi.fn<Api['startReview']>(async () => ({
      pr_id: 'pr-1',
      runs: [{ run_id: 'run-1', agent_id: 'agent-1', agent_name: 'General' }],
      reviews: [],
    })),
    listRuns: vi.fn<Api['listRuns']>(async () => [run()]),
    listReviews: vi.fn<Api['listReviews']>(async () => [review()]),
    listConventions: vi.fn<Api['listConventions']>(async () => [convention()]),
    getBlastRadius: vi.fn<Api['getBlastRadius']>(async () => ({
      changed_symbols: [],
      downstream: [],
      summary: '0 changed symbols · 0 callers · 0 endpoints · 0 crons',
      degraded: false,
    })),
  };
}

let api: FakeApi;
let client: Client;
let clock: { t: number };
let sleep: ReturnType<typeof vi.fn<(ms: number) => Promise<void>>>;

beforeEach(async () => {
  api = fakeApi();
  clock = { t: 0 };
  sleep = vi.fn(async (ms: number) => {
    clock.t += ms;
  });
  const server = createServer({
    api,
    config: { apiUrl: 'http://api.test', waitMs: 10_000 },
    log: silentLogger,
    now: () => clock.t,
    sleep,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  await client.listTools(); // lets the client cache output validators
});

afterEach(async () => {
  await client.close();
});

type CallResult = Awaited<ReturnType<Client['callTool']>>;

async function call(name: string, args: Record<string, unknown>): Promise<CallResult> {
  return client.callTool({ name, arguments: args });
}

function text(r: CallResult): string {
  const block = (r.content as { type: string; text: string }[])[0]!;
  expect(block.type).toBe('text');
  return block.text;
}

function expectOk<S extends z.ZodTypeAny>(r: CallResult, schema: S): z.infer<S> {
  expect(r.isError).toBeFalsy();
  const parsed = schema.parse(r.structuredContent);
  expect(JSON.parse(text(r))).toEqual(r.structuredContent);
  return parsed;
}

function expectErr(r: CallResult, msg: string | RegExp) {
  expect(r.isError).toBe(true);
  if (typeof msg === 'string') expect(text(r)).toBe(msg);
  else expect(text(r)).toMatch(msg);
}

describe('tool catalogue', () => {
  it('exposes exactly the 5 tools with titles, annotations and output schemas from Appendix A', async () => {
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(Object.keys(byName).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'],
    );
    expect(byName.list_agents!.title).toBe('List reviewer agents');
    expect(byName.run_agent_on_pr!.title).toBe('Run review on a PR');
    expect(byName.get_findings!.title).toBe('Get review findings');
    expect(byName.get_conventions!.title).toBe('Get repo conventions');
    expect(byName.get_blast_radius!.title).toBe('PR blast radius');

    const readOnly = { readOnlyHint: true, openWorldHint: false };
    expect(byName.list_agents!.annotations).toEqual(readOnly);
    expect(byName.get_findings!.annotations).toEqual(readOnly);
    expect(byName.get_conventions!.annotations).toEqual(readOnly);
    expect(byName.get_blast_radius!.annotations).toEqual(readOnly);
    expect(byName.run_agent_on_pr!.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
    for (const t of tools) expect(t.outputSchema, t.name).toBeDefined();
  });

  it('uses no array `type` in any input or output schema (portable to single-type clients)', async () => {
    const { tools } = await client.listTools();
    const arrayTypes: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray((node as { type?: unknown }).type)) arrayTypes.push(path);
      for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`);
    };
    for (const t of tools) {
      walk(t.inputSchema, `${t.name}.inputSchema`);
      walk(t.outputSchema, `${t.name}.outputSchema`);
    }
    expect(arrayTypes).toEqual([]);
  });

  it('declares the server name and instructions', () => {
    expect(client.getServerVersion()?.name).toBe('devdigest');
    expect(client.getInstructions()).toContain('list_agents → run_agent_on_pr(repo, pr, agent)');
    expect(client.getInstructions()).toContain('./scripts/dev.sh');
  });
});

describe('list_agents', () => {
  it('hides disabled agents by default and never leaks the system prompt', async () => {
    api.listAgents.mockResolvedValue([agent(), agent({ id: 'off', name: 'Off', enabled: false })]);
    const r = await call('list_agents', {});
    const out = expectOk(r, AgentsResult);
    expect(out.agents.map((a) => a.id)).toEqual(['agent-1']);
    expect(text(r)).not.toContain('secret prompt');
  });

  it('includes disabled agents on request', async () => {
    api.listAgents.mockResolvedValue([agent(), agent({ id: 'off', name: 'Off', enabled: false })]);
    const out = expectOk(await call('list_agents', { include_disabled: true }), AgentsResult);
    expect(out.agents.map((a) => a.enabled)).toEqual([true, false]);
  });

  it('reports an unreachable API with the dev.sh next step', async () => {
    api.listAgents.mockRejectedValue(
      new ApiError('unreachable', 'DevDigest API is not reachable at http://api.test. Start it with ./scripts/dev.sh, then retry.'),
    );
    expectErr(
      await call('list_agents', {}),
      'DevDigest API is not reachable at http://api.test. Start it with ./scripts/dev.sh, then retry.',
    );
  });
});

describe('get_findings', () => {
  beforeEach(() => {
    api.listReviews.mockResolvedValue([
      review({
        findings: [
          finding({ id: 's', severity: 'SUGGESTION', title: 'sug' }),
          finding({ id: 'c', severity: 'CRITICAL', title: 'crit' }),
        ],
      }),
    ]);
  });

  it('returns the latest finished run, sorted, with structuredContent mirrored in text', async () => {
    const out = expectOk(await call('get_findings', { repo: 'ACME/api', pr: 42 }), RunResult);
    expect(out).toMatchObject({ status: 'done', run_id: 'run-1', repo: 'acme/api', pr: 42, agent: 'General' });
    expect(out.findings.map((f) => f.title)).toEqual(['crit', 'sug']);
    expect(out.counts).toEqual({ critical: 1, warning: 0, suggestion: 1 });
    expect(api.startReview).not.toHaveBeenCalled();
    expect(api.syncPulls).not.toHaveBeenCalled();
  });

  it('honours min_severity, limit and response_format', async () => {
    const out = expectOk(
      await call('get_findings', { repo: 'acme/api', pr: 42, min_severity: 'CRITICAL', response_format: 'detailed' }),
      RunResult,
    );
    expect(out.findings).toHaveLength(1);
    expect(out.findings[0]).toHaveProperty('rationale');
    const limited = expectOk(await call('get_findings', { repo: 'acme/api', pr: 42, limit: 1 }), RunResult);
    expect(limited.truncated).toBe(true);
    expect(limited.hint).toContain('Showing 1 of 2');
  });

  it('returns status running (not an error) when asked for a run that is still going', async () => {
    api.listRuns.mockResolvedValue([run({ status: 'running' })]);
    const out = expectOk(await call('get_findings', { repo: 'acme/api', pr: 42, run_id: 'run-1' }), RunResult);
    expect(out.status).toBe('running');
    expect(out.hint).toContain('get_findings');
  });

  it('errors on malformed repo', async () => {
    expectErr(await call('get_findings', { repo: 'nope', pr: 1 }), 'repo must be "owner/name", e.g. "acme/api"; got "nope".');
  });

  it('errors on unknown repo listing the known ones', async () => {
    expectErr(
      await call('get_findings', { repo: 'x/y', pr: 1 }),
      'Repository "x/y" is not in DevDigest. Known: acme/api. Add it in Studio (Repos), then retry.',
    );
  });

  it('errors on unknown PR and does NOT sync from GitHub', async () => {
    api.getPullByNumber.mockRejectedValue(new ApiError('not_found', 'nf', 404));
    expectErr(
      await call('get_findings', { repo: 'acme/api', pr: 9 }),
      'PR #9 not found in acme/api (only open and recently closed PRs are imported). Check the number.',
    );
    expect(api.syncPulls).not.toHaveBeenCalled();
  });

  it('errors when there is no finished run', async () => {
    api.listRuns.mockResolvedValue([]);
    expectErr(
      await call('get_findings', { repo: 'acme/api', pr: 42 }),
      'No finished review for acme/api#42. Call run_agent_on_pr to start one.',
    );
  });

  it('errors when run_id is not one of the PR runs', async () => {
    expectErr(
      await call('get_findings', { repo: 'acme/api', pr: 42, run_id: 'zzz' }),
      'Run zzz does not belong to acme/api#42. Omit run_id to get the latest finished run.',
    );
  });
});

describe('get_conventions', () => {
  it('returns accepted conventions only by default, highest confidence first', async () => {
    api.listConventions.mockResolvedValue([
      convention({ id: '1', rule: 'low', confidence: 0.2 }),
      convention({ id: '2', rule: 'high', confidence: 0.9 }),
      convention({ id: '3', rule: 'proposed', accepted: false }),
    ]);
    const r = await call('get_conventions', { repo: 'acme/api' });
    const out = expectOk(r, ConventionsResult);
    expect(out.conventions.map((c) => c.rule)).toEqual(['high', 'low']);
    expect(text(r)).not.toContain('evidence_snippet');
    expect(out).toMatchObject({ repo: 'acme/api', total: 2, truncated: false });
    expect(out.hint).toBeUndefined();
  });

  it('includes unaccepted ones on request', async () => {
    api.listConventions.mockResolvedValue([convention(), convention({ id: '3', accepted: false })]);
    const out = expectOk(await call('get_conventions', { repo: 'acme/api', include_unaccepted: true }), ConventionsResult);
    expect(out.total).toBe(2);
  });

  it('truncates by limit with a hint', async () => {
    api.listConventions.mockResolvedValue([1, 2, 3].map((i) => convention({ id: String(i), rule: `r${i}` })));
    const out = expectOk(await call('get_conventions', { repo: 'acme/api', limit: 2 }), ConventionsResult);
    expect(out.conventions).toHaveLength(2);
    expect(out).toMatchObject({ total: 3, truncated: true });
    expect(out.hint).toContain('Showing 2 of 3');
  });

  it('gives the extract hint (not an error) when there are no conventions at all', async () => {
    api.listConventions.mockResolvedValue([]);
    const out = expectOk(await call('get_conventions', { repo: 'acme/api' }), ConventionsResult);
    expect(out.conventions).toEqual([]);
    expect(out.hint).toBe('No conventions yet. Extract them in Studio (repo → Conventions).');
  });

  it('points at include_unaccepted when only unaccepted ones exist', async () => {
    api.listConventions.mockResolvedValue([convention({ accepted: false })]);
    const out = expectOk(await call('get_conventions', { repo: 'acme/api' }), ConventionsResult);
    expect(out.hint).toContain('include_unaccepted');
  });

  it('errors on an unknown repo', async () => {
    expectErr(await call('get_conventions', { repo: 'x/y' }), /^Repository "x\/y" is not in DevDigest\./);
  });
});

describe('get_blast_radius', () => {
  it('returns the API payload unchanged plus the resolved repo and PR number', async () => {
    const payload = blast();
    api.getBlastRadius.mockResolvedValue(payload);
    const out = expectOk(await call('get_blast_radius', { repo: 'acme/api', pr: 42 }), BlastRadiusResult);
    expect(out).toEqual({ ...payload, repo: 'acme/api', pr: 42 });
    expect(api.getBlastRadius).toHaveBeenCalledTimes(1);
    expect(api.getBlastRadius).toHaveBeenCalledWith('pr-1');
  });

  it('passes a degraded payload with its reason through', async () => {
    api.getBlastRadius.mockResolvedValue(blast({ degraded: true, reason: 'index_partial' }));
    const out = expectOk(await call('get_blast_radius', { repo: 'acme/api', pr: 42 }), BlastRadiusResult);
    expect(out).toMatchObject({ degraded: true, reason: 'index_partial' });
  });

  it('errors with the PR-not-found text and never syncs PRs when the PR is unknown', async () => {
    api.getPullByNumber.mockRejectedValue(new ApiError('not_found', 'nf', 404));
    expectErr(
      await call('get_blast_radius', { repo: 'acme/api', pr: 9 }),
      'PR #9 not found in acme/api (only open and recently closed PRs are imported). Check the number.',
    );
    expect(api.syncPulls).not.toHaveBeenCalled();
    expect(api.getBlastRadius).not.toHaveBeenCalled();
  });

  it('errors on an unknown repo without asking for the blast radius', async () => {
    expectErr(await call('get_blast_radius', { repo: 'x/y', pr: 42 }), /^Repository "x\/y" is not in DevDigest\./);
    expect(api.getBlastRadius).not.toHaveBeenCalled();
  });

  it('turns an API 404 into an error result instead of throwing', async () => {
    api.getBlastRadius.mockRejectedValue(new ApiError('not_found', 'Pull request not found', 404));
    expectErr(await call('get_blast_radius', { repo: 'acme/api', pr: 42 }), 'Pull request not found');
  });
});

describe('run_agent_on_pr', () => {
  const args = { repo: 'acme/api', pr: 42, agent: 'General' };

  it('starts one run, polls until done and returns the sorted result', async () => {
    const states = [run({ status: 'running' }), run({ status: 'running' }), run({ status: 'done' })];
    api.listRuns.mockImplementation(async () => [states.length > 1 ? states.shift()! : states[0]!]);
    api.listReviews.mockResolvedValue([
      review({ findings: [finding({ severity: 'SUGGESTION', title: 'sug' }), finding({ severity: 'CRITICAL', title: 'crit' })] }),
    ]);
    const out = expectOk(await call('run_agent_on_pr', args), RunResult);
    expect(out).toMatchObject({ status: 'done', verdict: 'request_changes', score: 55, run_id: 'run-1', agent: 'General' });
    expect(out.findings.map((f) => f.title)).toEqual(['crit', 'sug']);
    expect(api.startReview).toHaveBeenCalledTimes(1);
    expect(api.startReview).toHaveBeenCalledWith('pr-1', 'agent-1');
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('on timeout returns status running with run_id and hint, NOT isError', async () => {
    api.listRuns.mockResolvedValue([run({ status: 'running' })]);
    const out = expectOk(await call('run_agent_on_pr', args), RunResult);
    expect(out.status).toBe('running');
    expect(out.run_id).toBe('run-1');
    expect(out.hint).toContain('get_findings');
    expect(out.findings).toEqual([]);
    expect(api.startReview).toHaveBeenCalledTimes(1);
    expect(clock.t).toBeLessThanOrEqual(10_000);
    expect(api.listReviews).not.toHaveBeenCalled();
  });

  it('resolves the agent by id as well as by name, and does not block a disabled agent (D8)', async () => {
    api.listAgents.mockResolvedValue([agent({ id: 'off-1', name: 'Off', enabled: false })]);
    const out = expectOk(await call('run_agent_on_pr', { ...args, agent: 'off-1' }), RunResult);
    expect(out.status).toBe('done');
    expect(api.startReview).toHaveBeenCalledWith('pr-1', 'off-1');
  });

  it('errors when the agent is not found, without starting a run', async () => {
    expectErr(
      await call('run_agent_on_pr', { ...args, agent: 'Nope' }),
      'Agent "Nope" not found. Call list_agents and pass an id or exact name. Available: General.',
    );
    expect(api.startReview).not.toHaveBeenCalled();
  });

  it('errors when the agent name is ambiguous, without starting a run', async () => {
    api.listAgents.mockResolvedValue([agent({ id: 'a', name: 'Dup' }), agent({ id: 'b', name: 'dup' })]);
    expectErr(
      await call('run_agent_on_pr', { ...args, agent: 'dup' }),
      'Agent "dup" matches several agents: a: Dup, b: dup. Pass the id.',
    );
    expect(api.startReview).not.toHaveBeenCalled();
  });

  it('syncs from GitHub once and retries when the PR is not imported yet', async () => {
    api.getPullByNumber.mockRejectedValue(new ApiError('not_found', 'nf', 404));
    api.syncPulls.mockResolvedValue([pr({ id: 'pr-sync', number: 42 })]);
    const out = expectOk(await call('run_agent_on_pr', args), RunResult);
    expect(out.status).toBe('done');
    expect(api.syncPulls).toHaveBeenCalledTimes(1);
    expect(api.startReview).toHaveBeenCalledWith('pr-sync', 'agent-1');
  });

  it('errors when the PR is still unknown after the sync, and starts nothing', async () => {
    api.getPullByNumber.mockRejectedValue(new ApiError('not_found', 'nf', 404));
    api.syncPulls.mockResolvedValue([pr({ number: 1 })]);
    expectErr(
      await call('run_agent_on_pr', args),
      'PR #42 not found in acme/api (only open and recently closed PRs are imported). Check the number.',
    );
    expect(api.syncPulls).toHaveBeenCalledTimes(1);
    expect(api.startReview).not.toHaveBeenCalled();
  });

  it('errors on malformed and unknown repo', async () => {
    expectErr(await call('run_agent_on_pr', { ...args, repo: 'nope' }), 'repo must be "owner/name", e.g. "acme/api"; got "nope".');
    expectErr(await call('run_agent_on_pr', { ...args, repo: 'x/y' }), /not in DevDigest\. Known: acme\/api\./);
    expect(api.startReview).not.toHaveBeenCalled();
  });

  it.each(['failed', 'cancelled'] as const)('turns a %s run into an isError with the server error', async (status) => {
    api.listRuns.mockResolvedValue([run({ status, error: 'invalid api key' })]);
    expectErr(
      await call('run_agent_on_pr', args),
      `Run run-1 ${status}: invalid api key. Fix the cause (e.g. API key / model in Settings) and call run_agent_on_pr again.`,
    );
    expect(api.startReview).toHaveBeenCalledTimes(1);
  });

  it('maps a 429 to the rate-limit message and does not retry', async () => {
    api.startReview.mockRejectedValue(new ApiError('rate_limited', 'slow down', 429));
    expectErr(
      await call('run_agent_on_pr', args),
      'Review rate limit reached (10 per minute). Wait a minute before calling run_agent_on_pr again; do not retry immediately.',
    );
    expect(api.startReview).toHaveBeenCalledTimes(1);
  });

  it('maps config_error and 5xx to the server message plus a Settings next step', async () => {
    api.startReview.mockRejectedValue(new ApiError('server', 'No API key configured.', 500, 'config_error'));
    expectErr(await call('run_agent_on_pr', args), 'No API key configured. Check Settings (API key, feature model) in Studio.');
    api.startReview.mockRejectedValue(new ApiError('validation', 'Model missing', 422, 'config_error'));
    expectErr(await call('run_agent_on_pr', args), 'Model missing. Check Settings (API key, feature model) in Studio.');
  });

  it('reports an unreachable API', async () => {
    api.listRepos.mockRejectedValue(new ApiError('unreachable', 'DevDigest API is not reachable at http://api.test. Start it with ./scripts/dev.sh, then retry.'));
    expectErr(await call('run_agent_on_pr', args), /\.\/scripts\/dev\.sh/);
    expect(api.startReview).not.toHaveBeenCalled();
  });

  it('rejects invalid arguments at the protocol layer without touching the API', async () => {
    const r = await client.callTool({ name: 'run_agent_on_pr', arguments: { repo: 'acme/api', pr: -1, agent: 'General' } }).catch((e: unknown) => e);
    const failed = r instanceof Error || (r as CallResult).isError === true;
    expect(failed).toBe(true);
    expect(api.listRepos).not.toHaveBeenCalled();
    expect(api.startReview).not.toHaveBeenCalled();
  });
});
