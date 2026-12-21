import type { CSSProperties } from "react";

const entry: CSSProperties = { display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 };

export const s: Record<"list" | "entry" | "row" | "number" | "content" | "path" | "pathLink" | "reason" | "open", CSSProperties> = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 },
  entry,
  row: {
    ...entry,
    alignItems: "center",
    padding: "10px 12px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    color: "var(--text-secondary)",
  },
  number: {
    width: 24,
    height: 24,
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    borderRadius: "50%",
    fontSize: 12,
    fontWeight: 700,
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
  },
  content: { flex: 1, minWidth: 0, overflowWrap: "anywhere" },
  path: { fontSize: 13, color: "var(--text-primary)" },
  pathLink: {
    display: "inline-block",
    minHeight: 24,
    fontSize: 13,
    color: "var(--accent-text)",
    textDecoration: "underline",
  },
  reason: { fontSize: 13, color: "var(--text-secondary)" },
  open: {
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    minHeight: 26,
    padding: "2px 12px",
    fontSize: 12.5,
    color: "var(--text-primary)",
    border: "1px solid var(--border-strong)",
    borderRadius: 6,
  },
};
