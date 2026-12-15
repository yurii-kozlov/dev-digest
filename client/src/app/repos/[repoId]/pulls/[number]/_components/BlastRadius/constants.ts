export const VIEWS = ["tree", "graph"] as const;
export type BlastView = (typeof VIEWS)[number];

/** Chip / node colour tokens: endpoints use the accent (blue), crons the warn (amber) tint. */
export const ENDPOINT_COLOR = { color: "var(--accent-text)", bg: "var(--accent-bg)", border: "var(--accent)" } as const;
export const CRON_COLOR = { color: "var(--warn)", bg: "var(--warn-bg)", border: "var(--warn)" } as const;

/** Graph node colours per column (border + header text). */
export const GRAPH_COLORS = {
  symbol: "var(--accent)",
  caller: "var(--border-strong)",
  endpoint: "var(--ok)",
  cron: "var(--warn)",
} as const;

/** Graph geometry (SVG user units, drawn at natural size inside the modal). */
export const GRAPH = {
  nodeW: 250,
  nodeH: 34,
  /** Callers carry a second `file:line` line. */
  callerH: 46,
  rowGap: 12,
  colGap: 110,
  headerH: 36,
  pad: 8,
  /** Max label characters before truncation. */
  maxLabel: 30,
} as const;
