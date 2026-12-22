/** Size limits of a tour (SPEC-06 NFR-8) and the helpers that apply them. */
export const MAX_READING_PATH = 8;
export const MAX_CRITICAL_PATHS = 6;
export const MAX_COMMANDS = 12;
export const MAX_FIRST_TASKS = 5;
export const MAX_SECTION_BODY_CHARS = 4000;
export const MAX_ITEM_TEXT_CHARS = 200;
export const MAX_DIAGRAM_NODES = 12;
export const MAX_LINKS = 4;

/** Cut to at most `max` characters, marking the cut with "…". */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  // Do not leave half of a surrogate pair behind.
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

/** Code-unit order: the same on every machine, unlike `localeCompare`. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
