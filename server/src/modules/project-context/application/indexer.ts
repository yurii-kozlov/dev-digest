import type { ProjectContextIndexStatus } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import { RepoNotClonedError } from '../domain/errors.js';
import { chunkDoc } from '../domain/chunking.js';
import { docTypeOf } from '../domain/doc-type.js';
import { validateDocPath } from '../domain/paths.js';
import type { DocFiles, IndexStore, RepoLookup, StudioDocStore } from './ports.js';

/** Logs carry repo id, counts and duration only; never document text. */
export interface IndexLog {
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
}

export interface IndexerDeps {
  repos: RepoLookup;
  studio: StudioDocStore;
  index: IndexStore;
  files: DocFiles;
  tokens: { count(text: string): number };
  isDocPath: (path: string) => boolean;
  /** The embedder, or null when embeddings are disabled (chunks are stored without vectors). */
  embedder: () => Promise<{ embed(texts: string[]): Promise<number[][]> } | null>;
  log: IndexLog;
}

/** Payload of the `project-context-index` job. */
export interface IndexJobPayload {
  workspaceId: string;
  repoId: string;
  /** True when the caller already moved the state to `running` (refresh endpoint). */
  claimed?: boolean;
}

const READ_CONCURRENCY = 16;
const EMBED_BATCH = 64;
const MAX_ERROR_CHARS = 300;
/** Suffix of the stored content hash: the chunks were stored with / without vectors. */
const EMBEDDED = ':e';
const PLAIN = ':n';

/** An effective doc: the studio text when saved there, else the working-copy file. */
interface EffectiveDoc {
  path: string;
  text: string;
  hash: string;
}

/** Index use cases: (re)build the doc chunk index of one repo. */
export class DocIndexer {
  /** Latest run token per repo: a run that was superseded (e.g. by a retry after a timeout) stops writing. */
  private runs = new Map<string, symbol>();

  /** Repos whose doc changed while a run was in progress (single process): re-run after it finishes. */
  private dirty = new Set<string>();

  constructor(private deps: IndexerDeps) {}

  /**
   * Manual refresh. Single-flight: while a run is in progress the current
   * status is returned and nothing is enqueued. Otherwise the state moves to
   * `running` before `enqueue` schedules the job.
   */
  async refresh(
    workspaceId: string,
    repoId: string,
    enqueue: (payload: IndexJobPayload) => Promise<void>,
  ): Promise<ProjectContextIndexStatus> {
    const d = this.deps;
    const repo = await d.repos.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    if (!repo.clonePath) throw new RepoNotClonedError();
    if (await d.index.beginIndexing(workspaceId, repoId)) {
      try {
        await enqueue({ workspaceId, repoId, claimed: true });
      } catch {
        await d.index.failIndexing(repoId, 'could not start the indexing job');
      }
    }
    return d.index.getIndexStatus(workspaceId, repoId);
  }

