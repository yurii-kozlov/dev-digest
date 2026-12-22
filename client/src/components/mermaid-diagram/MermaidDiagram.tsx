"use client";

import React from "react";
import { useTheme } from "../../lib/theme";

let seq = 0;

/** Mermaid diagrams must start with a known graph keyword. Anything else
 *  (prose, JSON like {"type":"Buffer"...}, empty) is not a diagram → skip. */
const MERMAID_RE =
  /^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|C4Context)\b/;

function looksLikeMermaid(src: string): boolean {
  return MERMAID_RE.test(src.trim());
}

const LEFT_TO_RIGHT_RE = /^(\s*(?:flowchart|graph)\s+)LR\b/;
/** Smallest scale a diagram is shrunk to; below it the box scrolls instead. */
const MIN_SCALE = 0.8;
/** Horizontal padding and borders of the box. */
const BOX_CHROME_PX = 34;

/** App colours instead of Mermaid's own. The variables follow the theme. */
const THEME_CSS = `
  .node rect { fill: var(--bg-surface); stroke: var(--text-secondary); rx: 6px; ry: 6px; }
  .node .nodeLabel, .node .nodeLabel p { color: var(--text-primary); font-size: 14px; }
  .edgePaths path, .flowchart-link { stroke: var(--text-secondary); }
  .marker, .marker path { fill: var(--text-secondary); stroke: var(--text-secondary); }
  .edgeLabel, .edgeLabel p, .edgeLabel rect, .labelBkg {
    background-color: var(--bg-elevated); fill: var(--bg-elevated); color: var(--text-secondary);
  }
  .edgeLabel p { font-size: 13px; padding: 0 4px; }
`;

/** Width in px at full size, from the SVG's viewBox; 0 when unknown. */
function naturalWidth(svg: string): number {
  return Number(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) /.exec(svg)?.[1] ?? 0);
}

/**
 * Renders a mermaid diagram string to inline SVG. mermaid is imported lazily
 * (client-only). We VALIDATE with mermaid.parse({suppressErrors}) before
 * rendering — mermaid otherwise injects a "Syntax error" bomb graphic into the
 * DOM on bad input instead of throwing. Junk/unparseable input renders nothing.
 * Follows the app theme; `label` is the diagram's text alternative.
 * A left-to-right flowchart wider than the box is drawn top to bottom when that is narrower.
 */
export function MermaidDiagram({ chart, label }: { chart: string; label?: string }) {
  const { theme } = useTheme();
  const ref = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<"pending" | "ok" | "invalid">("pending");

  React.useEffect(() => {
    let cancelled = false;
    const src = (chart ?? "").trim();
    if (!looksLikeMermaid(src)) {
      setState("invalid");
      return;
    }
    setState("pending");
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          theme: theme === "light" ? "default" : "dark",
          securityLevel: "strict",
          fontFamily: getComputedStyle(document.body).fontFamily,
          themeCSS: THEME_CSS,
          flowchart: { rankSpacing: 32, nodeSpacing: 40, padding: 10 },
        });
        // parse first; suppressErrors → returns false (no throw, no DOM bomb).
        const valid = await mermaid.parse(src, { suppressErrors: true });
        if (cancelled) return;
        if (!valid) {
          setState("invalid");
          return;
        }
        let { svg } = await mermaid.render(`dd-mermaid-${seq++}`, src);
        if (cancelled) return;
        // The box itself is hidden until drawn, so measure its parent.
        const room = (ref.current?.parentElement?.clientWidth ?? 0) - BOX_CHROME_PX;
        if (room > 0 && naturalWidth(svg) > room && LEFT_TO_RIGHT_RE.test(src)) {
          const vertical = await mermaid.render(`dd-mermaid-${seq++}`, src.replace(LEFT_TO_RIGHT_RE, "$1TB"));
          if (cancelled) return;
          if (naturalWidth(vertical.svg) < naturalWidth(svg)) svg = vertical.svg;
        }
        if (ref.current) {
          ref.current.innerHTML = svg;
          const drawn = ref.current.querySelector("svg");
          if (drawn) {
            drawn.style.minWidth = `${Math.round(naturalWidth(svg) * MIN_SCALE)}px`;
            // Auto margins centre it, but unlike `justify-content` keep the left edge reachable.
            drawn.style.margin = "0 auto";
          }
        }
        setState("ok");
      } catch {
        if (!cancelled) setState("invalid");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, theme]);

  // Not a (valid) diagram → render nothing rather than a broken box.
  if (state === "invalid") return null;

  return (
    <div
      ref={ref}
      role={label ? "img" : undefined}
      aria-label={label}
      style={{
        display: state === "ok" ? "flex" : "none",
        background: "var(--bg-elevated)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: 16,
        overflowX: "auto",
      }}
    />
  );
}

export default MermaidDiagram;
