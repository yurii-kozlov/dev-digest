import type { CSSProperties } from "react";

export const s = {
  card: {
    minWidth: 0,
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 10,
    scrollMarginTop: 16,
  },
  heading: { margin: 0 },
  toggle: {
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "14px 18px",
    background: "transparent",
    border: "none",
    color: "var(--text-secondary)",
    textAlign: "left",
    cursor: "pointer",
  },
  tile: {
    width: 30,
    height: 30,
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    borderRadius: 7,
    background: "var(--accent-bg)",
    color: "var(--accent)",
  },
  title: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: 650, color: "var(--text-primary)" },
  body: { display: "flex", flexDirection: "column", gap: 12, padding: "0 18px 18px" },
  text: { fontSize: 14, color: "var(--text-secondary)", overflowWrap: "anywhere" },
  note: { margin: 0, fontSize: 13, color: "var(--text-secondary)", overflowWrap: "anywhere" },
} satisfies Record<string, CSSProperties>;
