/* Pure helpers of the Project Context page: no React, no I/O. */
import type { ProjectDoc } from "@devdigest/shared";
import { FALLBACK_FOLDER } from "./constants";

/** Folder part of a repo-relative path ("" for a root file). */
export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export function joinPath(folder: string, name: string): string {
  const n = name.trim();
  return folder ? `${folder}/${n}` : n;
}

/** Docs at or below `folder`; "" means all. */
export function docsInFolder(docs: ProjectDoc[], folder: string): ProjectDoc[] {
  if (!folder) return docs;
  return docs.filter((d) => d.path.startsWith(`${folder}/`));
}

/** Folder preselected in dialogs: the list header's folder, else the first known folder. */
export function defaultFolder(headerFolder: string, folders: string[]): string {
  return headerFolder || folders.find((f) => f === FALLBACK_FOLDER) || folders[0] || FALLBACK_FOLDER;
}

/** Shorten the middle of `text` to at most `max` characters, keeping the file name end visible. */
export function middleTruncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const keep = max - 1;
  const tail = Math.ceil(keep * 0.6);
  const head = keep - tail;
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}

export type DocMarker = "studio" | "studioChanged" | null;

export function markerOf(doc: Pick<ProjectDoc, "origin" | "upstream_changed">): DocMarker {
  if (doc.origin !== "studio") return null;
  return doc.upstream_changed ? "studioChanged" : "studio";
}

export type AgoUnit = "justNow" | "minutesAgo" | "hoursAgo" | "daysAgo";

/** Relative age of `iso` at `now` (ms), as a message key plus a count. */
export function agoParts(iso: string, now: number): { unit: AgoUnit; count: number } | null {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const minutes = Math.max(0, Math.round((now - then) / 60_000));
  if (minutes < 1) return { unit: "justNow", count: 0 };
  if (minutes < 60) return { unit: "minutesAgo", count: minutes };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { unit: "hoursAgo", count: hours };
  return { unit: "daysAgo", count: Math.round(hours / 24) };
}

const KNOWN_REASONS = new Set([
  "doc_too_large",
  "doc_exists",
  "invalid_doc_path",
  "invalid_doc_content",
  "not_markdown",
]);

/** Message key (under `reasons`) for an API error code, or null for an unknown one. */
export function reasonKey(code: string | undefined): string | null {
  return code && KNOWN_REASONS.has(code) ? code : null;
}

export function isMarkdownName(name: string): boolean {
  return name.toLowerCase().endsWith(".md");
}
