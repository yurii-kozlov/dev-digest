import type { CSSProperties } from "react";

export const s = {
  header: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 20,
  },
  title: {
    margin: 0,
    fontSize: 24,
    fontWeight: 700,
    color: "var(--text-primary)",
    overflowWrap: "anywhere",
  },
  repo: { color: "var(--accent-text)" },
  meta: { margin: "6px 0 0", fontSize: 13, color: "var(--text-secondary)", overflowWrap: "anywhere" },
  actions: { display: "flex", flexWrap: "wrap", gap: 8 },
} satisfies Record<string, CSSProperties>;
