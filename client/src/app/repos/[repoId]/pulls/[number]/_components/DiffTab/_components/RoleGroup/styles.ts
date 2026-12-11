import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "8px 4px",
    // Sticks under the sticky PR header while its files scroll by, as in the prototype.
    position: "sticky",
    top: "var(--pr-header-h, 0px)",
    zIndex: 2,
    background: "var(--bg-primary)",
    border: "none",
    cursor: "pointer",
    textAlign: "left",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  square: (color: string): CSSProperties => ({
    width: 10,
    height: 10,
    borderRadius: 2,
    background: color,
    flexShrink: 0,
  }),
  label: { fontSize: 14, fontWeight: 700 } satisfies CSSProperties,
  desc: { fontSize: 12.5, color: "var(--text-muted)", flex: 1, minWidth: 0 } satisfies CSSProperties,
  findings: { fontSize: 12, fontWeight: 600, color: "var(--crit)" } satisfies CSSProperties,
  count: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  body: { paddingLeft: 18 } satisfies CSSProperties,
  chevron: (open: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .12s",
  }),
};
