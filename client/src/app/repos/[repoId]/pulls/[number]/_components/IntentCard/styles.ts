import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: "16px 18px",
    marginBottom: 20,
  } satisfies CSSProperties,
  summary: {
    margin: "0 0 14px",
    paddingLeft: 12,
    borderLeft: "3px solid var(--accent)",
    fontSize: 14,
    lineHeight: 1.5,
    color: "var(--text-primary)",
    fontStyle: "italic",
  } satisfies CSSProperties,
  badges: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12 } satisfies CSSProperties,
  columns: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 14 } satisfies CSSProperties,
  colTitle: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    marginBottom: 6,
  } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  chips: { display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 } satisfies CSSProperties,
  missingBtn: {
    background: "none",
    border: "none",
    padding: 0,
    cursor: "pointer",
  } satisfies CSSProperties,
  missingList: { margin: "0 0 14px", paddingLeft: 18, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  sources: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 } satisfies CSSProperties,
  sourceRef: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  footer: { marginTop: 12, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  skeletonStack: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
} as const;
