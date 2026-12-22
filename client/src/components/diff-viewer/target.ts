/* A place in the diff the caller wants shown: the file opens, the line is highlighted. */

export interface DiffViewTarget {
  path: string;
  /** Line on the new side of the diff; null points at the file alone. */
  line: number | null;
  /** True while the viewer still has to scroll to the target and focus its file. */
  reveal: boolean;
  /** Called once the target was revealed, so that a remount doesn't reveal it again. */
  onRevealed: () => void;
}
