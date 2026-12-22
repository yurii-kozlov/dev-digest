/** Changed line ranges of a patch: hunk header numbers only, never any patch text (NFR-6). */

export interface LineRange {
  start: number;
  end: number;
}

// Anchored: a hunk body line starts with "+", "-", " " or "\", never with "@@".
const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm;

/** New-side range of every hunk. A hunk without new-side lines is the line of the deletion. */
export function changedRanges(patch: string | null | undefined): LineRange[] {
  if (!patch) return [];
  return [...patch.matchAll(HUNK_HEADER)].map((match) => {
    const first = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    const start = Math.max(1, first);
    return { start, end: Math.max(start, first + count - 1) };
  });
}
