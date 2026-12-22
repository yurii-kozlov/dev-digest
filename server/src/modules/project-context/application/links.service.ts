import type { ContextDocLink } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import { docTypeOf } from '../domain/doc-type.js';
import { InvalidDocPathError } from '../domain/errors.js';
import { validateDocPath } from '../domain/paths.js';
import type { AgentOwnership, LinkStore, SkillOwnership } from './ports.js';

export interface LinksDeps {
  links: LinkStore;
  agents: AgentOwnership;
  skills: SkillOwnership;
  isDocPath: (path: string) => boolean;
}

/** Attach ordered doc paths to agents and skills (SPEC-01). */
export class LinksService {
  constructor(private deps: LinksDeps) {}

  async agentDocs(workspaceId: string, agentId: string): Promise<ContextDocLink[]> {
    await this.requireAgent(workspaceId, agentId);
    return this.toLinks(await this.deps.links.agentLinks(workspaceId, agentId));
  }

  async setAgentDocs(workspaceId: string, agentId: string, paths: string[]): Promise<ContextDocLink[]> {
    await this.requireAgent(workspaceId, agentId);
    this.requireValidPaths(paths);
    await this.deps.links.replaceAgentLinks(workspaceId, agentId, paths);
    return this.toLinks(paths);
  }

  async skillDocs(workspaceId: string, skillId: string): Promise<ContextDocLink[]> {
    await this.requireSkill(workspaceId, skillId);
    return this.toLinks(await this.deps.links.skillLinks(workspaceId, skillId));
  }

  async setSkillDocs(workspaceId: string, skillId: string, paths: string[]): Promise<ContextDocLink[]> {
    await this.requireSkill(workspaceId, skillId);
    this.requireValidPaths(paths);
    await this.deps.links.replaceSkillLinks(workspaceId, skillId, paths);
    return this.toLinks(paths);
  }

  private async requireAgent(workspaceId: string, id: string): Promise<void> {
    if (!(await this.deps.agents.getById(workspaceId, id))) throw new NotFoundError('Agent not found');
  }

  private async requireSkill(workspaceId: string, id: string): Promise<void> {
    if (!(await this.deps.skills.getById(workspaceId, id))) throw new NotFoundError('Skill not found');
  }

  /** Every path is checked before anything is stored. */
  private requireValidPaths(paths: string[]): void {
    for (const p of paths) {
      const check = validateDocPath(p, this.deps.isDocPath);
      if (!check.ok) throw new InvalidDocPathError(check.reason, { path: p });
    }
  }

  private toLinks(paths: string[]): ContextDocLink[] {
    return paths.map((path, order) => ({ path, order, type: docTypeOf(path) }));
  }
}