  /** Job handler. Failures end in state `failed` and are not rethrown (a retry would be skipped by single-flight). */
  async run(payload: IndexJobPayload): Promise<void> {
    const { workspaceId, repoId } = payload;
    const d = this.deps;
    // True once this run holds the `running` claim: from then on every failure must end in `failed`.
    let claimed = payload.claimed === true;
    let token: symbol | undefined;
    const current = () => token === undefined || this.runs.get(repoId) === token;
    let rerun = false;

    const started = Date.now();
    try {
      const repo = await d.repos.findRepo(workspaceId, repoId);
      if (!repo?.clonePath) {
        if (claimed) await d.index.failIndexing(repoId, 'repository is not cloned');
        return;
      }
      if (!claimed) {
        if (!(await d.index.beginIndexing(workspaceId, repoId))) {
          // A run is in progress and may have read older text: it re-runs once it finishes.
          this.dirty.add(repoId);
          return;
        }
        claimed = true;
      }

      token = Symbol(repoId);
      this.runs.set(repoId, token);
      // This run reads the current text; a dirty mark left by an earlier failed run is consumed here.
      this.dirty.delete(repoId);

      const { docs, complete, retained } = await this.effectiveDocs(workspaceId, repoId, repo.clonePath);
      const entries = await d.index.indexEntries(repoId);
      const embedder = await d.embedder();

      let chunkTotal = 0;
      for (const doc of docs) {
        const chunks = chunkDoc(doc.text, (s) => d.tokens.count(s));
        chunkTotal += chunks.length;
        const stored = entries.get(doc.path);
        // Unchanged and already embedded (or no embedder now): skip. Stored without vectors but an embedder exists: re-embed.
        if (stored === doc.hash + EMBEDDED || (!embedder && stored === doc.hash + PLAIN)) continue;
        if (!current()) return;
        const texts = chunks.map((c) => c.text);
        const vectors = embedder ? await this.embedAll(embedder, texts) : null;
        // Superseded while embedding: a newer run owns the index now, so write nothing.
        if (!current()) return;
        const source = docTypeOf(doc.path) === 'specs' ? 'spec' : 'docs';
        await d.index.replaceDocChunks(
          workspaceId,
          repoId,
          doc.path,
          source,
          doc.hash + (embedder ? EMBEDDED : PLAIN),
          texts.map((text, i) => ({ text, embedding: vectors ? (vectors[i] ?? null) : null })),
        );
      }

      if (!current()) return;
      const present = new Set(docs.map((x) => x.path));
      // A partial listing cannot prove a doc was deleted: prune nothing.
      const gone = complete ? [...entries.keys()].filter((p) => !present.has(p) && !retained.has(p)) : [];
      if (gone.length > 0) await d.index.removeDocs(repoId, gone);

      if (!current()) return;
      await d.index.finishIndexing(repoId, { indexedFiles: docs.length, chunks: chunkTotal });
      this.runs.delete(repoId);
      rerun = this.dirty.delete(repoId);
      d.log.info(
        { repoId, docs: docs.length, chunks: chunkTotal, durationMs: Date.now() - started },
        'project doc index finished',
      );
    } catch (err) {
      // A run that failed before taking a token owns nothing in `runs`: leave a running run's token alone.
      if (token !== undefined) {
        if (this.runs.get(repoId) !== token) return;
        this.runs.delete(repoId);
      }
      // `dirty` is kept: the next run (refresh, save or sync) picks the saved text up. No auto-rerun after a failure.
      const cause = (err instanceof Error ? err.message : 'indexing failed').slice(0, MAX_ERROR_CHARS);
      try {
        if (claimed) await d.index.failIndexing(repoId, cause);
      } catch {
        // The state write itself failed; nothing more can be done here.
      }
      d.log.warn({ repoId, durationMs: Date.now() - started }, 'project doc index failed');
    }
    // A save/create arrived during this run: index again so the saved text ends up indexed.
    if (rerun) await this.run({ workspaceId, repoId });
  }

  private async embedAll(
    embedder: { embed(texts: string[]): Promise<number[][]> },
    texts: string[],
  ): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      out.push(...(await embedder.embed(texts.slice(i, i + EMBED_BATCH))));
    }
    return out;
  }

  private async effectiveDocs(
    workspaceId: string,
    repoId: string,
    root: string,
  ): Promise<{ docs: EffectiveDoc[]; complete: boolean; retained: Set<string> }> {
    const d = this.deps;
    const [{ files, complete }, studioDocs] = await Promise.all([
      d.files.listFiles(root),
      d.studio.listStudioDocs(workspaceId, repoId),
    ]);
    const studio = new Map(studioDocs.map((s) => [s.path, s]));
    const paths = new Set<string>(studio.keys());
    for (const f of files) if (validateDocPath(f, d.isDocPath).ok) paths.add(f);
    const list = [...paths].sort();

    const out: (EffectiveDoc | null)[] = new Array(list.length).fill(null);
    // Listed docs that exist but cannot be read now: not indexed, and their chunks are not pruned.
    const retained = new Set<string>();
    let next = 0;
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i >= list.length) return;
        const path = list[i] as string;
        const s = studio.get(path);
        if (s) {
          out[i] = { path, text: s.content, hash: s.version };
          continue;
        }
        const read = await d.files.readDoc(root, path);
        // Skipped statuses (missing, too_large, unreadable, invalid_path) are never indexed.
        if (read.status === 'ok') out[i] = { path, text: read.text, hash: read.sha256 };
        else if (read.status !== 'missing') retained.add(path);
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, list.length) }, worker));
    return { docs: out.filter((x): x is EffectiveDoc => x !== null), complete, retained };
  }
}
