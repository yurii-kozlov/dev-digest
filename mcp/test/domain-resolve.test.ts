import { describe, expect, it } from 'vitest';
import { UserError } from '../src/domain/errors.js';
import { matchAgent, matchRepo, parseRepoSlug, pickRun } from '../src/domain/resolve.js';
import { agent, repo, run } from './fixtures.js';

function message(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(UserError);
    return (e as Error).message;
  }
  throw new Error('expected throw');
}

describe('parseRepoSlug', () => {
  it('splits owner/name and trims', () => {
    expect(parseRepoSlug(' acme/api ')).toEqual({ owner: 'acme', name: 'api' });
  });
  it.each(['acme', 'acme/', '/api', 'a/b/c', 'ac me/api', ''])('rejects %j', (s) => {
    expect(parseRepoSlug(s)).toBeNull();
  });
});

describe('matchRepo', () => {
  const repos = [repo(), repo({ id: 'repo-2', full_name: 'Acme/Web', owner: 'Acme', name: 'Web' })];

  it('matches full_name case-insensitively', () => {
    expect(matchRepo(repos, 'ACME/WEB').id).toBe('repo-2');
  });
  it('rejects a malformed slug with the format hint', () => {
    expect(message(() => matchRepo(repos, 'nope'))).toBe('repo must be "owner/name", e.g. "acme/api"; got "nope".');
  });
  it('lists known repos when unknown', () => {
    expect(message(() => matchRepo(repos, 'x/y'))).toBe(
      'Repository "x/y" is not in DevDigest. Known: acme/api, Acme/Web. Add it in Studio (Repos), then retry.',
    );
  });
  it('says "none" when there are no repos', () => {
    expect(message(() => matchRepo([], 'x/y'))).toContain('Known: none.');
  });
});

describe('matchAgent', () => {
  const agents = [
    agent({ id: 'a1', name: 'General' }),
    agent({ id: 'a2', name: 'Security' }),
    agent({ id: 'a3', name: 'security' }),
  ];

  it('prefers an exact id', () => {
    expect(matchAgent(agents, 'a2').name).toBe('Security');
  });
  it('matches a unique name case-insensitively', () => {
    expect(matchAgent(agents, 'general').id).toBe('a1');
  });
  it('is ambiguous when several names match', () => {
    expect(message(() => matchAgent(agents, 'SECURITY'))).toBe(
      'Agent "SECURITY" matches several agents: a2: Security, a3: security. Pass the id.',
    );
  });
  it('lists available names when not found', () => {
    expect(message(() => matchAgent(agents, 'zzz'))).toBe(
      'Agent "zzz" not found. Call list_agents and pass an id or exact name. Available: General, Security, security.',
    );
  });
  it('does not reject a disabled agent (plan D8)', () => {
    expect(matchAgent([agent({ id: 'd', name: 'Off', enabled: false })], 'Off').id).toBe('d');
  });
});

describe('pickRun', () => {
  const pr = { number: 42 };

  it('returns the requested run whatever its status', () => {
    const runs = [run({ run_id: 'r1', status: 'running' }), run({ run_id: 'r2' })];
    expect(pickRun(runs, pr, 'acme/api', 'r1').run_id).toBe('r1');
  });
  it('errors when run_id belongs to another PR', () => {
    expect(message(() => pickRun([run()], pr, 'acme/api', 'other'))).toBe(
      'Run other does not belong to acme/api#42. Omit run_id to get the latest finished run.',
    );
  });
  it('picks the newest finished run by ran_at, skipping unfinished ones', () => {
    const runs = [
      run({ run_id: 'running', status: 'running', ran_at: '2026-03-01T00:00:00Z' }),
      run({ run_id: 'old', ran_at: '2026-01-01T00:00:00Z' }),
      run({ run_id: 'new', ran_at: '2026-02-01T00:00:00Z' }),
      run({ run_id: 'failed', status: 'failed', ran_at: '2026-04-01T00:00:00Z' }),
    ];
    expect(pickRun(runs, pr, 'acme/api').run_id).toBe('new');
  });
  it('keeps API order (newest first) when ran_at is missing', () => {
    const runs = [run({ run_id: 'first', ran_at: null }), run({ run_id: 'second', ran_at: null })];
    expect(pickRun(runs, pr, 'acme/api').run_id).toBe('first');
  });
  it('errors when nothing finished', () => {
    expect(message(() => pickRun([run({ status: 'running' })], pr, 'acme/api'))).toBe(
      'No finished review for acme/api#42. Call run_agent_on_pr to start one.',
    );
  });
});
