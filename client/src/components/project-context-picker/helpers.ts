import type { ContextDocLink, ProjectDoc } from "@devdigest/shared";

export interface PickerRow {
  path: string;
  /** Catalog entry; null while the attached path is not among the repo's documents. */
  doc: ProjectDoc | null;
  attached: boolean;
}

/** Attached paths first (in attached order, missing ones kept), then the rest of the catalog. */
export function buildRows(docs: readonly ProjectDoc[], links: readonly ContextDocLink[]): PickerRow[] {
  const byPath = new Map(docs.map((d) => [d.path, d]));
  const attached = [...links].sort((a, b) => a.order - b.order);
  const attachedPaths = new Set(attached.map((l) => l.path));
  return [
    ...attached.map((l) => ({ path: l.path, doc: byPath.get(l.path) ?? null, attached: true })),
    ...docs.filter((d) => !attachedPaths.has(d.path)).map((d) => ({ path: d.path, doc: d, attached: false })),
  ];
}

export function matchesFilter(path: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || path.toLowerCase().includes(q);
}

/** Documents above this size are skipped by the server when building the prompt. */
export const MAX_DOC_BYTES = 262_144;

export function isTooLarge(doc: ProjectDoc | null): boolean {
  return !!doc && doc.size_bytes > MAX_DOC_BYTES;
}

/** Sum of the tokens of attached documents that exist in the catalog (skipped oversize ones excluded). */
export function totalTokens(rows: readonly PickerRow[]): number {
  return rows.reduce((sum, r) => sum + (r.attached && r.doc && !isTooLarge(r.doc) ? r.doc.tokens : 0), 0);
}

/** True when an attached path lies outside a truncated catalog, so its size cannot be known. */
export function isSizeUnknown(row: PickerRow | undefined, truncated: boolean): boolean {
  return truncated && !!row && row.attached && !row.doc;
}

export function splitPath(path: string): { folder: string; name: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { folder: "", name: path } : { folder: path.slice(0, i), name: path.slice(i + 1) };
}

/** Move one path to the position of another (immutable). Unknown paths -> unchanged copy. */
export function movePath(paths: readonly string[], from: string, to: string): string[] {
  const next = [...paths];
  const a = next.indexOf(from);
  const b = next.indexOf(to);
  if (a < 0 || b < 0 || a === b) return next;
  next.splice(a, 1);
  next.splice(b, 0, from);
  return next;
}

export function formatTokens(n: number): string {
  return n.toLocaleString("en-US");
}

/** Shorten the middle of `text` to at most `max` characters, keeping the end visible. */
export function middleTruncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const keep = max - 1;
  const tail = Math.ceil(keep * 0.6);
  const head = keep - tail;
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}

/** List updaters run against the LATEST saved list at mutate time (never a stale render). */
export type PathsUpdate = (current: string[]) => string[];

export const attachUpdate =
  (path: string): PathsUpdate =>
  (cur) =>
    cur.includes(path) ? cur : [...cur, path];

export const detachUpdate =
  (path: string): PathsUpdate =>
  (cur) =>
    cur.filter((p) => p !== path);

export const shiftUpdate =
  (path: string, delta: number): PathsUpdate =>
  (cur) => {
    const target = cur[cur.indexOf(path) + delta];
    return target ? movePath(cur, path, target) : cur;
  };

export const moveUpdate =
  (from: string, to: string): PathsUpdate =>
  (cur) =>
    movePath(cur, from, to);
