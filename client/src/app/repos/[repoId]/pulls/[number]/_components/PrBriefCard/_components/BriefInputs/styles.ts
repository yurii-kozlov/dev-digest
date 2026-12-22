import type { CSSProperties } from "react";

export const s = {
  wrap: {
    borderTop: "1px solid var(--border)",
    paddingTop: 12,
    fontSize: 13,
    color: "var(--text-secondary)",
    minWidth: 0,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  title: { fontWeight: 600, color: "var(--text-primary)", marginBottom: 6 } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  name: { color: "var(--text-primary)" } satisfies CSSProperties,
  refs: { margin: "2px 0 0", paddingLeft: 18 } satisfies CSSProperties,
} as const;
