import type { CSSProperties } from "react";

export const s = {
  notice: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 16,
    padding: "10px 14px",
    fontSize: 13,
    color: "var(--text-primary)",
    background: "var(--warn-bg)",
    border: "1px solid var(--warn)",
    borderRadius: 8,
  },
  text: { minWidth: 0, display: "flex", flexDirection: "column", gap: 4 },
  link: {
    display: "inline-flex",
    alignItems: "center",
    minHeight: 24,
    color: "var(--accent-text)",
    textDecoration: "underline",
  },
} satisfies Record<string, CSSProperties>;
