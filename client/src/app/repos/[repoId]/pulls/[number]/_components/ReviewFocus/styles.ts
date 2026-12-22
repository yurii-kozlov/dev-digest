import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 12,
    background: "var(--bg-elevated)",
    padding: "20px 24px",
    minWidth: 0,
  } satisfies CSSProperties,
  header: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  title: { fontSize: 12, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  item: { display: "flex", alignItems: "baseline", gap: 10 } satisfies CSSProperties,
  marker: { fontSize: 11, color: "var(--accent-text)", flexShrink: 0 } satisfies CSSProperties,
  text: { minWidth: 0, fontSize: 14, lineHeight: "24px", overflowWrap: "anywhere" } satisfies CSSProperties,
  link: { display: "inline-block", minHeight: 24, maxWidth: "100%", fontSize: 13, color: "var(--accent-text)" } satisfies CSSProperties,
  reason: { color: "var(--text-secondary)" } satisfies CSSProperties,
  skeletonStack: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
} as const;
