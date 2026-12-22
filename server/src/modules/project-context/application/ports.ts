import type { ProjectContextIndexStatus } from '@devdigest/shared';

/**
 * Ports of the project-context use cases. The repository (infrastructure) and
 * the doc-file adapter satisfy them structurally; the facade (index.ts) wires them.
 */

/** The slice of a repo the module needs. `clonePath` null = not cloned yet. */
export interface RepoInfo {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  clonePath: string | null;
}

export interface RepoLookup {
  /** Workspace-scoped; undefined for an unknown repo or another workspace's repo. */
  findRepo(workspaceId: string, repoId: string): Promise<RepoInfo | undefined>;
}

// ---------- Doc files (declared here so the module never imports an adapter) ----------

export type DocReadStatus = 'missing' | 'too_large' | 'unreadable' | 'invalid_path';

export type DocReadResult =
  | { status: 'ok'; text: string; bytes: number; sha256: string }
  | { status: DocReadStatus; /** Real size on disk when known (too_large); content was not read. */ bytes?: number };

/** `complete: false` when some entries could not be listed: an absent path may still exist. */
export interface DocListing {
  files: string[];
  complete: boolean;
}

export interface DocFiles {
  /**
   * Every repo-relative file under `root` (".git/" and "node_modules/" never listed).
   * Rejects when the listing failed with no output at all.
   */
  listFiles(root: string): Promise<DocListing>;
  readDoc(root: string, rel: string): Promise<DocReadResult>;
  /**
   * Which of `literals` occur in files under `root` outside `excludeGlobs`.
   * Null when the search cannot be performed; a failed search may also reject.
   */
  findLiterals(root: string, literals: string[], excludeGlobs: string[]): Promise<Set<string> | null>;
  /** HEAD sha of the working copy of `repo`. */
  headSha(repo: { owner: string; name: string }): Promise<string>;
}

// ---------- Studio overlay (D1) ----------

export interface StudioDoc {
  path: string;
  content: string;
  /** sha256 of `content`. */
  version: string;
  /** sha256 of the repo file at save time; null when there was none. */
  repoHash: string | null;
}

export interface StudioDocStore {
  listStudioDocs(workspaceId: string, repoId: string): Promise<StudioDoc[]>;
  getStudioDoc(workspaceId: string, repoId: string, path: string): Promise<StudioDoc | undefined>;
  /** False when a studio doc already exists at the path (nothing written). */
  insertStudioDoc(workspaceId: string, repoId: string, doc: StudioDoc): Promise<boolean>;
  /** Compare-and-swap on `version`; false when the stored version is not `baseVersion`. */
  updateStudioDoc(
    workspaceId: string,
    repoId: string,
    doc: StudioDoc,
    baseVersion: string,
  ): Promise<boolean>;
  listFolders(workspaceId: string, repoId: string): Promise<string[]>;
  /** Idempotent. */
  insertFolder(workspaceId: string, repoId: string, path: string): Promise<void>;
}

// ---------- Links (SPEC-01) ----------

export interface LinkStore {
  /** Attached paths in order. */
  agentLinks(workspaceId: string, agentId: string): Promise<string[]>;
  skillLinks(workspaceId: string, skillId: string): Promise<string[]>;
  /** Replace the whole list in one transaction. */
  replaceAgentLinks(workspaceId: string, agentId: string, paths: string[]): Promise<void>;
  replaceSkillLinks(workspaceId: string, skillId: string, paths: string[]): Promise<void>;
  /** Ordered paths per skill id. */
  linksForSkills(workspaceId: string, skillIds: string[]): Promise<Map<string, string[]>>;
  /** Per path: distinct workspace agents attaching it directly or through an enabled skill link. */
  usedByAgentsCounts(workspaceId: string): Promise<Map<string, number>>;
}

/** Ownership checks, satisfied by the agents and skills repositories. */
export interface AgentOwnership {
  getById(workspaceId: string, id: string): Promise<unknown | undefined>;
}
export interface SkillOwnership {
  getById(workspaceId: string, id: string): Promise<unknown | undefined>;
}

// ---------- Index (SPEC-04 AC-14/15) ----------

export interface DocChunkRecord {
  text: string;
  /** Null when embeddings are disabled. */
  embedding: number[] | null;
}

export interface IndexStore {
  /** Idle with zero counts when the repo was never indexed. */
  getIndexStatus(workspaceId: string, repoId: string): Promise<ProjectContextIndexStatus>;
  /** Single-flight: true when this call moved the state to `running`; false when one already runs. */
  beginIndexing(workspaceId: string, repoId: string): Promise<boolean>;
  finishIndexing(repoId: string, result: { indexedFiles: number; chunks: number }): Promise<void>;
  failIndexing(repoId: string, error: string): Promise<void>;
  /** Boot recovery: every `running` row becomes `failed` ("interrupted by restart"). */
  failAllRunning(): Promise<number>;
  /** path -> content hash of the last indexed text. */
  indexEntries(repoId: string): Promise<Map<string, string>>;
  /** Replace a doc's chunks (`source` by its type) and record its hash, in one transaction. */
  replaceDocChunks(
    workspaceId: string,
    repoId: string,
    path: string,
    source: 'docs' | 'spec',
    contentHash: string,
    chunks: DocChunkRecord[],
  ): Promise<void>;
  /** Drop chunks and entries of docs that no longer exist. */
  removeDocs(repoId: string, paths: string[]): Promise<void>;
}

/** Everything the repository implements. */
export type ProjectContextStore = RepoLookup & StudioDocStore & LinkStore & IndexStore;
