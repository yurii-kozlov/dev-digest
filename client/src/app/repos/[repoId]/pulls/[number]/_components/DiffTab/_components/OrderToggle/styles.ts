import type { CSSProperties } from "react";

export const s = {
  wrap: {
    display: "inline-flex",
    padding: 2,
    gap: 2,
    borderRadius: 7,
    background: "var(--bg-hover)",
  } satisfies CSSProperties,
  button: (active: boolean): CSSProperties => ({
    border: "none",
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 600,
    padding: "4px 10px",
    borderRadius: 5,
    color: active ? "var(--text-primary)" : "var(--text-muted)",
    background: active ? "var(--bg-elevated)" : "transparent",
  }),
};
