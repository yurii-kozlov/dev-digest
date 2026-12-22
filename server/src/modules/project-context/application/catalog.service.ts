import type {
  CreateProjectDocBody,
  ProjectDoc,
  ProjectDocContent,
  ProjectDocList,
  SaveProjectDocBody,
} from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import { MAX_LIST, PROJECT_CONTEXT_BUDGET_TOKENS } from '../domain/constants.js';
import { coveragePercent, extractCodeRefs } from '../domain/coverage.js';
import { docTypeOf } from '../domain/doc-type.js';
import { validateDocContent } from '../domain/content.js';
import { validateDocPath, validateFolderPath } from '../domain/paths.js';
import {
  DocConflictError,
  DocExistsError,
  DocTooLargeError,
  InvalidDocContentError,
  InvalidDocPathError,
  RepoNotClonedError,
} from '../domain/errors.js';
import type {
  DocFiles,
  IndexStore,
  LinkStore,
  RepoInfo,
  RepoLookup,
  StudioDoc,
  StudioDocStore,
} from './ports.js';

/** Writes log repo id, path and action only; never document text. */
export interface WriteLog {
  info(obj: Record<string, unknown>, msg: string): void;
}

export interface CatalogDeps {
  repos: RepoLookup;
  studio: StudioDocStore;
  links: Pick<LinkStore, 'usedByAgentsCounts'>;
  index: Pick<IndexStore, 'getIndexStatus'>;
  files: DocFiles;
  tokens: { count(text: string): number };
  /** sha256 hex of a text. */
  hash: (text: string) => string;
  isDocPath: (path: string) => boolean;
  /** Configured globs (displayed, and excluded from the coverage search). */
  globs: string[];
  /** Ask for a background re-index; best-effort, must not throw. */
  enqueueIndex: (workspaceId: string, repoId: string) => Promise<void>;
}

/** A doc as read for the catalog: studio text wins over the working copy. */
interface LoadedDoc {
  path: string;
  origin: 'repo' | 'studio';
  /** `ok`, or a repo file the studio lists but cannot show. */
  status: 'ok' | 'too_large' | 'unreadable';
  text: string;
  bytes: number;
  version: string;
  upstreamChanged: boolean;
}

type LoadResult = LoadedDoc | { status: 'missing' | 'invalid_path' };

const READ_CONCURRENCY = 16;
const META_CACHE_MAX = 4000;

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** The catalog use cases: list, read, save, create docs and folders. */
export class CatalogService {
  /** Tokens and code references per doc version (a version never changes its text). */
  private meta = new Map<string, { tokens: number; refs: string[] }>();
  /** Coverage search results per repo, valid for one working-copy HEAD. */
  private coverageCache = new Map<string, { head: string; searched: Set<string>; found: Set<string> }>();

  constructor(private deps: CatalogDeps) {}

  async list(workspaceId: string, repoId: string): Promise<ProjectDocList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const root = this.requireClone(repo);
    const d = this.deps;
    const [{ files: allFiles }, studioDocs, studioFolders, usedBy, index] = await Promise.all([
      d.files.listFiles(root),
      d.studio.listStudioDocs(workspaceId, repoId),
      d.studio.listFolders(workspaceId, repoId),
      d.links.usedByAgentsCounts(workspaceId),
      d.index.getIndexStatus(workspaceId, repoId),
    ]);

    const studioByPath = new Map(studioDocs.map((s) => [s.path, s]));
    const docPaths = new Set<string>(studioDocs.map((s) => s.path));
    for (const f of allFiles) if (validateDocPath(f, d.isDocPath).ok) docPaths.add(f);
    const sorted = [...docPaths].sort();
    const truncated = sorted.length > MAX_LIST;
    const page = sorted.slice(0, MAX_LIST);

    const loaded = (
      await mapLimit(page, READ_CONCURRENCY, (p) => this.load(root, p, studioByPath.get(p)))
    ).filter((l): l is LoadedDoc => 'text' in l);
    const docs = await this.toDocs(repo, root, loaded, usedBy);

    const folders = new Set<string>(studioFolders);
    for (const f of allFiles) {
      const parts = f.split('/').slice(0, -1);
      for (let i = 1; i <= parts.length; i++) {
        const dir = parts.slice(0, i).join('/');
        if (!folders.has(dir) && validateFolderPath(dir, d.isDocPath).ok) folders.add(dir);
      }
    }

