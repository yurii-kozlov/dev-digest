import type { CSSProperties } from "react";

export const s = {
  nav: { flex: "1 0 180px", maxWidth: 230 },
  heading: {
    marginBottom: 8,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "var(--text-secondary)",
  },
  list: { listStyle: "none", margin: 0, padding: 0 },
  entry: {
    width: "100%",
    minHeight: 32,
    padding: "6px 14px",
    textAlign: "left",
    fontSize: 13.5,
    color: "var(--text-secondary)",
    background: "transparent",
    border: "none",
    borderLeft: "2px solid transparent",
    cursor: "pointer",
  },
  current: {
    color: "var(--text-primary)",
    fontWeight: 600,
    borderLeft: "2px solid var(--accent)",
  },
} satisfies Record<string, CSSProperties>;
