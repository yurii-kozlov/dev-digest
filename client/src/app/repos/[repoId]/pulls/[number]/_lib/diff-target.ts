/* The address of a place in Files changed: ?tab=diff&file=…&line=… */

export interface DiffTarget {
  file: string;
  /** Line on the new side of the diff; null points at the file alone. */
  line: number | null;
}

/** Link to a file (and line) in the Files changed tab of the PR page at `pathname`. */
export function diffTargetHref(pathname: string, target: DiffTarget): string {
  const params = new URLSearchParams({ tab: "diff", file: target.file });
  if (target.line != null) params.set("line", String(target.line));
  return `${pathname}?${params.toString()}`;
}

/** The target named by the address, or null. A line that is not a positive integer is ignored. */
export function parseDiffTarget(search: { get(name: string): string | null }): DiffTarget | null {
  const file = search.get("file");
  if (!file) return null;
  const raw = search.get("line") ?? "";
  const line = /^\d+$/.test(raw) ? Number(raw) : 0;
  return { file, line: Number.isSafeInteger(line) && line > 0 ? line : null };
}
