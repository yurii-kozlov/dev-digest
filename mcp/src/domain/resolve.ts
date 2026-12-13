import type { Agent, PrMeta, Repo, RunSummary } from '@devdigest/shared';
import { UserError } from './errors.js';

const SLUG = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

/** "owner/name" -> parts, or null when the format is wrong. */
export function parseRepoSlug(input: string): { owner: string; name: string } | null {
  const m = SLUG.exec(input.trim());
  return m ? { owner: m[1]!, name: m[2]! } : null;
}

/** Resolve "owner/name" against the known repos (case-insensitive on full_name). */
export function matchRepo(repos: readonly Repo[], input: string): Repo {
  const slug = parseRepoSlug(input);
  if (!slug) throw new UserError(`repo must be "owner/name", e.g. "acme/api"; got "${input}".`);
  const wanted = `${slug.owner}/${slug.name}`.toLowerCase();
  const found = repos.find((r) => r.full_name.toLowerCase() === wanted);
  if (!found) {
    const known = repos.map((r) => r.full_name).join(', ') || 'none';
    throw new UserError(
      `Repository "${input}" is not in DevDigest. Known: ${known}. Add it in Studio (Repos), then retry.`,
    );
  }
  return found;
}

/** Resolve an agent by exact id, then by exact name (case-insensitive). */
export function matchAgent(agents: readonly Agent[], input: string): Agent {
  const wanted = input.trim();
  const byId = agents.find((a) => a.id === wanted);
  if (byId) return byId;
  const byName = agents.filter((a) => a.name.toLowerCase() === wanted.toLowerCase());
  if (byName.length === 1) return byName[0]!;
  if (byName.length > 1) {
    const list = byName.map((a) => `${a.id}: ${a.name}`).join(', ');
    throw new UserError(`Agent "${input}" matches several agents: ${list}. Pass the id.`);
  }
  const names = agents.map((a) => a.name).join(', ') || 'none';
  throw new UserError(
    `Agent "${input}" not found. Call list_agents and pass an id or exact name. Available: ${names}.`,
  );
}

/** Newest first by ran_at when both are known; otherwise keeps the API order (newest first). */
function newestFirst(runs: readonly RunSummary[]): RunSummary[] {
  return runs
    .map((run, i) => ({ run, i }))
    .sort((a, b) => {
      const ta = a.run.ran_at ? Date.parse(a.run.ran_at) : NaN;
      const tb = b.run.ran_at ? Date.parse(b.run.ran_at) : NaN;
      if (Number.isNaN(ta) || Number.isNaN(tb) || ta === tb) return a.i - b.i;
      return tb - ta;
    })
    .map((x) => x.run);
}

/** Pick the run get_findings should report: the given run_id, else the latest finished run. */
export function pickRun(
  runs: readonly RunSummary[],
  pr: Pick<PrMeta, 'number'>,
  repoName: string,
  runId?: string,
): RunSummary {
  const label = `${repoName}#${pr.number}`;
  if (runId) {
    const run = runs.find((r) => r.run_id === runId);
    if (!run) {
      throw new UserError(
        `Run ${runId} does not belong to ${label}. Omit run_id to get the latest finished run.`,
      );
    }
    return run;
  }
  const latest = newestFirst(runs).find((r) => r.status === 'done');
  if (!latest) {
    throw new UserError(`No finished review for ${label}. Call run_agent_on_pr to start one.`);
  }
  return latest;
}
