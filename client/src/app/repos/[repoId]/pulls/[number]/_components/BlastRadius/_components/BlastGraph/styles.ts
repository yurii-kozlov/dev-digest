import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 } satisfies CSSProperties,
  /** Scrolls when the map is larger than the modal; centred when it fits. */
  canvas: {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    display: "flex",
    padding: "24px 32px",
  } satisfies CSSProperties,
  svg: { display: "block", margin: "auto", flexShrink: 0, overflow: "visible" } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  header: (color: string): CSSProperties => ({
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: "0.08em",
    fill: color === "var(--border-strong)" ? "var(--text-muted)" : color,
  }),
  node: (lit: boolean): CSSProperties => ({
    opacity: lit ? 1 : 0.25,
    transition: "opacity .15s ease",
    cursor: "pointer",
    outline: "none",
  }),
  label: (strong: boolean): CSSProperties => ({
    fontSize: 13,
    fontWeight: strong ? 700 : 500,
    fill: "var(--text-primary)",
  }),
  sublabel: { fontSize: 11, fill: "var(--text-muted)" } satisfies CSSProperties,
  edge: (highlighted: boolean, visible: boolean): CSSProperties => ({
    fill: "none",
    stroke: highlighted ? "var(--accent)" : "var(--border-strong)",
    strokeWidth: highlighted ? 1.75 : 1,
    opacity: visible ? 1 : 0.2,
    transition: "opacity .15s ease, stroke .15s ease",
  }),
  legend: {
    listStyle: "none",
    margin: 0,
    padding: "0 24px 20px",
    display: "flex",
    flexDirection: "column",
    gap: 6,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  swatch: (border: string): CSSProperties => ({
    width: 12,
    height: 12,
    borderRadius: 3,
    border: `1.5px solid ${border}`,
    background: "var(--bg-surface)",
  }),
} as const;
