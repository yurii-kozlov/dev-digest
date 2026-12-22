import type { ProjectContextDetail } from '@devdigest/shared';
import { PROJECT_CONTEXT_BUDGET_TOKENS } from '../domain/constants.js';
import { docTypeOf } from '../domain/doc-type.js';
import { applyBudget, orderEffectiveDocs } from '../domain/effective-docs.js';
import { validateDocPath } from '../domain/paths.js';
import type { DocFiles, LinkStore, RepoLookup, StudioDocStore } from './ports.js';

export interface RunContextDeps {
  repos: RepoLookup;
  studio: Pick<StudioDocStore, 'getStudioDoc'>;
  links: Pick<LinkStore, 'agentLinks' | 'linksForSkills'>;
  files: Pick<DocFiles, 'readDoc'>;
  tokens: { count(text: string): number };
  isDocPath: (path: string) => boolean;
}

/** A document that reaches the prompt (shape of reviewer-core's `ProjectContextDoc`). */
export interface RunContextDoc {
  path: string;
  type: ProjectContextDetail['type'];
  content: string;
}

export interface RunProjectContext {
  /** Included documents in prompt order. */
  docs: RunContextDoc[];
  /** One entry per effective document, with its status. */
  detail: ProjectContextDetail[];
  /** Included paths in prompt order. */
  specsRead: string[];
  /** Tokens of the included documents. */
  tokens: number;
  /** One run-log line: counts plus skipped path:status, never document text. */
  logLine: string;
}

type Resolved = { path: string; content?: string; status: ProjectContextDetail['status']; tokens: number };

/** An agent whose attached documents are collected, with its enabled skills in link order. */
export interface AttachedDocsAgent {
  id: string;
  name: string;
  skills: readonly { id: string; name: string }[];
}

/** A document attached to some agent; `content` is empty unless `status` is `included`. */
export interface AttachedDoc {
  path: string;
  status: ProjectContextDetail['status'];
  content: string;
  tokens: number;
}

/**
 * Resolve the effective project docs of one run (SPEC-01 AC-11..AC-15): the
 * default-branch working copy with the studio overlay on top, never the PR head.
 * Read failures become a per-doc status; they never throw.
 */
export class RunContextService {
  constructor(private deps: RunContextDeps) {}

  async resolve(
    workspaceId: string,
    repoId: string,
    agentId: string,
    skills: readonly { id: string; name: string }[],
  ): Promise<RunProjectContext> {
    const { links } = this.deps;
    const [agentPaths, bySkill] = await Promise.all([
      links.agentLinks(workspaceId, agentId),
      skills.length > 0 ? links.linksForSkills(workspaceId, skills.map((s) => s.id)) : Promise.resolve(new Map<string, string[]>()),
    ]);
    const effective = orderEffectiveDocs(
      agentPaths,
      skills.map((s) => ({ name: s.name, paths: bySkill.get(s.id) ?? [] })),
    );
    if (effective.length === 0) return { docs: [], detail: [], specsRead: [], tokens: 0, logLine: '' };

    const repo = await this.deps.repos.findRepo(workspaceId, repoId).catch(() => undefined);
    const root = repo?.clonePath ?? null;
    const resolved = await Promise.all(effective.map((d) => this.read(workspaceId, repoId, root, d.path)));

    const budgeted = applyBudget(resolved, PROJECT_CONTEXT_BUDGET_TOKENS);
    const docs: RunContextDoc[] = [];
    const detail: ProjectContextDetail[] = [];
    let total = 0;
    budgeted.forEach(({ item, included }, i) => {
      const meta = effective[i]!;
      const status = item.status === 'included' && !included ? 'over_budget' : item.status;
      const ok = status === 'included';
      if (ok) {
        docs.push({ path: item.path, type: docTypeOf(item.path), content: item.content ?? '' });
        total += item.tokens;
      }
      detail.push({
        path: item.path,
        type: docTypeOf(item.path),
        origin: meta.origin,
        skill_name: meta.skillName,
        tokens: ok ? item.tokens : 0,
        status,
      });
    });

    const skipped = detail.filter((d) => d.status !== 'included').map((d) => `${d.path}:${d.status}`);
    const logLine =
      `project context: ${docs.length} doc(s) included, ${total} token(s)` +
      (skipped.length > 0 ? `; skipped ${skipped.join(', ')}` : '');
    return { docs, detail, specsRead: docs.map((d) => d.path), tokens: total, logLine };
  }

  /**
   * The documents attached to any of `agents`, each path once: agents by name,
   * then each agent's effective order. No budget is applied.
   */
  async resolveAttached(
    workspaceId: string,
    repoId: string,
    agents: readonly AttachedDocsAgent[],
  ): Promise<AttachedDoc[]> {
    const { links } = this.deps;
    const ordered = [...agents].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const skillIds = [...new Set(ordered.flatMap((a) => a.skills.map((s) => s.id)))];
    const [agentPaths, bySkill] = await Promise.all([
      Promise.all(ordered.map((a) => links.agentLinks(workspaceId, a.id))),
      skillIds.length > 0 ? links.linksForSkills(workspaceId, skillIds) : Promise.resolve(new Map<string, string[]>()),
    ]);
    const paths = new Set(
      ordered.flatMap((agent, i) =>
        orderEffectiveDocs(
          agentPaths[i]!,
          agent.skills.map((s) => ({ name: s.name, paths: bySkill.get(s.id) ?? [] })),
        ).map((d) => d.path),
      ),
    );
    if (paths.size === 0) return [];

    const repo = await this.deps.repos.findRepo(workspaceId, repoId).catch(() => undefined);
    const root = repo?.clonePath ?? null;
    const resolved = await Promise.all([...paths].map((path) => this.read(workspaceId, repoId, root, path)));
    return resolved.map(({ path, status, content, tokens }) => ({ path, status, content: content ?? '', tokens }));
  }

  private async read(workspaceId: string, repoId: string, root: string | null, path: string): Promise<Resolved> {
    const fail = (status: Resolved['status']): Resolved => ({ path, status, tokens: 0 });
    if (!validateDocPath(path, this.deps.isDocPath).ok) return fail('invalid_path');
    try {
      const studio = await this.deps.studio.getStudioDoc(workspaceId, repoId, path);
      if (studio) return { path, content: studio.content, status: 'included', tokens: this.deps.tokens.count(studio.content) };
      if (!root) return fail('missing');
      const res = await this.deps.files.readDoc(root, path);
      if (res.status !== 'ok') return fail(res.status);
      return { path, content: res.text, status: 'included', tokens: this.deps.tokens.count(res.text) };
    } catch {
      return fail('unreadable');
    }
  }
}
