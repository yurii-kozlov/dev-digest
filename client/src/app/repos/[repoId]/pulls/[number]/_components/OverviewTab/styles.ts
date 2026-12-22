import type { CSSProperties } from "react";

export const s = {
  cards: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))",
    gap: 20,
    alignItems: "start",
  } satisfies CSSProperties,
  riskPlaceholder: { marginTop: 20 } satisfies CSSProperties,
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