    return {
      repo_id: repoId,
      globs: d.globs,
      branch: repo.defaultBranch,
      budget_tokens: PROJECT_CONTEXT_BUDGET_TOKENS,
      docs,
      folders: [...folders].sort(),
      truncated,
      index,
    };
  }

  async content(workspaceId: string, repoId: string, path: string): Promise<ProjectDocContent> {
    const repo = await this.requireRepo(workspaceId, repoId);
    this.requireValidPath(path);
    const root = this.requireClone(repo);
    const studio = await this.deps.studio.getStudioDoc(workspaceId, repoId, path);
    return this.contentOf(workspaceId, repo, root, this.mustBeReadable(await this.load(root, path, studio), path));
  }

  async save(
    workspaceId: string,
    repoId: string,
    body: SaveProjectDocBody,
    log: WriteLog,
  ): Promise<ProjectDocContent> {
    const repo = await this.requireRepo(workspaceId, repoId);
    this.requireValidPath(body.path);
    this.requireValidContent(body.path, body.content);
    const root = this.requireClone(repo);
    const d = this.deps;

    const repoRead = await d.files.readDoc(root, body.path);
    if (repoRead.status === 'invalid_path') throw new InvalidDocPathError('path resolves outside the working copy');

    const studio = await d.studio.getStudioDoc(workspaceId, repoId, body.path);
    const current = this.mustBeReadable(await this.load(root, body.path, studio), body.path);
    if (current.version !== body.base_version) throw new DocConflictError();

    const version = d.hash(body.content);
    if (version === current.version) return this.contentOf(workspaceId, repo, root, current);

    // An existing studio copy keeps the hash it was based on, so an upstream change stays reported (AC-16).
    const repoHash = studio ? studio.repoHash : repoRead.status === 'ok' ? repoRead.sha256 : null;
    const next: StudioDoc = { path: body.path, content: body.content, version, repoHash };
    const written = studio
      ? await d.studio.updateStudioDoc(workspaceId, repoId, next, studio.version)
      : await d.studio.insertStudioDoc(workspaceId, repoId, next);
    if (!written) throw new DocConflictError();

    log.info({ repoId, path: body.path, action: 'save' }, 'project doc saved');
    await d.enqueueIndex(workspaceId, repoId);
    return this.contentOf(workspaceId, repo, root, {
      path: body.path,
      origin: 'studio',
      status: 'ok',
      text: body.content,
      bytes: Buffer.byteLength(body.content),
      version,
      upstreamChanged: current.upstreamChanged,
    });
  }

  async create(
    workspaceId: string,
    repoId: string,
    body: CreateProjectDocBody,
    log: WriteLog,
  ): Promise<ProjectDocContent> {
    const repo = await this.requireRepo(workspaceId, repoId);
    this.requireValidPath(body.path);
    this.requireValidContent(body.path, body.content);
    const root = this.requireClone(repo);
    const d = this.deps;

    const onDisk = await d.files.readDoc(root, body.path);
    if (onDisk.status === 'invalid_path') throw new InvalidDocPathError('path resolves outside the working copy');
    if (onDisk.status !== 'missing') throw new DocExistsError();

    const doc: StudioDoc = {
      path: body.path,
      content: body.content,
      version: d.hash(body.content),
      repoHash: null,
    };
    if (!(await d.studio.insertStudioDoc(workspaceId, repoId, doc))) throw new DocExistsError();

    log.info({ repoId, path: body.path, action: 'create' }, 'project doc created');
    await d.enqueueIndex(workspaceId, repoId);
    return this.contentOf(workspaceId, repo, root, {
      path: body.path,
      origin: 'studio',
      status: 'ok',
      text: body.content,
      bytes: Buffer.byteLength(body.content),
      version: doc.version,
      upstreamChanged: false,
    });
  }

  async createFolder(
    workspaceId: string,
    repoId: string,
    path: string,
    log: WriteLog,
  ): Promise<{ path: string }> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const check = validateFolderPath(path, this.deps.isDocPath);
    if (!check.ok) throw new InvalidDocPathError(check.reason);
    const root = this.requireClone(repo);
    // The adapter resolves symlinks: a folder at or under an outward link is refused.
    if ((await this.deps.files.readDoc(root, path)).status === 'invalid_path') {
      throw new InvalidDocPathError('path resolves outside the working copy');
    }
    await this.deps.studio.insertFolder(workspaceId, repoId, path);
    log.info({ repoId, path, action: 'create_folder' }, 'project doc folder created');
    return { path };
  }

  // ---------- internals ----------

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoInfo> {
    const repo = await this.deps.repos.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }

  private requireClone(repo: RepoInfo): string {
    if (!repo.clonePath) throw new RepoNotClonedError();
    return repo.clonePath;
  }

  private requireValidPath(path: string): void {
    const check = validateDocPath(path, this.deps.isDocPath);
    if (!check.ok) throw new InvalidDocPathError(check.reason);
  }

  private requireValidContent(path: string, content: string): void {
    const check = validateDocContent(path, content);
    if (check.ok) return;
    if (check.code === 'doc_too_large') throw new DocTooLargeError(check.reason);
    throw new InvalidDocContentError(check.reason);
  }

  /** The doc, or the domain error its read status stands for. */
  private mustBeReadable(res: LoadResult, path: string): LoadedDoc {
    if ('text' in res && res.status === 'ok') return res;
    switch (res.status) {
      case 'too_large':
        throw new DocTooLargeError();
      case 'unreadable':
        throw new InvalidDocContentError('document is not valid UTF-8 text');
      case 'invalid_path':
        throw new InvalidDocPathError('path resolves outside the working copy');
      default:
        throw new NotFoundError(`Document not found: ${path}`);
    }
  }

  private async load(root: string, path: string, studio: StudioDoc | undefined): Promise<LoadResult> {
    const repoRead = await this.deps.files.readDoc(root, path);
    if (studio) {
      const repoHash = repoRead.status === 'ok' ? repoRead.sha256 : null;
      return {
        path,
        origin: 'studio',
        status: 'ok',
        text: studio.content,
        bytes: Buffer.byteLength(studio.content),
        version: studio.version,
        upstreamChanged: studio.repoHash !== repoHash,
      };
    }
    if (repoRead.status === 'ok') {
      return {
        path,
        origin: 'repo',
        status: 'ok',
        text: repoRead.text,
        bytes: repoRead.bytes,
        version: repoRead.sha256,
        upstreamChanged: false,
      };
    }
    if (repoRead.status === 'too_large' || repoRead.status === 'unreadable') {
      // Listed (so the user sees it) but its text is never read.
      return {
        path,
        origin: 'repo',
        status: repoRead.status,
        text: '',
        bytes: repoRead.bytes ?? 0,
        version: '',
        upstreamChanged: false,
      };
    }
    return { status: repoRead.status };
  }

  private async contentOf(
    workspaceId: string,
    repo: RepoInfo,
    root: string,
    doc: LoadedDoc,
  ): Promise<ProjectDocContent> {
    const usedBy = await this.deps.links.usedByAgentsCounts(workspaceId);
    const [built] = await this.toDocs(repo, root, [doc], usedBy);
    return { ...(built as ProjectDoc), content: doc.text };
  }

  private metaOf(doc: LoadedDoc): { tokens: number; refs: string[] } {
    if (doc.status !== 'ok') return { tokens: 0, refs: [] };
    const hit = this.meta.get(doc.version);
    if (hit) return hit;
    const m = { tokens: this.deps.tokens.count(doc.text), refs: extractCodeRefs(doc.text) };
    if (this.meta.size >= META_CACHE_MAX) this.meta.clear();
    this.meta.set(doc.version, m);
    return m;
  }

  private async toDocs(
    repo: RepoInfo,
    root: string,
    docs: LoadedDoc[],
    usedBy: Map<string, number>,
  ): Promise<ProjectDoc[]> {
    const metas = docs.map((doc) => this.metaOf(doc));
    const { found, searched } = await this.searchLiterals(repo, root, metas.flatMap((m) => m.refs));
    return docs.map((doc, i) => {
      const m = metas[i] as { tokens: number; refs: string[] };
      return {
        path: doc.path,
        type: docTypeOf(doc.path),
        size_bytes: doc.bytes,
        tokens: m.tokens,
        used_by_agents: usedBy.get(doc.path) ?? 0,
        // Unknown (null) when any reference of the doc could not be searched.
        coverage: m.refs.every((r) => searched.has(r))
          ? coveragePercent(m.refs.filter((r) => found.has(r)).length, m.refs.length)
          : null,
        version: doc.version,
        origin: doc.origin,
        upstream_changed: doc.upstreamChanged,
      };
    });
  }

  /**
   * One fixed-string pass over the non-doc files for every reference not yet
   * searched at this HEAD (cached per repo, so a repeat listing costs nothing).
   */
  private async searchLiterals(
    repo: RepoInfo,
    root: string,
    refs: string[],
  ): Promise<{ searched: Set<string>; found: Set<string> }> {
    if (refs.length === 0) return { searched: new Set(), found: new Set() };
    const d = this.deps;
    let head = '';
    try {
      head = await d.files.headSha({ owner: repo.owner, name: repo.name });
    } catch {
      head = '';
    }
    let entry = head ? this.coverageCache.get(repo.id) : undefined;
    if (!entry || entry.head !== head) entry = { head, searched: new Set(), found: new Set() };
    const todo = [...new Set(refs)].filter((r) => !entry.searched.has(r));
    if (todo.length > 0) {
      try {
        const hits = await d.files.findLiterals(root, todo, d.globs);
        if (hits) {
          for (const r of todo) entry.searched.add(r);
          for (const h of hits) entry.found.add(h);
        }
      } catch {
        // Coverage is unknown, never an error: leave the refs unsearched so a later listing retries.
      }
    }
    if (head) this.coverageCache.set(repo.id, entry);
    return entry;
  }
}

