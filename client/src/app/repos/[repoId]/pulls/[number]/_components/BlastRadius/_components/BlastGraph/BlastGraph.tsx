"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ChangedSymbol, DownstreamImpact } from "@devdigest/shared";
import { GRAPH, GRAPH_COLORS } from "../../constants";
import { callerHref, connectedIds, graphLayout, GRAPH_COLUMNS, type GraphNode } from "../../helpers";
import { s } from "./styles";

interface BlastGraphProps {
  downstream: DownstreamImpact[];
  changedSymbols: ChangedSymbol[];
  repoFullName: string | null;
  headSha: string;
}

/**
 * Plain-SVG map: changed symbol → callers → endpoints → crons, one node per unique item.
 * Hovering (or focusing) a node highlights every path through it and dims the rest.
 */
export function BlastGraph({ downstream, changedSymbols, repoFullName, headSha }: BlastGraphProps) {
  const t = useTranslations("blast");
  const model = React.useMemo(() => graphLayout(downstream, changedSymbols), [downstream, changedSymbols]);
  const [active, setActive] = React.useState<string | null>(null);
  const lit = React.useMemo(() => (active ? connectedIds(model, active) : null), [model, active]);

  if (downstream.length === 0) return <div style={s.empty}>{t("graph.empty")}</div>;

  const { nodeW } = GRAPH;
  const isLit = (id: string) => !lit || lit.has(id);

  const renderNode = (n: GraphNode) => {
    const box = (
      <>
        <title>{n.title}</title>
        <rect
          width={nodeW}
          height={n.height}
          rx={8}
          fill="var(--bg-surface)"
          stroke={GRAPH_COLORS[n.kind]}
          strokeWidth={n.kind === "caller" ? 1 : 1.5}
        />
        <text
          x={16}
          y={n.sublabel ? 17 : n.height / 2}
          dominantBaseline="central"
          className="mono"
          style={s.label(n.kind === "symbol" || active === n.id)}
        >
          {n.label}
        </text>
        {n.sublabel && (
          <text x={16} y={34} dominantBaseline="central" className="mono" style={s.sublabel}>
            {n.sublabel}
          </text>
        )}
      </>
    );
    const href = n.kind === "caller" && n.file ? callerHref(repoFullName, headSha, { file: n.file, line: n.line ?? 1 }) : null;
    const common = {
      transform: `translate(${n.x}, ${n.y})`,
      style: s.node(isLit(n.id)),
      onMouseEnter: () => setActive(n.id),
      onMouseLeave: () => setActive(null),
      onFocus: () => setActive(n.id),
      onBlur: () => setActive(null),
      "data-node-kind": n.kind,
      "data-lit": isLit(n.id) ? "true" : "false",
    };
    return href ? (
      <a key={n.id} href={href} target="_blank" rel="noopener noreferrer" aria-label={n.title} {...common}>
        {box}
      </a>
    ) : (
      <g key={n.id} tabIndex={0} aria-label={n.title} {...common}>
        {box}
      </g>
    );
  };

  return (
    <div style={s.root}>
      <div style={s.canvas}>
        <svg
          role="img"
          aria-label={t("graph.ariaLabel")}
          width={model.width}
          height={model.height}
          viewBox={`0 0 ${model.width} ${model.height}`}
          style={s.svg}
        >
          {model.columns
            .filter((c) => c.count > 0)
            .map((c) => (
              <text key={c.kind} x={c.x} y={14} style={s.header(GRAPH_COLORS[c.kind])}>
                {t(`graph.columns.${c.kind}`, { count: c.count }).toLocaleUpperCase()}
              </text>
            ))}
          {model.edges.map((e) => {
            const on = !!lit && lit.has(e.from) && lit.has(e.to);
            return <path key={e.id} d={e.d} style={s.edge(on, !lit || on)} />;
          })}
          {model.nodes.map(renderNode)}
        </svg>
      </div>
      <ul style={s.legend} aria-label={t("graph.legend.title")}>
        {GRAPH_COLUMNS.map((kind) => (
          <li key={kind} style={s.legendItem}>
            <span style={s.swatch(GRAPH_COLORS[kind])} aria-hidden />
            {t(`graph.legend.${kind}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}
