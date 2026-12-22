import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 900 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-muted)", margin: "6px 0 16px" } satisfies CSSProperties,
  serializes: {
    marginTop: 20,
    padding: "12px 14px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    fontSize: 13,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  serializesTitle: { fontWeight: 600, marginBottom: 6, color: "var(--text-primary)" } satisfies CSSProperties,
  serializesList: { margin: 0, paddingLeft: 18 } satisfies CSSProperties,
} as const;
