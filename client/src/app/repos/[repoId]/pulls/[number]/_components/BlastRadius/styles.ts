import type { CSSProperties } from "react";

/* Dark card like the Overview design: small uppercase label, stat row with bold
   numbers, segmented Tree | Graph toggle. */
export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 12,
    background: "var(--bg-elevated)",
    padding: "20px 24px",
    minWidth: 0,
  } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  skeletonStack: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  statRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px 20px",
    marginBottom: 16,
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  stat: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  statNum: { fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  degraded: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginBottom: 16,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  toggle: {
    display: "inline-flex",
    border: "1px solid var(--border-strong)",
    borderRadius: 6,
    overflow: "hidden",
  } satisfies CSSProperties,
  toggleBtn: (on: boolean): CSSProperties => ({
    padding: "4px 12px",
    border: "none",
    cursor: "pointer",
    fontSize: 12.5,
    fontWeight: on ? 600 : 500,
    textTransform: "capitalize",
    background: on ? "var(--bg-hover)" : "transparent",
    color: on ? "var(--text-primary)" : "var(--text-secondary)",
  }),
} as const;
