import type { CSSProperties } from "react";
import { CRON_COLOR, ENDPOINT_COLOR } from "../../constants";

export const s = {
  list: { display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  rowBtn: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "6px 4px",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    color: "var(--text-primary)",
    fontSize: 13.5,
    textAlign: "left",
  } satisfies CSSProperties,
  chevron: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  codeIcon: { color: "var(--text-secondary)", flexShrink: 0 } satisfies CSSProperties,
  symbol: { fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  count: { marginLeft: "auto", fontSize: 12.5, color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  detail: { padding: "2px 0 10px 30px" } satisfies CSSProperties,
  callers: {
    margin: 0,
    padding: "0 0 0 12px",
    listStyle: "none",
    borderLeft: "1px solid var(--border-strong)",
    display: "flex",
    flexDirection: "column",
    gap: 4,
  } satisfies CSSProperties,
  caller: { fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  arrow: { color: "var(--text-muted)", marginRight: 6 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "none" } satisfies CSSProperties,
  callerName: { marginLeft: 8, color: "var(--text-muted)" } satisfies CSSProperties,
  quietRow: { color: "var(--text-muted)", fontSize: 12.5 } satisfies CSSProperties,
  quietList: { marginLeft: 30, marginBottom: 6 } satisfies CSSProperties,
  quietName: { color: "var(--text-secondary)" } satisfies CSSProperties,
  chips: { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 } satisfies CSSProperties,
  chip: (tone: "endpoint" | "cron"): CSSProperties => {
    const c = tone === "endpoint" ? ENDPOINT_COLOR : CRON_COLOR;
    return {
      display: "inline-flex",
      alignItems: "center",
      gap: 6,
      padding: "3px 10px",
      borderRadius: 6,
      fontSize: 12,
      color: c.color,
      background: c.bg,
      overflowWrap: "anywhere",
    };
  },
} as const;
